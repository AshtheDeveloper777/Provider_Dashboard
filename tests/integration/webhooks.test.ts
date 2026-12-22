import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDemoData } from "@/lib/reset";
import {
  createPendingPayment,
  processPaymentWebhook,
  signWebhookPayload,
} from "@/lib/payments";

const SECRET = process.env.WEBHOOK_SECRET ?? "test-webhook-secret-minimum-length-32chars";

describe("Subscriptions & Payment Webhook security", () => {
  beforeEach(async () => {
    await resetDemoData();
  });

  afterAll(async () => {
    await resetDemoData();
    await prisma.$disconnect();
  });

  it("creates PENDING payment without activating subscription or resetting quota", async () => {
    await prisma.provider.update({
      where: { code: "PROVIDER_1" },
      data: { used: 10, subscriptionActive: false },
    });

    const { payment } = await createPendingPayment({ providerId: "PROVIDER_1" });
    expect(payment.status).toBe("PENDING");

    const prov = await prisma.provider.findUnique({ where: { code: "PROVIDER_1" } });
    expect(prov?.used).toBe(10);
    expect(prov?.subscriptionActive).toBe(false);
  });

  it("rejects invalid webhook signatures with 401 without touching the database", async () => {
    const { payment } = await createPendingPayment({ providerId: "PROVIDER_1" });
    const rawBody = JSON.stringify({
      eventId: "evt_forged_1",
      paymentId: payment.id,
      status: "success",
    });
    const wrongSig = signWebhookPayload(rawBody, "wrong-secret-value");

    const res = await processPaymentWebhook(rawBody, wrongSig, {
      secretOverride: SECRET,
    });
    expect(res.httpStatus).toBe(401);

    const eventsCount = await prisma.paymentEvent.count();
    expect(eventsCount).toBe(0);
    const dbPay = await prisma.payment.findUnique({ where: { id: payment.id } });
    expect(dbPay?.status).toBe("PENDING");
  });

  it("handles valid success webhook once and rejects duplicate eventId with 409", async () => {
    await prisma.provider.update({
      where: { code: "PROVIDER_1" },
      data: { used: 10, subscriptionActive: false },
    });

    const { payment } = await createPendingPayment({ providerId: "PROVIDER_1" });
    const rawBody = JSON.stringify({
      eventId: "evt_success_unique_1",
      paymentId: payment.id,
      status: "success",
    });
    const validSig = signWebhookPayload(rawBody, SECRET);

    const first = await processPaymentWebhook(rawBody, validSig, {
      secretOverride: SECRET,
    });
    expect(first.httpStatus).toBe(200);

    const afterSuccess = await prisma.provider.findUnique({
      where: { code: "PROVIDER_1" },
    });
    expect(afterSuccess?.subscriptionActive).toBe(true);
    expect(afterSuccess?.used).toBe(0);
    expect(afterSuccess?.quota).toBe(10);

    // Consume 3 leads after renewal
    await prisma.provider.update({
      where: { code: "PROVIDER_1" },
      data: { used: 3 },
    });

    // Replay exact same webhook eventId -> MUST reject with 409 and NOT reset used back to 0!
    const dup = await processPaymentWebhook(rawBody, validSig, {
      secretOverride: SECRET,
    });
    expect(dup.httpStatus).toBe(409);

    const afterDup = await prisma.provider.findUnique({
      where: { code: "PROVIDER_1" },
    });
    expect(afterDup?.used).toBe(3);

    // Even a brand new eventId targeting the already-SUCCESS payment MUST NOT reset quota again!
    const secondEventBody = JSON.stringify({
      eventId: "evt_success_second_id",
      paymentId: payment.id,
      status: "success",
    });
    const secondSig = signWebhookPayload(secondEventBody, SECRET);
    const secondRes = await processPaymentWebhook(secondEventBody, secondSig, {
      secretOverride: SECRET,
    });
    expect(secondRes.httpStatus).toBe(409);
    const afterSecond = await prisma.provider.findUnique({
      where: { code: "PROVIDER_1" },
    });
    expect(afterSecond?.used).toBe(3);
  });

  it("handles failed payment webhook without resetting quota or activating subscription", async () => {
    await prisma.provider.update({
      where: { code: "PROVIDER_2" },
      data: { used: 9, subscriptionActive: false },
    });

    const { payment } = await createPendingPayment({ providerId: "PROVIDER_2" });
    const rawBody = JSON.stringify({
      eventId: "evt_failed_1",
      paymentId: payment.id,
      status: "failed",
      failureReason: "Insufficient funds",
    });
    const validSig = signWebhookPayload(rawBody, SECRET);

    const res = await processPaymentWebhook(rawBody, validSig, {
      secretOverride: SECRET,
    });
    expect(res.httpStatus).toBe(200);

    const dbPay = await prisma.payment.findUnique({ where: { id: payment.id } });
    expect(dbPay?.status).toBe("FAILED");
    expect(dbPay?.failureReason).toBe("Insufficient funds");

    const prov = await prisma.provider.findUnique({ where: { code: "PROVIDER_2" } });
    expect(prov?.used).toBe(9);
    expect(prov?.subscriptionActive).toBe(false);
  });
});
