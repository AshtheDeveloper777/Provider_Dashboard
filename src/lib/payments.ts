import crypto from "crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { getWebhookSecret } from "./env";
import { getCurrentQuotaPeriod } from "./period";
import { DEFAULT_MONTHLY_QUOTA } from "./seed-data";
import { webhookPayloadSchema } from "./validation";
import { ALLOCATION_ADVISORY_LOCK_KEY, ALLOCATION_TX_OPTIONS } from "./allocation";
import { qualifiedTable } from "./db-schema";

export const WEBHOOK_SIGNATURE_HEADER = "x-webhook-signature";
export const DEFAULT_SUBSCRIPTION_AMOUNT = 99900; // Rs. 999.00 in paise
export const DEFAULT_SUBSCRIPTION_CURRENCY = "INR";
export const DEFAULT_SUBSCRIPTION_PLAN = "Monthly Plan (10 Leads)";

export function signWebhookPayload(rawBody: string, secret: string): string {
  return crypto.createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");
}

export function verifyWebhookSignature(
  rawBody: string,
  signatureHeader: string | null,
  secret: string
): boolean {
  if (!signatureHeader) return false;
  const trimmed = signatureHeader.trim();
  const hexPart = trimmed.toLowerCase().startsWith("sha256=")
    ? trimmed.slice(7)
    : trimmed;

  if (!/^[0-9a-f]{64}$/i.test(hexPart)) return false;

  const expectedHex = signWebhookPayload(rawBody, secret);
  const providedBuf = Buffer.from(hexPart.toLowerCase(), "hex");
  const expectedBuf = Buffer.from(expectedHex.toLowerCase(), "hex");

  if (providedBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(providedBuf, expectedBuf);
}

export class ProviderNotFoundError extends Error {
  constructor(providerId: string) {
    super(`Provider "${providerId}" was not found.`);
    this.name = "ProviderNotFoundError";
  }
}

export async function createPendingPayment(input: {
  providerId: string;
  planName?: string;
  amount?: number;
  currency?: string;
}) {
  const provider = await prisma.provider.findFirst({
    where: {
      OR: [{ id: input.providerId }, { code: input.providerId }],
    },
    select: { id: true, code: true, name: true, quota: true, used: true },
  });

  if (!provider) {
    throw new ProviderNotFoundError(input.providerId);
  }

  const payment = await prisma.payment.create({
    data: {
      providerId: provider.id,
      planName: input.planName ?? DEFAULT_SUBSCRIPTION_PLAN,
      amount: input.amount ?? DEFAULT_SUBSCRIPTION_AMOUNT,
      currency: input.currency ?? DEFAULT_SUBSCRIPTION_CURRENCY,
      status: "PENDING",
    },
  });

  return { payment, provider };
}

export type WebhookProcessResult = {
  httpStatus: number;
  body: Record<string, unknown>;
};

/**
 * Verifies raw-body HMAC-SHA256 signature with timingSafeEqual and processes
 * payment webhook idempotently inside a single database transaction.
 */
export async function processPaymentWebhook(
  rawBody: string,
  signatureHeader: string | null,
  options?: { secretOverride?: string; now?: Date }
): Promise<WebhookProcessResult> {
  let secret: string;
  try {
    secret = options?.secretOverride ?? getWebhookSecret();
  } catch (err) {
    return {
      httpStatus: 500,
      body: {
        error: err instanceof Error ? err.message : "Webhook secret not configured.",
      },
    };
  }

  // Reject invalid signatures BEFORE touching the database (prevents eventId poisoning)
  if (!verifyWebhookSignature(rawBody, signatureHeader, secret)) {
    return {
      httpStatus: 401,
      body: {
        error: "Invalid or missing webhook signature.",
        rejected: true,
        reason: "INVALID_SIGNATURE",
      },
    };
  }

  let jsonBody: unknown;
  try {
    jsonBody = JSON.parse(rawBody);
  } catch {
    return {
      httpStatus: 400,
      body: { error: "Malformed JSON payload." },
    };
  }

  const parsed = webhookPayloadSchema.safeParse(jsonBody);
  if (!parsed.success) {
    return {
      httpStatus: 400,
      body: {
        error: "Invalid webhook payload.",
        details: parsed.error.flatten(),
      },
    };
  }

  const payload = parsed.data;
  const eventType =
    payload.eventType ??
    (payload.status === "success" ? "payment.success" : "payment.failed");
  const currentPeriod = getCurrentQuotaPeriod(options?.now);
  const now = options?.now ?? new Date();

  try {
    return await prisma.$transaction(async (tx) => {
      // Take the same advisory lock so quota reset never races with an active allocation
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${ALLOCATION_ADVISORY_LOCK_KEY})`;

      // 1. Insert unique eventId first; P2002 rejects duplicates atomically
      const eventRecord = await tx.paymentEvent.create({
        data: {
          eventId: payload.eventId,
          eventType,
          outcome: "PROCESSING",
          payload: jsonBody as Prisma.InputJsonValue,
        },
      });

      // 2. Lock and read target payment row
      const paymentTable = qualifiedTable("Payment");
      const lockedRows = await tx.$queryRaw<
        Array<{ id: string; providerId: string; status: string }>
      >`
        SELECT "id", "providerId", "status"
        FROM ${paymentTable}
        WHERE "id" = ${payload.paymentId}
        FOR UPDATE
      `;

      const payment = lockedRows[0];
      if (!payment) {
        await tx.paymentEvent.update({
          where: { id: eventRecord.id },
          data: { outcome: "PAYMENT_NOT_FOUND" },
        });
        return {
          httpStatus: 404,
          body: {
            error: `Payment "${payload.paymentId}" not found.`,
            eventId: payload.eventId,
            outcome: "PAYMENT_NOT_FOUND",
          },
        };
      }

      // 3. Only transition payment if still PENDING (prevents repeat resets on a different eventId too)
      if (payload.status === "success") {
        const updatedPayment = await tx.payment.updateMany({
          where: { id: payment.id, status: "PENDING" },
          data: {
            status: "SUCCESS",
            paidAt: now,
            failureReason: null,
          },
        });

        if (updatedPayment.count === 0) {
          await tx.paymentEvent.update({
            where: { id: eventRecord.id },
            data: { paymentId: payment.id, outcome: "IGNORED_NOT_PENDING" },
          });
          return {
            httpStatus: 409,
            body: {
              error: `Payment is already in status ${payment.status}; quota was not reset.`,
              eventId: payload.eventId,
              paymentId: payment.id,
              paymentStatus: payment.status,
              outcome: "IGNORED_NOT_PENDING",
              duplicate: true,
            },
          };
        }

        const updatedProvider = await tx.provider.update({
          where: { id: payment.providerId },
          data: {
            subscriptionActive: true,
            quota: DEFAULT_MONTHLY_QUOTA,
            used: 0,
            quotaPeriod: currentPeriod,
            subscriptionUpdatedAt: now,
          },
          select: {
            id: true,
            code: true,
            name: true,
            quota: true,
            used: true,
            quotaPeriod: true,
            subscriptionActive: true,
          },
        });

        await tx.paymentEvent.update({
          where: { id: eventRecord.id },
          data: { paymentId: payment.id, outcome: "APPLIED_SUCCESS" },
        });

        return {
          httpStatus: 200,
          body: {
            ok: true,
            eventId: payload.eventId,
            paymentId: payment.id,
            paymentStatus: "SUCCESS",
            outcome: "APPLIED_SUCCESS",
            provider: updatedProvider,
          },
        };
      }

      // status === "failed"
      const updatedPayment = await tx.payment.updateMany({
        where: { id: payment.id, status: "PENDING" },
        data: {
          status: "FAILED",
          failureReason:
            payload.failureReason ?? "Payment declined by gateway (simulated).",
        },
      });

      if (updatedPayment.count === 0) {
        await tx.paymentEvent.update({
          where: { id: eventRecord.id },
          data: { paymentId: payment.id, outcome: "IGNORED_NOT_PENDING" },
        });
        return {
          httpStatus: 409,
          body: {
            error: `Payment is already in status ${payment.status}; no update applied.`,
            eventId: payload.eventId,
            paymentId: payment.id,
            paymentStatus: payment.status,
            outcome: "IGNORED_NOT_PENDING",
            duplicate: true,
          },
        };
      }

      await tx.paymentEvent.update({
        where: { id: eventRecord.id },
        data: { paymentId: payment.id, outcome: "APPLIED_FAILED" },
      });

      return {
        httpStatus: 200,
        body: {
          ok: true,
          eventId: payload.eventId,
          paymentId: payment.id,
          paymentStatus: "FAILED",
          outcome: "APPLIED_FAILED",
          message: "Payment failure recorded. Subscription was NOT activated and quota was NOT reset.",
        },
      };
    }, ALLOCATION_TX_OPTIONS);
  } catch (err) {
    if (
      err instanceof Prisma.PrismaClientKnownRequestError &&
      err.code === "P2002"
    ) {
      return {
        httpStatus: 409,
        body: {
          error: "Duplicate webhook event rejected.",
          duplicate: true,
          eventId: payload.eventId,
          reason: "DUPLICATE_EVENT_ID",
        },
      };
    }
    throw err;
  }
}
