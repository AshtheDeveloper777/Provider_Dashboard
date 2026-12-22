import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import {
  createAndAllocateLead,
  DuplicateLeadError,
  retryPendingLead,
} from "@/lib/allocation";
import { resetDemoData } from "@/lib/reset";
import { normalizeMobile } from "@/lib/phone";
import { getCurrentQuotaPeriod } from "@/lib/period";

describe("Lead allocation & PostgreSQL integrity", () => {
  beforeEach(async () => {
    await resetDemoData();
  });

  afterAll(async () => {
    await resetDemoData();
    await prisma.$disconnect();
  });

  it("normalizes mobile numbers and blocks duplicates for the same service", async () => {
    expect(normalizeMobile("+91 99999-99999")).toBe("9999999999");
    expect(normalizeMobile("09999999999")).toBe("9999999999");

    const first = await createAndAllocateLead(
      {
        customerName: "Alice",
        mobile: "+91 99999 99999",
        city: "Mumbai",
        serviceId: "SERVICE_1",
        description: "First Service 1 enquiry",
      },
      { skipNotificationDispatch: true }
    );
    expect(first.lead.mobile).toBe("9999999999");
    expect(first.lead.status).toBe("ASSIGNED");
    expect(first.assignedProviders).toHaveLength(3);

    // Same normalized mobile, same service -> rejected by DB unique constraint
    await expect(
      createAndAllocateLead(
        {
          customerName: "Alice Duplicate",
          mobile: "9999999999",
          city: "Mumbai",
          serviceId: "SERVICE_1",
          description: "Duplicate attempt",
        },
        { skipNotificationDispatch: true }
      )
    ).rejects.toBeInstanceOf(DuplicateLeadError);

    // Same mobile, DIFFERENT service -> ALLOWED
    const second = await createAndAllocateLead(
      {
        customerName: "Alice Service 2",
        mobile: "9999999999",
        city: "Mumbai",
        serviceId: "SERVICE_2",
        description: "Allowed different service enquiry",
      },
      { skipNotificationDispatch: true }
    );
    expect(second.lead.status).toBe("ASSIGNED");
    expect(second.assignedProviders).toHaveLength(3);

    // Total leads for 9999999999 should be exactly 2
    const leads = await prisma.lead.findMany({ where: { mobile: "9999999999" } });
    expect(leads).toHaveLength(2);
  });

  it("enforces mandatory providers and fair round-robin for Service 1, Service 2, and Service 3", async () => {
    // Service 1: 3 leads -> P1 always mandatory; pool (P2, P3, P4) receives 2 each!
    const s1Counts = new Map<string, number>();
    for (let i = 1; i <= 3; i++) {
      const res = await createAndAllocateLead(
        {
          customerName: `S1 User ${i}`,
          mobile: `910000000${i}`,
          city: "Pune",
          serviceId: "SERVICE_1",
          description: "Service 1 fairness test",
        },
        { skipNotificationDispatch: true }
      );
      expect(res.lead.status).toBe("ASSIGNED");
      const codes = res.assignedProviders.map((p) => p.providerCode);
      expect(codes).toContain("PROVIDER_1");
      expect(new Set(codes).size).toBe(3);
      for (const c of codes) s1Counts.set(c, (s1Counts.get(c) ?? 0) + 1);
    }
    expect(s1Counts.get("PROVIDER_1")).toBe(3);
    expect(s1Counts.get("PROVIDER_2")).toBe(2);
    expect(s1Counts.get("PROVIDER_3")).toBe(2);
    expect(s1Counts.get("PROVIDER_4")).toBe(2);

    // Service 2: 3 leads -> P5 always mandatory; pool (P6, P7, P8) receives 2 each!
    const s2Counts = new Map<string, number>();
    for (let i = 1; i <= 3; i++) {
      const res = await createAndAllocateLead(
        {
          customerName: `S2 User ${i}`,
          mobile: `920000000${i}`,
          city: "Delhi",
          serviceId: "SERVICE_2",
          description: "Service 2 fairness test",
        },
        { skipNotificationDispatch: true }
      );
      const codes = res.assignedProviders.map((p) => p.providerCode);
      expect(codes).toContain("PROVIDER_5");
      expect(new Set(codes).size).toBe(3);
      for (const c of codes) s2Counts.set(c, (s2Counts.get(c) ?? 0) + 1);
    }
    expect(s2Counts.get("PROVIDER_5")).toBe(3);
    expect(s2Counts.get("PROVIDER_6")).toBe(2);
    expect(s2Counts.get("PROVIDER_7")).toBe(2);
    expect(s2Counts.get("PROVIDER_8")).toBe(2);

    // Service 3: 6 leads -> P1 & P4 always mandatory; pool (P2, P3, P5, P6, P7, P8) gets 1 each!
    const s3PoolPicks = new Map<string, number>();
    for (let i = 1; i <= 6; i++) {
      const res = await createAndAllocateLead(
        {
          customerName: `S3 User ${i}`,
          mobile: `930000000${i}`,
          city: "Bengaluru",
          serviceId: "SERVICE_3",
          description: "Service 3 fairness test",
        },
        { skipNotificationDispatch: true }
      );
      const codes = res.assignedProviders.map((p) => p.providerCode);
      expect(codes).toContain("PROVIDER_1");
      expect(codes).toContain("PROVIDER_4");
      const poolPick = res.assignedProviders.find((p) => p.role === "POOL");
      expect(poolPick).toBeDefined();
      s3PoolPicks.set(
        poolPick!.providerCode,
        (s3PoolPicks.get(poolPick!.providerCode) ?? 0) + 1
      );
    }
    for (const p of [
      "PROVIDER_2",
      "PROVIDER_3",
      "PROVIDER_5",
      "PROVIDER_6",
      "PROVIDER_7",
      "PROVIDER_8",
    ]) {
      expect(s3PoolPicks.get(p)).toBe(1);
    }
  });

  it("handles 20 simultaneous requests with zero errors, exact 3-or-0 assignments, and quota <= 10", async () => {
    const tasks = Array.from({ length: 20 }, (_, idx) =>
      createAndAllocateLead(
        {
          customerName: `Concurrent ${idx + 1}`,
          mobile: `9400000${String(idx + 1).padStart(3, "0")}`,
          city: "Hyderabad",
          serviceId: "SERVICE_1",
          description: "20 concurrent submission stress test",
        },
        { skipNotificationDispatch: true }
      )
    );

    const settled = await Promise.allSettled(tasks);
    const rejected = settled.filter((r) => r.status === "rejected") as PromiseRejectedResult[];
    if (rejected.length > 0) {
      console.error("REJECTED REASONS:", rejected.map((r) => String(r.reason)));
    }
    expect(rejected).toHaveLength(0);

    const fulfilled = settled as PromiseFulfilledResult<
      Awaited<ReturnType<typeof createAndAllocateLead>>
    >[];

    // Provider 1 has monthly quota 10 -> exactly 10 assigned, 10 pending!
    const assigned = fulfilled.filter((f) => f.value.lead.status === "ASSIGNED");
    const pending = fulfilled.filter((f) => f.value.lead.status === "PENDING");
    expect(assigned).toHaveLength(10);
    expect(pending).toHaveLength(10);

    for (const p of pending) {
      expect(p.value.lead.pendingReason).toMatch(/Provider 1/i);
      expect(p.value.assignedProviders).toHaveLength(0);
    }

    // Verify DB consistency across all providers
    const providers = await prisma.provider.findMany();
    for (const prov of providers) {
      expect(prov.used).toBeGreaterThanOrEqual(0);
      expect(prov.used).toBeLessThanOrEqual(prov.quota);
      const count = await prisma.leadAssignment.count({
        where: { providerId: prov.id },
      });
      expect(count).toBe(prov.used);
    }

    // Verify no partial allocations (every ASSIGNED lead has exactly 3, every PENDING has 0)
    const allLeads = await prisma.lead.findMany({
      include: { assignments: true },
    });
    expect(allLeads).toHaveLength(20);
    for (const lead of allLeads) {
      if (lead.status === "ASSIGNED") {
        expect(lead.assignments).toHaveLength(3);
      } else {
        expect(lead.assignments).toHaveLength(0);
      }
    }
  });

  it("blocks duplicate concurrent submissions for the exact same mobile and service", async () => {
    const tasks = Array.from({ length: 10 }, () =>
      createAndAllocateLead(
        {
          customerName: "Race Customer",
          mobile: "9555555555",
          city: "Chennai",
          serviceId: "SERVICE_1",
          description: "Simultaneous duplicate enquiry race test",
        },
        { skipNotificationDispatch: true }
      )
    );

    const settled = await Promise.allSettled(tasks);
    const successes = settled.filter((r) => r.status === "fulfilled");
    const failures = settled.filter((r) => r.status === "rejected");

    expect(successes).toHaveLength(1);
    expect(failures).toHaveLength(9);
    for (const fail of failures) {
      expect((fail as PromiseRejectedResult).reason).toBeInstanceOf(
        DuplicateLeadError
      );
    }

    const dbLeads = await prisma.lead.count({ where: { mobile: "9555555555" } });
    expect(dbLeads).toBe(1);
    const assignments = await prisma.leadAssignment.count();
    expect(assignments).toBe(3);
  });

  it("saves lead as PENDING when mandatory provider is inactive and retries idempotently", async () => {
    await prisma.provider.update({
      where: { code: "PROVIDER_1" },
      data: { isActive: false },
    });

    const pending = await createAndAllocateLead(
      {
        customerName: "Pending Customer",
        mobile: "9666666666",
        city: "Kolkata",
        serviceId: "SERVICE_1",
        description: "Should stay pending while P1 is inactive",
      },
      { skipNotificationDispatch: true }
    );
    expect(pending.lead.status).toBe("PENDING");
    expect(pending.lead.pendingReason).toContain("Provider 1");
    expect(pending.assignedProviders).toHaveLength(0);

    // Rotation must not have moved and no quota consumed
    const rotation = await prisma.rotationState.findFirst({
      where: { service: { code: "SERVICE_1" } },
    });
    expect(rotation?.lastProviderId).toBeNull();

    // Reactivate Provider 1 and retry
    await prisma.provider.update({
      where: { code: "PROVIDER_1" },
      data: { isActive: true },
    });

    const retried1 = await retryPendingLead(pending.lead.id, {
      skipNotificationDispatch: true,
    });
    expect(retried1.lead.status).toBe("ASSIGNED");
    expect(retried1.assignedProviders).toHaveLength(3);

    // Retrying again must be completely idempotent (no duplicate assignments or double quota)
    const retried2 = await retryPendingLead(pending.lead.id, {
      skipNotificationDispatch: true,
    });
    expect(retried2.alreadyAssigned).toBe(true);
    expect(retried2.assignedProviders).toHaveLength(3);

    const p1 = await prisma.provider.findUnique({
      where: { code: "PROVIDER_1" },
    });
    expect(p1?.used).toBe(1);
    const totalAssignments = await prisma.leadAssignment.count({
      where: { leadId: pending.lead.id },
    });
    expect(totalAssignments).toBe(3);
  });

  it("resets monthly quota automatically when entering a new month period", async () => {
    await prisma.provider.updateMany({
      data: { used: 10, quotaPeriod: "2020-01" },
    });

    const currentPeriod = getCurrentQuotaPeriod();
    const res = await createAndAllocateLead(
      {
        customerName: "New Month Customer",
        mobile: "9777777777",
        city: "Jaipur",
        serviceId: "SERVICE_1",
        description: "Should trigger automatic monthly quota reset",
      },
      { skipNotificationDispatch: true }
    );

    expect(res.lead.status).toBe("ASSIGNED");
    const p1 = await prisma.provider.findUnique({ where: { code: "PROVIDER_1" } });
    expect(p1?.quotaPeriod).toBe(currentPeriod);
    expect(p1?.used).toBe(1);
  });

  it("enforces CHECK (used >= 0 AND used <= quota) directly in PostgreSQL", async () => {
    await expect(
      prisma.provider.update({
        where: { code: "PROVIDER_1" },
        data: { used: 11 },
      })
    ).rejects.toThrow();

    await expect(
      prisma.provider.update({
        where: { code: "PROVIDER_1" },
        data: { used: -1 },
      })
    ).rejects.toThrow();
  });
});
