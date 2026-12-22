import { NextRequest, NextResponse } from "next/server";
import { isTestToolsAuthenticated } from "@/lib/auth";
import {
  LeadNotFoundError,
  retryAllPendingLeads,
  retryPendingLead,
} from "@/lib/allocation";
import { retryPendingSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  if (!(await isTestToolsAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: unknown = {};
  try {
    const text = await req.text();
    body = text ? JSON.parse(text) : {};
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = retryPendingSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid parameters." },
      { status: 400 }
    );
  }

  try {
    if (parsed.data.leadId) {
      const result = await retryPendingLead(parsed.data.leadId);
      return NextResponse.json({
        ok: true,
        leadId: result.lead.id,
        status: result.lead.status,
        alreadyAssigned: result.alreadyAssigned ?? false,
        pendingReason: result.lead.pendingReason,
        assignedProviders: result.assignedProviders.map((p) => p.providerName),
      });
    }

    const batch = await retryAllPendingLeads();
    return NextResponse.json({
      ok: true,
      attempted: batch.attempted,
      assigned: batch.assigned,
      stillPending: batch.stillPending,
      results: batch.results.map((r) => ({
        leadId: r.lead.id,
        customerName: r.lead.customerName,
        status: r.lead.status,
        pendingReason: r.lead.pendingReason,
        assignedProviders: r.assignedProviders.map((p) => p.providerName),
      })),
    });
  } catch (err) {
    if (err instanceof LeadNotFoundError) {
      return NextResponse.json({ error: err.message }, { status: 404 });
    }
    console.error("POST /api/test-tools/retry-pending error:", err);
    return NextResponse.json(
      { error: "Failed to retry pending lead allocation." },
      { status: 500 }
    );
  }
}
