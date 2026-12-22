import { NextRequest, NextResponse } from "next/server";
import {
  createAndAllocateLead,
  DuplicateLeadError,
  ServiceNotFoundError,
} from "@/lib/allocation";
import { createLeadSchema } from "@/lib/validation";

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

  const parsed = createLeadSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Validation failed. Please check your input fields.",
        fieldErrors: parsed.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  try {
    const result = await createAndAllocateLead(parsed.data);
    return NextResponse.json(
      {
        ok: true,
        lead: result.lead,
        assignedProviders: result.assignedProviders,
        notifications: result.notifications,
      },
      { status: 201 }
    );
  } catch (err) {
    if (err instanceof DuplicateLeadError) {
      return NextResponse.json(
        {
          error: err.message,
          code: "DUPLICATE_LEAD",
          mobile: err.mobile,
          serviceName: err.serviceName,
        },
        { status: 409 }
      );
    }
    if (err instanceof ServiceNotFoundError) {
      return NextResponse.json(
        { error: err.message, code: "SERVICE_NOT_FOUND" },
        { status: 404 }
      );
    }
    console.error("POST /api/leads error:", err);
    return NextResponse.json(
      { error: "Unable to process enquiry right now. Please try again." },
      { status: 500 }
    );
  }
}
