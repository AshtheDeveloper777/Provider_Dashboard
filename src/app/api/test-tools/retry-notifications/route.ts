import { NextRequest, NextResponse } from "next/server";
import { isTestToolsAuthenticated } from "@/lib/auth";
import { retryNotifications } from "@/lib/notifications";
import { retryNotificationSchema } from "@/lib/validation";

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

  const parsed = retryNotificationSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid parameters." },
      { status: 400 }
    );
  }

  try {
    const result = await retryNotifications(parsed.data.notificationId);
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    console.error("POST /api/test-tools/retry-notifications error:", err);
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Failed to retry notifications.",
      },
      { status: 500 }
    );
  }
}
