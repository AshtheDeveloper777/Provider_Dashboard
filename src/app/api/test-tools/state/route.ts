import { NextResponse } from "next/server";
import { isTestToolsAuthenticated } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getCurrentQuotaPeriod, getEffectiveUsed } from "@/lib/period";
import { isForceEmailFailureEnabled } from "@/lib/notifications";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!(await isTestToolsAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const currentPeriod = getCurrentQuotaPeriod();
    const [
      providers,
      services,
      rotationStates,
      pendingLeads,
      failedNotifications,
      sentNotificationsCount,
      recentPayments,
      recentEvents,
      forceEmailFailure,
    ] = await Promise.all([
      prisma.provider.findMany({
        orderBy: { code: "asc" },
        include: {
          providerServices: {
            include: { service: { select: { name: true, code: true } } },
            orderBy: { service: { code: "asc" } },
          },
        },
      }),
      prisma.service.findMany({ orderBy: { code: "asc" } }),
      prisma.rotationState.findMany({
        include: {
          service: { select: { code: true, name: true } },
          lastProvider: { select: { code: true, name: true } },
        },
      }),
      prisma.lead.findMany({
        where: { status: "PENDING" },
        orderBy: { createdAt: "desc" },
        include: {
          service: { select: { name: true, code: true } },
        },
        take: 100,
      }),
      prisma.notification.findMany({
        where: { status: { in: ["FAILED", "PENDING"] } },
        orderBy: { updatedAt: "desc" },
        include: {
          provider: { select: { name: true, email: true } },
          lead: {
            select: {
              customerName: true,
              mobile: true,
              service: { select: { name: true } },
            },
          },
        },
        take: 100,
      }),
      prisma.notification.count({ where: { status: "SENT" } }),
      prisma.payment.findMany({
        orderBy: { createdAt: "desc" },
        take: 25,
        include: {
          provider: { select: { name: true, code: true } },
        },
      }),
      prisma.paymentEvent.findMany({
        orderBy: { receivedAt: "desc" },
        take: 30,
      }),
      isForceEmailFailureEnabled(),
    ]);

    return NextResponse.json({
      quotaPeriod: currentPeriod,
      forceEmailFailure,
      services,
      providers: providers.map((p) => {
        const used = getEffectiveUsed(p.used, p.quotaPeriod, currentPeriod);
        return {
          id: p.id,
          code: p.code,
          name: p.name,
          isActive: p.isActive,
          quota: p.quota,
          used,
          remaining: Math.max(0, p.quota - used),
          quotaPeriod: p.quotaPeriod,
          subscriptionActive: p.subscriptionActive,
          services: p.providerServices.map((ps) => ({
            name: ps.service.name,
            isMandatory: ps.isMandatory,
          })),
        };
      }),
      rotationStates: rotationStates.map((r) => ({
        serviceCode: r.service.code,
        serviceName: r.service.name,
        lastProviderName: r.lastProvider?.name ?? null,
        updatedAt: r.updatedAt,
      })),
      pendingLeads: pendingLeads.map((l) => ({
        id: l.id,
        customerName: l.customerName,
        mobile: l.mobile,
        city: l.city,
        serviceName: l.service.name,
        pendingReason: l.pendingReason,
        createdAt: l.createdAt,
      })),
      notifications: {
        sentCount: sentNotificationsCount,
        pendingOrFailed: failedNotifications.map((n) => ({
          id: n.id,
          leadId: n.leadId,
          customerName: n.lead.customerName,
          mobile: n.lead.mobile,
          serviceName: n.lead.service.name,
          providerName: n.provider.name,
          providerEmail: n.provider.email,
          status: n.status,
          attempts: n.attempts,
          lastError: n.lastError,
          lastAttemptAt: n.lastAttemptAt,
        })),
      },
      payments: recentPayments.map((pay) => ({
        id: pay.id,
        providerId: pay.providerId,
        providerName: pay.provider.name,
        amount: pay.amount,
        currency: pay.currency,
        status: pay.status,
        failureReason: pay.failureReason,
        paidAt: pay.paidAt,
        createdAt: pay.createdAt,
      })),
      paymentEvents: recentEvents.map((evt) => ({
        id: evt.id,
        eventId: evt.eventId,
        paymentId: evt.paymentId,
        eventType: evt.eventType,
        outcome: evt.outcome,
        receivedAt: evt.receivedAt,
      })),
    });
  } catch (err) {
    console.error("GET /api/test-tools/state error:", err);
    return NextResponse.json(
      { error: "Failed to load test tools state." },
      { status: 500 }
    );
  }
}
