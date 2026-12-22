import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const services = await prisma.service.findMany({
      orderBy: { code: "asc" },
      select: {
        id: true,
        code: true,
        name: true,
        description: true,
        providerServices: {
          orderBy: [{ isMandatory: "desc" }, { poolOrder: "asc" }],
          select: {
            isMandatory: true,
            poolOrder: true,
            provider: {
              select: { id: true, code: true, name: true },
            },
          },
        },
      },
    });

    return NextResponse.json({
      services: services.map((s) => ({
        id: s.id,
        code: s.code,
        name: s.name,
        description: s.description,
        mandatoryProviders: s.providerServices
          .filter((ps) => ps.isMandatory)
          .map((ps) => ps.provider.name),
        poolProviders: s.providerServices
          .filter((ps) => !ps.isMandatory)
          .map((ps) => ps.provider.name),
      })),
    });
  } catch (err) {
    console.error("GET /api/services error:", err);
    return NextResponse.json(
      { error: "Failed to load services from database." },
      { status: 500 }
    );
  }
}
