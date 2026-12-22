import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import {
  isTransientConnectionError,
  prisma,
  withTransientDbRetry,
} from "@/lib/prisma";
import { getCurrentQuotaPeriod, getEffectiveUsed } from "@/lib/period";
import { dashboardQuerySchema } from "@/lib/validation";
import { qualifiedTable } from "@/lib/db-schema";

export const dynamic = "force-dynamic";

type PaginatedAssignmentRow = {
  assignmentId: string;
  providerId: string;
  leadId: string;
  customerName: string;
  mobile: string;
  city: string;
  description: string;
  serviceId: string;
  serviceCode: string;
  serviceName: string;
  role: "MANDATORY" | "POOL";
  receivedAt: Date;
  notificationStatus: "PENDING" | "SENT" | "FAILED" | null;
  notificationAttempts: number | null;
  notificationError: string | null;
};

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const parsed = dashboardQuerySchema.safeParse({
    search: sp.get("search") ?? "",
    serviceId: sp.get("serviceId") ?? "",
    page: sp.get("page") ?? 1,
    pageSize: sp.get("pageSize") ?? 5,
  });

  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid query parameters.", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const { search, serviceId, page, pageSize } = parsed.data;
  const currentPeriod = getCurrentQuotaPeriod();

  try {
    const payload = await withTransientDbRetry(async () => {
      // Round 1: fetch metadata + summary counters + all-time counts in parallel
      const [
        services,
        providers,
        pendingLeadsCount,
        failedNotificationsCount,
        totalLeadsCount,
        allTimeGroupCounts,
      ] = await Promise.all([
        prisma.service.findMany({
          orderBy: { code: "asc" },
          select: { id: true, code: true, name: true },
        }),
        prisma.provider.findMany({
          orderBy: { code: "asc" },
          include: {
            providerServices: {
              include: { service: { select: { id: true, code: true, name: true } } },
              orderBy: { service: { code: "asc" } },
            },
          },
        }),
        prisma.lead.count({ where: { status: "PENDING" } }),
        prisma.notification.count({ where: { status: "FAILED" } }),
        prisma.lead.count(),
        prisma.leadAssignment.groupBy({
          by: ["providerId"],
          _count: { _all: true },
        }),
      ]);

      const resolvedServiceId = serviceId
        ? services.find((s) => s.id === serviceId || s.code === serviceId)?.id ?? serviceId
        : "";

      const allTimeCountMap = new Map<string, number>(
        allTimeGroupCounts.map((g) => [g.providerId, g._count._all])
      );

      const hasFilter = Boolean(resolvedServiceId || search);
      const startRank = (page - 1) * pageSize + 1;
      const endRank = page * pageSize;

      const leadTable = qualifiedTable("Lead");
      const assignmentTable = qualifiedTable("LeadAssignment");
      const serviceTable = qualifiedTable("Service");
      const notificationTable = qualifiedTable("Notification");

      const whereConditions: Prisma.Sql[] = [Prisma.sql`TRUE`];
      if (resolvedServiceId) {
        whereConditions.push(Prisma.sql`l."serviceId" = ${resolvedServiceId}`);
      }
      if (search) {
        const pattern = `%${search}%`;
        whereConditions.push(
          Prisma.sql`(l."customerName" ILIKE ${pattern} OR l."mobile" ILIKE ${pattern} OR l."city" ILIKE ${pattern} OR l."description" ILIKE ${pattern})`
        );
      }
      const whereSql = Prisma.join(whereConditions, " AND ");

      // Round 2: filtered counts (only if filter active) + single window-function query for ALL 8 providers' page rows
      const [filteredCountsRaw, pagedRows] = await Promise.all([
        hasFilter
          ? prisma.$queryRaw<Array<{ providerId: string; total: number }>>`
              SELECT a."providerId" AS "providerId", COUNT(*)::int AS "total"
              FROM ${assignmentTable} a
              INNER JOIN ${leadTable} l ON l."id" = a."leadId"
              WHERE ${whereSql}
              GROUP BY a."providerId"
            `
          : Promise.resolve(null),
        prisma.$queryRaw<PaginatedAssignmentRow[]>`
          WITH ranked AS (
            SELECT
              a."id" AS "assignmentId",
              a."providerId" AS "providerId",
              l."id" AS "leadId",
              l."customerName" AS "customerName",
              l."mobile" AS "mobile",
              l."city" AS "city",
              l."description" AS "description",
              s."id" AS "serviceId",
              s."code" AS "serviceCode",
              s."name" AS "serviceName",
              a."role" AS "role",
              a."assignedAt" AS "receivedAt",
              n."status" AS "notificationStatus",
              n."attempts" AS "notificationAttempts",
              n."lastError" AS "notificationError",
              ROW_NUMBER() OVER (PARTITION BY a."providerId" ORDER BY a."assignedAt" DESC, a."id" DESC) AS rn
            FROM ${assignmentTable} a
            INNER JOIN ${leadTable} l ON l."id" = a."leadId"
            INNER JOIN ${serviceTable} s ON s."id" = l."serviceId"
            LEFT JOIN ${notificationTable} n ON n."leadAssignmentId" = a."id"
            WHERE ${whereSql}
          )
          SELECT
            "assignmentId",
            "providerId",
            "leadId",
            "customerName",
            "mobile",
            "city",
            "description",
            "serviceId",
            "serviceCode",
            "serviceName",
            "role",
            "receivedAt",
            "notificationStatus",
            "notificationAttempts",
            "notificationError"
          FROM ranked
          WHERE rn BETWEEN ${startRank} AND ${endRank}
          ORDER BY "providerId" ASC, "receivedAt" DESC
        `,
      ]);

      const filteredCountMap = filteredCountsRaw
        ? new Map<string, number>(filteredCountsRaw.map((r) => [r.providerId, r.total]))
        : allTimeCountMap;

      const leadsByProvider = new Map<string, PaginatedAssignmentRow[]>();
      for (const row of pagedRows) {
        const list = leadsByProvider.get(row.providerId) ?? [];
        list.push(row);
        leadsByProvider.set(row.providerId, list);
      }

      const providerSections = providers.map((provider) => {
        const totalAllTime = allTimeCountMap.get(provider.id) ?? 0;
        const filteredTotal = filteredCountMap.get(provider.id) ?? 0;
        const assignments = leadsByProvider.get(provider.id) ?? [];

        const used = getEffectiveUsed(
          provider.used,
          provider.quotaPeriod,
          currentPeriod
        );
        const remaining = Math.max(0, provider.quota - used);

        return {
          id: provider.id,
          code: provider.code,
          name: provider.name,
          email: provider.email,
          isActive: provider.isActive,
          subscriptionActive: provider.subscriptionActive,
          quota: provider.quota,
          used,
          remaining,
          quotaPeriod: currentPeriod,
          totalLeadsReceived: totalAllTime,
          servicesOffered: provider.providerServices.map((ps) => ({
            id: ps.service.id,
            code: ps.service.code,
            name: ps.service.name,
            isMandatory: ps.isMandatory,
          })),
          leads: assignments.map((a) => ({
            assignmentId: a.assignmentId,
            leadId: a.leadId,
            customerName: a.customerName,
            mobile: a.mobile,
            city: a.city,
            description: a.description,
            serviceId: a.serviceId,
            serviceCode: a.serviceCode,
            serviceName: a.serviceName,
            role: a.role,
            receivedAt: a.receivedAt,
            notificationStatus: a.notificationStatus ?? "PENDING",
            notificationAttempts: a.notificationAttempts ?? 0,
            notificationError: a.notificationError ?? null,
          })),
          pagination: {
            page,
            pageSize,
            totalItems: filteredTotal,
            totalPages: Math.max(1, Math.ceil(filteredTotal / pageSize)),
          },
        };
      });

      return {
        generatedAt: new Date().toISOString(),
        quotaPeriod: currentPeriod,
        summary: {
          totalLeads: totalLeadsCount,
          pendingLeads: pendingLeadsCount,
          failedNotifications: failedNotificationsCount,
          activeProviders: providers.filter((p) => p.isActive).length,
          totalProviders: providers.length,
        },
        services,
        providers: providerSections,
        filters: { search, serviceId: resolvedServiceId, page, pageSize },
      };
    });

    return NextResponse.json(payload);
  } catch (err) {
    console.error("GET /api/dashboard error:", err);
    if (isTransientConnectionError(err)) {
      return NextResponse.json(
        {
          error:
            "Temporarily unable to reach PostgreSQL database. Retrying automatically...",
          transient: true,
        },
        { status: 503 }
      );
    }
    return NextResponse.json(
      { error: "Failed to load dashboard data from database." },
      { status: 500 }
    );
  }
}
