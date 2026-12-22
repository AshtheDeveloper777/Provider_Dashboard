import { NextRequest, NextResponse } from "next/server";
import { createPendingPayment, ProviderNotFoundError } from "@/lib/payments";
import { subscribeSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON request body." },
      { status: 400 }
    );
  }

  const parsed = subscribeSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Validation failed.",
        details: parsed.error.flatten(),
      },
      { status: 400 }
    );
  }

  try {
    const { payment, provider } = await createPendingPayment(parsed.data);
    return NextResponse.json(
      {
        ok: true,
        paymentId: payment.id,
        providerId: provider.id,
        providerName: provider.name,
        status: payment.status, // Always PENDING until verified webhook arrives
        planName: payment.planName,
        amount: payment.amount,
        currency: payment.currency,
        message:
          "Subscription payment record created as PENDING. Subscription activates and quota resets only after a verified payment webhook.",
      },
      { status: 201 }
    );
  } catch (err) {
    if (err instanceof ProviderNotFoundError) {
      return NextResponse.json({ error: err.message }, { status: 404 });
    }
    console.error("POST /api/subscribe error:", err);
    return NextResponse.json(
      { error: "Failed to create pending subscription payment." },
      { status: 500 }
    );
  }
}
