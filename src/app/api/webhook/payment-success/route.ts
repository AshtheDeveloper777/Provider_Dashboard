import { NextRequest, NextResponse } from "next/server";
import {
  processPaymentWebhook,
  WEBHOOK_SIGNATURE_HEADER,
} from "@/lib/payments";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  // Always read the exact raw body bytes for HMAC-SHA256 verification
  const rawBody = await req.text();
  const signatureHeader = req.headers.get(WEBHOOK_SIGNATURE_HEADER);

  try {
    const result = await processPaymentWebhook(rawBody, signatureHeader);
    return NextResponse.json(result.body, { status: result.httpStatus });
  } catch (err) {
    console.error("POST /api/webhook/payment-success error:", err);
    return NextResponse.json(
      { error: "Unexpected error processing payment webhook." },
      { status: 500 }
    );
  }
}
