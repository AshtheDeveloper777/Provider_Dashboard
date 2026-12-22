import { NextRequest, NextResponse } from "next/server";
import { isTestToolsAuthenticated } from "@/lib/auth";
import { setForceEmailFailure } from "@/lib/notifications";
import { toggleSettingSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function PATCH(req: NextRequest) {
  if (!(await isTestToolsAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = toggleSettingSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "forceEmailFailure boolean is required." },
      { status: 400 }
    );
  }

  const enabled = await setForceEmailFailure(parsed.data.forceEmailFailure);
  return NextResponse.json({ ok: true, forceEmailFailure: enabled });
}
