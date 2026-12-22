import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDemoData } from "@/lib/reset";
import { createAndAllocateLead } from "@/lib/allocation";
import { retryNotifications, setForceEmailFailure } from "@/lib/notifications";

describe("Notification failures & safe retry recovery", () => {
  beforeEach(async () => {
    await resetDemoData();
  });

  afterAll(async () => {
    await resetDemoData();
    await prisma.$disconnect();
  });

  it("keeps lead and assignments when email fails, and retries without duplicating assignments", async () => {
    await setForceEmailFailure(true);

    const res = await createAndAllocateLead({
      customerName: "Recovery Customer",
      mobile: "9888888888",
      city: "Ahmedabad",
      serviceId: "SERVICE_1",
      description: "Testing notification failure and safe retry recovery",
    });

    expect(res.lead.status).toBe("ASSIGNED");
    expect(res.assignedProviders).toHaveLength(3);
    expect(res.notifications).toHaveLength(3);
    expect(res.notifications.every((n) => n.status === "FAILED")).toBe(true);

    const assignmentsBefore = await prisma.leadAssignment.count({
      where: { leadId: res.lead.id },
    });
    expect(assignmentsBefore).toBe(3);

    // Disable forced failure and retry notifications
    await setForceEmailFailure(false);
    const retryRes = await retryNotifications();
    expect(retryRes.attempted).toBe(3);
    expect(retryRes.sent).toBe(3);
    expect(retryRes.failed).toBe(0);

    // Verify assignments & quotas were NOT duplicated or modified
    const assignmentsAfter = await prisma.leadAssignment.count({
      where: { leadId: res.lead.id },
    });
    expect(assignmentsAfter).toBe(3);

    const p1 = await prisma.provider.findUnique({ where: { code: "PROVIDER_1" } });
    expect(p1?.used).toBe(1);
  });
});
