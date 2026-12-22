import { prisma } from "./prisma";
import { getCurrentQuotaPeriod } from "./period";
import {
  DEFAULT_MONTHLY_QUOTA,
  FORCE_EMAIL_FAILURE_SETTING_KEY,
} from "./seed-data";
import { ALLOCATION_ADVISORY_LOCK_KEY, ALLOCATION_TX_OPTIONS } from "./allocation";

/**
 * Resets all transactional demo data (leads, assignments, notifications, payments,
 * payment events, rotation cursors, and provider quotas/active state) while preserving
 * the canonical 3 services, 8 providers, and allocation rules.
 */
export async function resetDemoData() {
  const currentPeriod = getCurrentQuotaPeriod();

  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${ALLOCATION_ADVISORY_LOCK_KEY})`;

    await tx.notification.deleteMany();
    await tx.leadAssignment.deleteMany();
    await tx.lead.deleteMany();
    await tx.paymentEvent.deleteMany();
    await tx.payment.deleteMany();

    await tx.rotationState.updateMany({
      data: { lastProviderId: null },
    });

    await tx.provider.updateMany({
      data: {
        isActive: true,
        quota: DEFAULT_MONTHLY_QUOTA,
        used: 0,
        quotaPeriod: currentPeriod,
        subscriptionActive: true,
        subscriptionUpdatedAt: null,
      },
    });

    await tx.systemSetting.upsert({
      where: { key: FORCE_EMAIL_FAILURE_SETTING_KEY },
      update: { value: "false" },
      create: { key: FORCE_EMAIL_FAILURE_SETTING_KEY, value: "false" },
    });

    return { resetAt: new Date().toISOString(), quotaPeriod: currentPeriod };
  }, ALLOCATION_TX_OPTIONS);
}
