import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { isTestToolsAuthenticated } from "@/lib/auth";
import { getWebhookSecret } from "@/lib/env";
import { prisma } from "@/lib/prisma";
import {
  createPendingPayment,
  processPaymentWebhook,
  ProviderNotFoundError,
  signWebhookPayload,
} from "@/lib/payments";
import { simulateWebhookSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

/**
 * Server-side webhook simulator for /test-tools.
 * Signs payloads with WEBHOOK_SECRET strictly on the server so the secret
 * NEVER leaves the server or reaches the browser.
 */
export async function POST(req: NextRequest) {
  if (!(await isTestToolsAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = simulateWebhookSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid webhook simulation request.", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const { mode, providerId, eventId: requestedEventId, paymentId: requestedPaymentId } =
    parsed.data;

  let secret: string;
  try {
    secret = getWebhookSecret();
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "WEBHOOK_SECRET missing." },
      { status: 500 }
    );
  }

  try {
    if (mode === "duplicate") {
      // Find explicit or most recent PaymentEvent to replay its exact eventId + payload
      const targetEvent = requestedEventId
        ? await prisma.paymentEvent.findUnique({
            where: { eventId: requestedEventId },
          })
        : await prisma.paymentEvent.findFirst({
            orderBy: { receivedAt: "desc" },
          });

      if (!targetEvent) {
        return NextResponse.json(
          {
            error:
              "No previous webhook event exists to replay. Run a successful or failed payment simulation first.",
          },
          { status: 400 }
        );
      }

      const rawBody = JSON.stringify(targetEvent.payload);
      const signature = signWebhookPayload(rawBody, secret);
      const result = await processPaymentWebhook(rawBody, signature);

      return NextResponse.json({
        mode: "duplicate",
        replayedEventId: targetEvent.eventId,
        webhookHttpStatus: result.httpStatus,
        webhookResponse: result.body,
      });
    }

    if (mode === "invalid_signature") {
      const fakePayload = JSON.stringify({
        eventId: `evt_invalid_${crypto.randomBytes(6).toString("hex")}`,
        paymentId: requestedPaymentId ?? "pay_invalid_sig_test",
        status: "success",
        eventType: "payment.success",
      });
      // Deliberately forged 64-char hex HMAC signature
      const forgedSignature = signWebhookPayload(fakePayload, "wrong-secret-key-for-test");
      const result = await processPaymentWebhook(fakePayload, forgedSignature);

      return NextResponse.json({
        mode: "invalid_signature",
        webhookHttpStatus: result.httpStatus,
        webhookResponse: result.body,
      });
    }

    // mode === "success" | "failed"
    let paymentId = requestedPaymentId;
    let targetProviderName = "";

    if (!paymentId) {
      const targetProviderId =
        providerId ??
        (await prisma.provider.findFirst({ orderBy: { code: "asc" } }))?.id;
      if (!targetProviderId) {
        return NextResponse.json(
          { error: "No provider found to create pending payment." },
          { status: 404 }
        );
      }
      const created = await createPendingPayment({ providerId: targetProviderId });
      paymentId = created.payment.id;
      targetProviderName = created.provider.name;
    }

    const eventId = `evt_${mode}_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
    const payload =
      mode === "success"
        ? {
            eventId,
            paymentId,
            status: "success" as const,
            eventType: "payment.success",
          }
        : {
            eventId,
            paymentId,
            status: "failed" as const,
            eventType: "payment.failed",
            failureReason: "Simulated card decline from /test-tools.",
          };

    const rawBody = JSON.stringify(payload);
    const validSignature = signWebhookPayload(rawBody, secret);
    const result = await processPaymentWebhook(rawBody, validSignature);

    return NextResponse.json({
      mode,
      providerName: targetProviderName || undefined,
      eventId,
      paymentId,
      webhookHttpStatus: result.httpStatus,
      webhookResponse: result.body,
    });
  } catch (err) {
    if (err instanceof ProviderNotFoundError) {
      return NextResponse.json({ error: err.message }, { status: 404 });
    }
    console.error("POST /api/test-tools/webhook-simulate error:", err);
    return NextResponse.json(
      { error: "Webhook simulation failed unexpectedly." },
      { status: 500 }
    );
  }
}
