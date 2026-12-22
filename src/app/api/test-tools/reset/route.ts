import { NextResponse } from "next/server";
import { isTestToolsAuthenticated } from "@/lib/auth";
import { resetDemoData } from "@/lib/reset";

export const dynamic = "force-dynamic";

export async function POST() {
  if (!(await isTestToolsAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const info = await resetDemoData();
    return NextResponse.json({
      ok: true,
      message:
        "Demo data reset complete. All 8 providers restored to active with quota 10 and used 0.",
      ...info,
    });
  } catch (err) {
    console.error("POST /api/test-tools/reset error:", err);
    return NextResponse.json(
      { error: "Failed to reset demo data." },
      { status: 500 }
    );
  }
}
