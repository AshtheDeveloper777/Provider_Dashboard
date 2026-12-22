import { prisma } from "./prisma";
import { FORCE_EMAIL_FAILURE_SETTING_KEY } from "./seed-data";

export async function isForceEmailFailureEnabled(): Promise<boolean> {
  const row = await prisma.systemSetting.findUnique({
    where: { key: FORCE_EMAIL_FAILURE_SETTING_KEY },
  });
  return row?.value === "true";
}

export async function setForceEmailFailure(enabled: boolean): Promise<boolean> {
  await prisma.systemSetting.upsert({
    where: { key: FORCE_EMAIL_FAILURE_SETTING_KEY },
    update: { value: enabled ? "true" : "false" },
    create: {
      key: FORCE_EMAIL_FAILURE_SETTING_KEY,
      value: enabled ? "true" : "false",
    },
  });
  return enabled;
}

export type NotificationDeliveryResult = {
  notificationId: string;
  leadId: string;
  providerId: string;
  providerName: string;
  status: "SENT" | "FAILED";
  attempts: number;
  error: string | null;
};

/**
 * Attempts to deliver a single persisted Notification record.
 * NEVER creates or modifies LeadAssignment, Lead, Provider.used, or RotationState.
 */
export async function deliverNotification(
  notificationId: string,
  options?: { forceFailOverride?: boolean }
): Promise<NotificationDeliveryResult> {
  const record = await prisma.notification.findUnique({
    where: { id: notificationId },
    include: {
      provider: { select: { id: true, name: true, email: true } },
      lead: {
        select: {
          id: true,
          customerName: true,
          mobile: true,
          city: true,
          service: { select: { name: true } },
        },
      },
    },
  });

  if (!record) {
    throw new Error(`Notification ${notificationId} not found.`);
  }

  // Idempotent: do not re-send already delivered notifications
  if (record.status === "SENT") {
    return {
      notificationId: record.id,
      leadId: record.leadId,
      providerId: record.providerId,
      providerName: record.provider.name,
      status: "SENT",
      attempts: record.attempts,
      error: null,
    };
  }

  const shouldFail =
    options?.forceFailOverride ?? (await isForceEmailFailureEnabled());
  const now = new Date();

  if (shouldFail) {
    const errorMessage =
      "Simulated SMTP delivery failure (force_email_failure toggle is ON).";
    const updated = await prisma.notification.update({
      where: { id: record.id },
      data: {
        status: "FAILED",
        attempts: { increment: 1 },
        lastError: errorMessage,
        lastAttemptAt: now,
      },
    });
    console.warn(
      JSON.stringify({
        event: "notification.failed",
        notificationId: updated.id,
        leadId: record.leadId,
        provider: record.provider.name,
        email: record.provider.email,
        attempts: updated.attempts,
        error: errorMessage,
      })
    );
    return {
      notificationId: updated.id,
      leadId: record.leadId,
      providerId: record.providerId,
      providerName: record.provider.name,
      status: "FAILED",
      attempts: updated.attempts,
      error: errorMessage,
    };
  }

  // Simulated email delivery (replace with Resend/SMTP transport when credentials are configured)
  console.info(
    JSON.stringify({
      event: "notification.sent",
      notificationId: record.id,
      leadId: record.leadId,
      provider: record.provider.name,
      to: record.provider.email,
      service: record.lead.service.name,
      customer: record.lead.customerName,
      city: record.lead.city,
    })
  );

  const updated = await prisma.notification.update({
    where: { id: record.id },
    data: {
      status: "SENT",
      attempts: { increment: 1 },
      sentAt: now,
      lastAttemptAt: now,
      lastError: null,
    },
  });

  return {
    notificationId: updated.id,
    leadId: record.leadId,
    providerId: record.providerId,
    providerName: record.provider.name,
    status: "SENT",
    attempts: updated.attempts,
    error: null,
  };
}

/**
 * Post-commit notification dispatcher for a lead.
 * Reads the failure toggle once and dispatches all 3 notifications concurrently
 * so POST /api/leads settles quickly without risking lead/assignment loss.
 */
export async function dispatchNotificationsForLead(
  leadId: string
): Promise<NotificationDeliveryResult[]> {
  const [forceFail, notifications] = await Promise.all([
    isForceEmailFailureEnabled(),
    prisma.notification.findMany({
      where: {
        leadId,
        status: { in: ["PENDING", "FAILED"] },
      },
      select: { id: true },
      orderBy: { createdAt: "asc" },
    }),
  ]);

  const settled = await Promise.allSettled(
    notifications.map((notif) =>
      deliverNotification(notif.id, { forceFailOverride: forceFail })
    )
  );

  const results: NotificationDeliveryResult[] = [];
  for (const item of settled) {
    if (item.status === "fulfilled") {
      results.push(item.value);
    } else {
      console.error("Unexpected notification dispatch error:", item.reason);
    }
  }
  return results;
}

/**
 * Retries a single failed/pending notification or all failed/pending notifications.
 * Strictly leaves LeadAssignment, Lead, Provider.used, and RotationState untouched.
 */
export async function retryNotifications(
  notificationId?: string
): Promise<{
  attempted: number;
  sent: number;
  failed: number;
  results: NotificationDeliveryResult[];
}> {
  const [forceFail, targets] = await Promise.all([
    isForceEmailFailureEnabled(),
    notificationId
      ? prisma.notification.findMany({
          where: { id: notificationId },
          select: { id: true },
        })
      : prisma.notification.findMany({
          where: { status: { in: ["FAILED", "PENDING"] } },
          select: { id: true },
          orderBy: { createdAt: "asc" },
        }),
  ]);

  const settled = await Promise.allSettled(
    targets.map((target) =>
      deliverNotification(target.id, { forceFailOverride: forceFail })
    )
  );

  const results: NotificationDeliveryResult[] = [];
  for (const item of settled) {
    if (item.status === "fulfilled") {
      results.push(item.value);
    } else {
      console.error("Unexpected notification retry error:", item.reason);
    }
  }

  return {
    attempted: results.length,
    sent: results.filter((r) => r.status === "SENT").length,
    failed: results.filter((r) => r.status === "FAILED").length,
    results,
  };
}
