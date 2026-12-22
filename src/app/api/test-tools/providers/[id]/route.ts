import { NextRequest, NextResponse } from "next/server";
import { isTestToolsAuthenticated } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { toggleProviderSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  if (!(await isTestToolsAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = toggleProviderSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "isActive boolean is required." },
      { status: 400 }
    );
  }

  try {
    const updated = await prisma.provider.update({
      where: { id },
      data: { isActive: parsed.data.isActive },
      select: {
        id: true,
        code: true,
        name: true,
        isActive: true,
        quota: true,
        used: true,
      },
    });
    return NextResponse.json({ ok: true, provider: updated });
  } catch (err) {
    console.error("PATCH /api/test-tools/providers/[id] error:", err);
    return NextResponse.json({ error: "Provider not found." }, { status: 404 });
  }
}
