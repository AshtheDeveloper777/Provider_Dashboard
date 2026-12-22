import crypto from "crypto";
import { Lead, LeadStatus, Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { getCurrentQuotaPeriod } from "./period";
import { normalizeMobile } from "./phone";
import { REQUIRED_PROVIDERS_PER_LEAD } from "./seed-data";
import {
  dispatchNotificationsForLead,
  NotificationDeliveryResult,
} from "./notifications";
import { qualifiedTable } from "./db-schema";

/**
 * Single global transaction-scoped advisory lock key for lead allocation.
 * Using one global lock (instead of per-service locks) prevents deadlocks because
 * providers such as Provider 1 and Provider 4 are shared across multiple services.
 * pg_advisory_xact_lock is transaction-scoped and automatically released on COMMIT/ROLLBACK,
 * making it safe with PgBouncer transaction pooling (Supabase port 6543 / Neon pooler).
 */
export const ALLOCATION_ADVISORY_LOCK_KEY = 742091;

/**
 * Generous queue & execution limits so 20+ simultaneous requests waiting on
 * pg_advisory_xact_lock succeed reliably even over remote pooled Postgres connections.
 */
export const ALLOCATION_TX_OPTIONS = {
  maxWait: 60_000,
  timeout: 90_000,
};

export class DuplicateLeadError extends Error {
  public readonly serviceName: string;
  public readonly mobile: string;

  constructor(mobile: string, serviceName: string) {
    super(
      `An enquiry for mobile ${mobile} already exists for ${serviceName}. You can still submit an enquiry for a different service.`
    );
    this.name = "DuplicateLeadError";
    this.mobile = mobile;
    this.serviceName = serviceName;
  }
}

export class ServiceNotFoundError extends Error {
  constructor(identifier: string) {
    super(`Service "${identifier}" was not found.`);
    this.name = "ServiceNotFoundError";
  }
}

export class LeadNotFoundError extends Error {
  constructor(leadId: string) {
    super(`Lead "${leadId}" was not found.`);
    this.name = "LeadNotFoundError";
  }
}

export type AssignedProviderSummary = {
  providerId: string;
  providerCode: string;
  providerName: string;
  role: "MANDATORY" | "POOL";
};

export type AllocationOutcome = {
  lead: {
    id: string;
    customerName: string;
    mobile: string;
    city: string;
    description: string;
    serviceId: string;
    serviceCode: string;
    serviceName: string;
    status: LeadStatus;
    pendingReason: string | null;
    assignedAt: Date | null;
    createdAt: Date;
  };
  assignedProviders: AssignedProviderSummary[];
  notifications: NotificationDeliveryResult[];
  alreadyAssigned?: boolean;
};

type SelectedProvider = {
  id: string;
  code: string;
  name: string;
  role: "MANDATORY" | "POOL";
};

type ProviderSelectionResult =
  | {
      ok: true;
      selected: SelectedProvider[];
      nextLastProviderId: string | null;
    }
  | {
      ok: false;
      reason: string;
    };

type ServiceWithAllocationContext = Prisma.ServiceGetPayload<{
  include: {
    rotationState: true;
    providerServices: {
      include: { provider: true };
    };
  };
}>;

/**
 * Loads service + allocation rules + providers + rotation cursor in a single DB round trip.
 */
async function loadServiceContext(
  tx: Prisma.TransactionClient,
  serviceIdOrCode: string
): Promise<ServiceWithAllocationContext> {
  const service = await tx.service.findFirst({
    where: {
      OR: [{ id: serviceIdOrCode }, { code: serviceIdOrCode }],
    },
    include: {
      rotationState: true,
      providerServices: {
        include: { provider: true },
        orderBy: [{ poolOrder: "asc" }, { provider: { code: "asc" } }],
      },
    },
  });

  if (!service) {
    throw new ServiceNotFoundError(serviceIdOrCode);
  }
  return service;
}

/**
 * Pure + lazy-reset provider selection using the preloaded service context.
 * Only executes an extra DB write if at least one provider belongs to an older month period.
 */
async function selectProvidersFromContext(
  tx: Prisma.TransactionClient,
  service: ServiceWithAllocationContext,
  currentPeriod: string
): Promise<ProviderSelectionResult> {
  const rules = service.providerServices;
  if (rules.length === 0) {
    return {
      ok: false,
      reason: `No allocation rules configured in database for ${service.name}.`,
    };
  }

  // Lazy monthly quota reset: ONLY hit the DB if at least one provider is on a stale period
  const staleProviderIds = rules
    .filter((r) => r.provider.quotaPeriod !== currentPeriod)
    .map((r) => r.providerId);

  const providerMap = new Map(rules.map((r) => [r.providerId, { ...r.provider }]));
  if (staleProviderIds.length > 0) {
    await tx.provider.updateMany({
      where: {
        id: { in: staleProviderIds },
        quotaPeriod: { not: currentPeriod },
      },
      data: {
        used: 0,
        quotaPeriod: currentPeriod,
      },
    });
    for (const id of staleProviderIds) {
      const p = providerMap.get(id);
      if (p) {
        p.used = 0;
        p.quotaPeriod = currentPeriod;
      }
    }
  }

  const mandatoryRules = rules
    .filter((r) => r.isMandatory)
    .sort((a, b) => a.provider.code.localeCompare(b.provider.code));
  const poolRules = rules
    .filter((r) => !r.isMandatory)
    .sort(
      (a, b) =>
        a.poolOrder - b.poolOrder || a.provider.code.localeCompare(b.provider.code)
    );

  if (mandatoryRules.length > REQUIRED_PROVIDERS_PER_LEAD) {
    return {
      ok: false,
      reason: `${service.name} has ${mandatoryRules.length} mandatory providers configured, which exceeds the required ${REQUIRED_PROVIDERS_PER_LEAD}.`,
    };
  }

  const selected: SelectedProvider[] = [];
  const selectedIds = new Set<string>();

  // 1. Validate every mandatory provider first
  for (const rule of mandatoryRules) {
    const provider = providerMap.get(rule.providerId);
    if (!provider) {
      return {
        ok: false,
        reason: `Mandatory provider record missing for ${service.name}.`,
      };
    }
    if (!provider.isActive) {
      return {
        ok: false,
        reason: `Mandatory provider ${provider.name} is inactive.`,
      };
    }
    if (provider.used >= provider.quota) {
      return {
        ok: false,
        reason: `Mandatory provider ${provider.name} has exhausted monthly quota (${provider.used}/${provider.quota} for ${currentPeriod}).`,
      };
    }
    selected.push({
      id: provider.id,
      code: provider.code,
      name: provider.name,
      role: "MANDATORY",
    });
    selectedIds.add(provider.id);
  }

  // 2. Pick remaining slots via persistent fair round-robin from pool
  const neededFromPool = REQUIRED_PROVIDERS_PER_LEAD - selected.length;
  let nextLastProviderId: string | null = null;

  if (neededFromPool > 0) {
    const lastProviderId = service.rotationState?.lastProviderId ?? null;
    const lastIdx = lastProviderId
      ? poolRules.findIndex((r) => r.providerId === lastProviderId)
      : -1;
    const startIdx = lastIdx >= 0 ? (lastIdx + 1) % poolRules.length : 0;

    let lastPickedId: string | null = null;
    for (
      let offset = 0;
      offset < poolRules.length && selected.length < REQUIRED_PROVIDERS_PER_LEAD;
      offset++
    ) {
      const rule = poolRules[(startIdx + offset) % poolRules.length];
      if (selectedIds.has(rule.providerId)) continue;
      const provider = providerMap.get(rule.providerId);
      if (!provider) continue;
      if (!provider.isActive) continue;
      if (provider.used >= provider.quota) continue;

      selected.push({
        id: provider.id,
        code: provider.code,
        name: provider.name,
        role: "POOL",
      });
      selectedIds.add(provider.id);
      lastPickedId = provider.id;
    }

    if (selected.length < REQUIRED_PROVIDERS_PER_LEAD) {
      const foundFromPool = selected.length - mandatoryRules.length;
      return {
        ok: false,
        reason: `Insufficient eligible pool providers for ${service.name}: needed ${neededFromPool}, found ${foundFromPool} active with remaining quota.`,
      };
    }

    nextLastProviderId = lastPickedId;
  }

  // Strict invariant: exactly 3 distinct providers
  if (
    selected.length !== REQUIRED_PROVIDERS_PER_LEAD ||
    selectedIds.size !== REQUIRED_PROVIDERS_PER_LEAD
  ) {
    return {
      ok: false,
      reason: `Allocation invariant failed for ${service.name}: expected ${REQUIRED_PROVIDERS_PER_LEAD} distinct providers.`,
    };
  }

  return { ok: true, selected, nextLastProviderId };
}

/**
 * Atomically persists quota increments, 3 LeadAssignments, 3 Notifications, and RotationState
 * in minimal batched round trips inside the locked transaction.
 */
async function commitAssignmentsTx(
  tx: Prisma.TransactionClient,
  leadId: string,
  serviceId: string,
  selected: SelectedProvider[],
  nextLastProviderId: string | null,
  currentPeriod: string,
  assignedAt: Date
): Promise<AssignedProviderSummary[]> {
  const selectedIds = selected.map((p) => p.id);
  const providerTable = qualifiedTable("Provider");

  // Single atomic guarded UPDATE for all 3 providers (backed by DB CHECK constraint)
  const affected = await tx.$executeRaw`
    UPDATE ${providerTable}
    SET "used" = "used" + 1, "updatedAt" = NOW()
    WHERE "id" IN (${Prisma.join(selectedIds)})
      AND "isActive" = true
      AND "used" < "quota"
      AND "quotaPeriod" = ${currentPeriod}
  `;

  if (affected !== selected.length) {
    throw new Error(
      `Atomic quota increment failed (updated ${affected}/${selected.length}); rolling back allocation.`
    );
  }

  // Pre-generate assignment IDs so LeadAssignment and Notification insert in 2 batch calls
  const assignmentRows = selected.map((picked) => ({
    id: crypto.randomUUID(),
    leadId,
    providerId: picked.id,
    serviceId,
    role: picked.role,
    assignedAt,
  }));

  await tx.leadAssignment.createMany({ data: assignmentRows });

  await tx.notification.createMany({
    data: assignmentRows.map((a) => ({
      leadId,
      providerId: a.providerId,
      leadAssignmentId: a.id,
      channel: "EMAIL" as const,
      status: "PENDING" as const,
      attempts: 0,
    })),
  });

  if (nextLastProviderId) {
    await tx.rotationState.upsert({
      where: { serviceId },
      update: { lastProviderId: nextLastProviderId },
      create: {
        serviceId,
        lastProviderId: nextLastProviderId,
      },
    });
  }

  return selected.map((picked) => ({
    providerId: picked.id,
    providerCode: picked.code,
    providerName: picked.name,
    role: picked.role,
  }));
}

/**
 * Shared locked allocation routine used for retrying an existing PENDING lead.
 * Completely idempotent when the lead is already ASSIGNED.
 */
async function allocateExistingLeadTx(
  tx: Prisma.TransactionClient,
  lead: Lead,
  service: ServiceWithAllocationContext,
  currentPeriod: string
): Promise<{
  lead: Lead;
  assignedProviders: AssignedProviderSummary[];
  alreadyAssigned: boolean;
}> {
  if (lead.status === "ASSIGNED") {
    const existingAssignments = await tx.leadAssignment.findMany({
      where: { leadId: lead.id },
      include: { provider: { select: { id: true, code: true, name: true } } },
      orderBy: [{ role: "asc" }, { provider: { code: "asc" } }],
    });
    return {
      lead,
      alreadyAssigned: true,
      assignedProviders: existingAssignments.map((a) => ({
        providerId: a.provider.id,
        providerCode: a.provider.code,
        providerName: a.provider.name,
        role: a.role,
      })),
    };
  }

  const selection = await selectProvidersFromContext(tx, service, currentPeriod);

  if (!selection.ok) {
    const pendingLead = await tx.lead.update({
      where: { id: lead.id },
      data: {
        status: "PENDING",
        pendingReason: selection.reason,
        assignedAt: null,
      },
    });
    return {
      lead: pendingLead,
      alreadyAssigned: false,
      assignedProviders: [],
    };
  }

  const assignedAt = new Date();
  const assignedProviders = await commitAssignmentsTx(
    tx,
    lead.id,
    service.id,
    selection.selected,
    selection.nextLastProviderId,
    currentPeriod,
    assignedAt
  );

  const assignedLead = await tx.lead.update({
    where: { id: lead.id },
    data: {
      status: "ASSIGNED",
      pendingReason: null,
      assignedAt,
    },
  });

  return {
    lead: assignedLead,
    alreadyAssigned: false,
    assignedProviders,
  };
}

function isUniqueConstraintError(err: unknown): boolean {
  return (
    err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002"
  );
}

export async function createAndAllocateLead(
  input: {
    customerName: string;
    mobile: string;
    city: string;
    serviceId: string;
    description: string;
  },
  options?: {
    skipNotificationDispatch?: boolean;
    now?: Date;
  }
): Promise<AllocationOutcome> {
  const normalizedMobile = normalizeMobile(input.mobile);
  const currentPeriod = getCurrentQuotaPeriod(options?.now);

  const serviceRef: { meta: { id: string; code: string; name: string } | null } = {
    meta: null,
  };
  let txResult: {
    lead: Lead;
    service: { id: string; code: string; name: string };
    assignedProviders: AssignedProviderSummary[];
  };

  try {
    txResult = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${ALLOCATION_ADVISORY_LOCK_KEY})`;

      const service = await loadServiceContext(tx, input.serviceId);
      const serviceMeta = { id: service.id, code: service.code, name: service.name };
      serviceRef.meta = serviceMeta;

      const selection = await selectProvidersFromContext(tx, service, currentPeriod);
      const assignedAt = selection.ok ? new Date() : null;

      // Create lead directly with its final status (saves an extra UPDATE round trip)
      const createdLead = await tx.lead.create({
        data: {
          customerName: input.customerName.trim(),
          mobile: normalizedMobile,
          city: input.city.trim(),
          description: input.description.trim(),
          serviceId: service.id,
          status: selection.ok ? "ASSIGNED" : "PENDING",
          pendingReason: selection.ok ? null : selection.reason,
          assignedAt,
        },
      });

      if (!selection.ok) {
        return {
          lead: createdLead,
          service: serviceMeta,
          assignedProviders: [],
        };
      }

      const assignedProviders = await commitAssignmentsTx(
        tx,
        createdLead.id,
        service.id,
        selection.selected,
        selection.nextLastProviderId,
        currentPeriod,
        assignedAt!
      );

      return {
        lead: createdLead,
        service: serviceMeta,
        assignedProviders,
      };
    }, ALLOCATION_TX_OPTIONS);
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      throw new DuplicateLeadError(
        normalizedMobile,
        serviceRef.meta?.name ?? input.serviceId
      );
    }
    throw err;
  }

  let notifications: NotificationDeliveryResult[] = [];
  if (
    txResult.lead.status === "ASSIGNED" &&
    !options?.skipNotificationDispatch
  ) {
    notifications = await dispatchNotificationsForLead(txResult.lead.id);
  }

  return {
    lead: {
      id: txResult.lead.id,
      customerName: txResult.lead.customerName,
      mobile: txResult.lead.mobile,
      city: txResult.lead.city,
      description: txResult.lead.description,
      serviceId: txResult.service.id,
      serviceCode: txResult.service.code,
      serviceName: txResult.service.name,
      status: txResult.lead.status,
      pendingReason: txResult.lead.pendingReason,
      assignedAt: txResult.lead.assignedAt,
      createdAt: txResult.lead.createdAt,
    },
    assignedProviders: txResult.assignedProviders,
    notifications,
    alreadyAssigned: false,
  };
}

/**
 * Retries allocation for an existing PENDING lead using the exact same locked allocator.
 * Completely idempotent: calling it on an already ASSIGNED lead is a safe no-op.
 */
export async function retryPendingLead(
  leadId: string,
  options?: {
    skipNotificationDispatch?: boolean;
    now?: Date;
  }
): Promise<AllocationOutcome> {
  const currentPeriod = getCurrentQuotaPeriod(options?.now);

  const txResult = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${ALLOCATION_ADVISORY_LOCK_KEY})`;

    const lead = await tx.lead.findUnique({ where: { id: leadId } });
    if (!lead) {
      throw new LeadNotFoundError(leadId);
    }

    const service = await loadServiceContext(tx, lead.serviceId);
    const outcome = await allocateExistingLeadTx(
      tx,
      lead,
      service,
      currentPeriod
    );
    return {
      ...outcome,
      service: { id: service.id, code: service.code, name: service.name },
    };
  }, ALLOCATION_TX_OPTIONS);

  let notifications: NotificationDeliveryResult[] = [];
  if (
    txResult.lead.status === "ASSIGNED" &&
    !txResult.alreadyAssigned &&
    !options?.skipNotificationDispatch
  ) {
    notifications = await dispatchNotificationsForLead(txResult.lead.id);
  }

  return {
    lead: {
      id: txResult.lead.id,
      customerName: txResult.lead.customerName,
      mobile: txResult.lead.mobile,
      city: txResult.lead.city,
      description: txResult.lead.description,
      serviceId: txResult.service.id,
      serviceCode: txResult.service.code,
      serviceName: txResult.service.name,
      status: txResult.lead.status,
      pendingReason: txResult.lead.pendingReason,
      assignedAt: txResult.lead.assignedAt,
      createdAt: txResult.lead.createdAt,
    },
    assignedProviders: txResult.assignedProviders,
    notifications,
    alreadyAssigned: txResult.alreadyAssigned,
  };
}

export async function retryAllPendingLeads(options?: {
  skipNotificationDispatch?: boolean;
  now?: Date;
}): Promise<{
  attempted: number;
  assigned: number;
  stillPending: number;
  results: AllocationOutcome[];
}> {
  const pendingLeads = await prisma.lead.findMany({
    where: { status: "PENDING" },
    select: { id: true },
    orderBy: { createdAt: "asc" },
  });

  const results: AllocationOutcome[] = [];
  for (const lead of pendingLeads) {
    results.push(await retryPendingLead(lead.id, options));
  }

  return {
    attempted: results.length,
    assigned: results.filter((r) => r.lead.status === "ASSIGNED").length,
    stillPending: results.filter((r) => r.lead.status === "PENDING").length,
    results,
  };
}
