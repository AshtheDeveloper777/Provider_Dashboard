import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { isTestToolsAuthenticated } from "@/lib/auth";
import {
  createAndAllocateLead,
  DuplicateLeadError,
} from "@/lib/allocation";
import { generateLeadsSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

const SAMPLE_CITIES = [
  "Mumbai",
  "Bengaluru",
  "Delhi",
  "Hyderabad",
  "Pune",
  "Chennai",
  "Kolkata",
  "Ahmedabad",
];

const SERVICE_CODES = ["SERVICE_1", "SERVICE_2", "SERVICE_3"] as const;

function randomTenDigitMobile(): string {
  // Prefix with 9 + 9 random digits using CSPRNG to prevent collisions across batches
  const num = crypto.randomInt(100_000_000, 999_999_999);
  return `9${num}`;
}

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

  const parsed = generateLeadsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid request parameters.", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const { count, serviceCode } = parsed.data;
  const startedAt = Date.now();
  const batchTag = crypto.randomBytes(2).toString("hex").toUpperCase();

  const tasks = Array.from({ length: count }, (_, idx) => {
    const targetService =
      serviceCode === "MIXED"
        ? SERVICE_CODES[idx % SERVICE_CODES.length]
        : serviceCode;
    const mobile = randomTenDigitMobile();
    const city = SAMPLE_CITIES[idx % SAMPLE_CITIES.length];

    return createAndAllocateLead({
      customerName: `Test Customer ${batchTag}-${idx + 1}`,
      mobile,
      city,
      serviceId: targetService,
      description: `Automated ${count}-lead concurrent test batch (${batchTag}) for ${targetService}.`,
    });
  });

  const settled = await Promise.allSettled(tasks);
  const durationMs = Date.now() - startedAt;

  let assignedCount = 0;
  let pendingCount = 0;
  let duplicateCount = 0;
  let errorCount = 0;
  let failedNotifsCount = 0;

  const sampleResults: Array<{
    mobile?: string;
    service?: string;
    status: string;
    providers?: string[];
    reason?: string;
    error?: string;
  }> = [];

  for (const item of settled) {
    if (item.status === "fulfilled") {
      const { lead, assignedProviders, notifications } = item.value;
      if (lead.status === "ASSIGNED") {
        assignedCount += 1;
      } else {
        pendingCount += 1;
      }
      failedNotifsCount += notifications.filter((n) => n.status === "FAILED").length;
      sampleResults.push({
        mobile: lead.mobile,
        service: lead.serviceName,
        status: lead.status,
        providers: assignedProviders.map((p) => p.providerName),
        reason: lead.pendingReason ?? undefined,
      });
    } else {
      if (item.reason instanceof DuplicateLeadError) {
        duplicateCount += 1;
        sampleResults.push({ status: "DUPLICATE", error: item.reason.message });
      } else {
        errorCount += 1;
        sampleResults.push({
          status: "ERROR",
          error:
            item.reason instanceof Error ? item.reason.message : "Unknown error",
        });
      }
    }
  }

  return NextResponse.json({
    ok: errorCount === 0,
    requested: count,
    serviceCode,
    durationMs,
    summary: {
      assigned: assignedCount,
      pending: pendingCount,
      duplicates: duplicateCount,
      errors: errorCount,
      failedNotifications: failedNotifsCount,
    },
    results: sampleResults,
  });
}
