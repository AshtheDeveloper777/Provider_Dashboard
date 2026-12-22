"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  Search,
  Users,
} from "lucide-react";

type LeadItem = {
  assignmentId: string;
  leadId: string;
  customerName: string;
  mobile: string;
  city: string;
  description: string;
  serviceId: string;
  serviceCode: string;
  serviceName: string;
  role: "MANDATORY" | "POOL";
  receivedAt: string;
  notificationStatus: "PENDING" | "SENT" | "FAILED";
  notificationAttempts: number;
  notificationError: string | null;
};

type ProviderSection = {
  id: string;
  code: string;
  name: string;
  email: string;
  isActive: boolean;
  subscriptionActive: boolean;
  quota: number;
  used: number;
  remaining: number;
  quotaPeriod: string;
  totalLeadsReceived: number;
  servicesOffered: Array<{
    id: string;
    code: string;
    name: string;
    isMandatory: boolean;
  }>;
  leads: LeadItem[];
  pagination: {
    page: number;
    pageSize: number;
    totalItems: number;
    totalPages: number;
  };
};

type DashboardPayload = {
  generatedAt: string;
  quotaPeriod: string;
  summary: {
    totalLeads: number;
    pendingLeads: number;
    failedNotifications: number;
    activeProviders: number;
    totalProviders: number;
  };
  services: Array<{ id: string; code: string; name: string }>;
  providers: ProviderSection[];
};

const POLL_INTERVAL_MS = 3000;

function formatDate(iso: string): string {
  const date = new Date(iso);
  return date.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function ProviderDashboard() {
  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [serviceId, setServiceId] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(5);

  const [data, setData] = useState<DashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [pollCount, setPollCount] = useState(0);

  const activeAbortRef = useRef<AbortController | null>(null);
  const inFlightRef = useRef(false);

  // Debounce search text
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const fetchDashboard = useCallback(
    async (options?: { manual?: boolean; abortExisting?: boolean }) => {
      // Never abort an in-flight background poll on slow connections
      if (inFlightRef.current && !options?.abortExisting) {
        return;
      }

      if (options?.abortExisting && activeAbortRef.current) {
        activeAbortRef.current.abort();
      }

      const controller = new AbortController();
      activeAbortRef.current = controller;
      inFlightRef.current = true;

      if (options?.manual) setRefreshing(true);

      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(pageSize),
      });
      if (debouncedSearch) params.set("search", debouncedSearch);
      if (serviceId) params.set("serviceId", serviceId);

      try {
        const res = await fetch(`/api/dashboard?${params.toString()}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          throw new Error(body.error ?? `HTTP ${res.status}`);
        }
        const json = (await res.json()) as DashboardPayload;
        setData(json);
        setError(null);
        setLastUpdated(new Date());
        setPollCount((c) => c + 1);
      } catch (err) {
        if ((err as Error).name === "AbortError") return;
        setError(err instanceof Error ? err.message : "Failed to load dashboard.");
      } finally {
        if (activeAbortRef.current === controller) {
          inFlightRef.current = false;
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [debouncedSearch, serviceId, page, pageSize]
  );

  // Sequential recursive 3-second polling: waits for the previous fetch to settle
  // before scheduling the next 3s tick, so slow networks never cause ERR_ABORTED loops.
  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const scheduleNext = () => {
      if (cancelled) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        void runLoop(false);
      }, POLL_INTERVAL_MS);
    };

    const runLoop = async (abortExisting: boolean) => {
      if (cancelled) return;
      if (!document.hidden || abortExisting) {
        await fetchDashboard({ abortExisting });
      }
      scheduleNext();
    };

    // Immediate fetch on mount or when filters/search/page change
    void runLoop(true);

    const handleVisibility = () => {
      if (!document.hidden) {
        void fetchDashboard({ abortExisting: false });
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", handleVisibility);
      activeAbortRef.current?.abort();
      inFlightRef.current = false;
    };
  }, [fetchDashboard]);

  const maxTotalPages = data
    ? Math.max(1, ...data.providers.map((p) => p.pagination.totalPages))
    : 1;

  return (
    <div className="space-y-6">
      {/* Header & Live Status */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            Provider Dashboard
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-800">
            <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
            <span>
              Live (3s poll)
              {lastUpdated
                ? ` · ${lastUpdated.toLocaleTimeString()} (#${pollCount})`
                : ""}
            </span>
          </div>
          <button
            type="button"
            onClick={() => void fetchDashboard({ manual: true, abortExisting: true })}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Summary Metrics */}
      {data ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-5">
          <SummaryCard
            label="Quota Period"
            value={data.quotaPeriod}
            sub="UTC monthly cycle"
          />
          <SummaryCard
            label="Active Providers"
            value={`${data.summary.activeProviders} / ${data.summary.totalProviders}`}
            sub="Receiving allocations"
          />
          <SummaryCard
            label="Total Leads"
            value={String(data.summary.totalLeads)}
            sub="Stored in Postgres"
          />
          <SummaryCard
            label="Pending Allocation"
            value={String(data.summary.pendingLeads)}
            sub={data.summary.pendingLeads > 0 ? "Check Test Tools" : "All allocated"}
            highlight={data.summary.pendingLeads > 0 ? "amber" : undefined}
          />
          <SummaryCard
            label="Failed Notifications"
            value={String(data.summary.failedNotifications)}
            sub={
              data.summary.failedNotifications > 0
                ? "Retryable in Test Tools"
                : "Healthy"
            }
            highlight={data.summary.failedNotifications > 0 ? "red" : undefined}
            className="col-span-2 sm:col-span-1"
          />
        </div>
      ) : loading ? (
        <SummarySkeleton />
      ) : null}

      {/* Search, Filter & Pagination Controls */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-1 flex-col gap-3 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search name, mobile, city, or description..."
              aria-label="Search leads"
              className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm text-slate-900 outline-none transition focus:border-teal-600 focus:ring-2 focus:ring-teal-100"
            />
          </div>

          <select
            value={serviceId}
            onChange={(e) => {
              setServiceId(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by service"
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none transition focus:border-teal-600 focus:ring-2 focus:ring-teal-100"
          >
            <option value="">All Services</option>
            {data?.services.map((svc) => (
              <option key={svc.id} value={svc.id}>
                {svc.name}
              </option>
            ))}
          </select>

          <select
            value={pageSize}
            onChange={(e) => {
              setPageSize(Number(e.target.value));
              setPage(1);
            }}
            aria-label="Leads per provider page"
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none transition focus:border-teal-600 focus:ring-2 focus:ring-teal-100"
          >
            <option value={5}>5 / provider</option>
            <option value={10}>10 / provider</option>
            <option value={20}>20 / provider</option>
          </select>
        </div>

        <div className="flex items-center justify-between gap-2 sm:justify-end">
          <span className="text-xs text-slate-500">
            Page {page} of {maxTotalPages}
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page <= 1}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              aria-label="Previous page"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setPage((p) => Math.min(maxTotalPages, p + 1))}
              disabled={page >= maxTotalPages}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              aria-label="Next page"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-900">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading && !data ? (
        <DashboardSkeleton />
      ) : (
        <div className="grid gap-6 xl:grid-cols-2">
          {data?.providers.map((provider) => {
            const pct =
              provider.quota > 0
                ? Math.min(100, Math.round((provider.used / provider.quota) * 100))
                : 100;
            const isFull = provider.remaining === 0;

            return (
              <section
                key={provider.id}
                data-provider-code={provider.code}
                className="flex flex-col rounded-xl border border-slate-200 bg-white shadow-xs"
              >
                {/* Provider Header */}
                <div className="border-b border-slate-100 p-4 sm:p-5">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <Users className="h-4 w-4 shrink-0 text-teal-700" />
                        <h2 className="text-base font-semibold text-slate-900 sm:text-lg">
                          {provider.name}
                        </h2>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                            provider.isActive
                              ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                              : "bg-slate-100 text-slate-600 ring-1 ring-slate-300"
                          }`}
                        >
                          {provider.isActive ? "Active" : "Inactive"}
                        </span>
                        {isFull && (
                          <span className="rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-700 ring-1 ring-red-200">
                            Quota Full
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        {provider.servicesOffered.map((svc) => (
                          <span
                            key={svc.id}
                            className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700"
                          >
                            {svc.name}
                            {svc.isMandatory && (
                              <span className="text-[10px] font-semibold text-teal-700">
                                (Mandatory)
                              </span>
                            )}
                          </span>
                        ))}
                      </div>
                    </div>

                    <div className="grid w-full grid-cols-3 gap-2 text-center sm:w-auto">
                      <QuotaPill label="Quota" value={provider.quota} />
                      <QuotaPill label="Received" value={provider.used} />
                      <QuotaPill
                        label="Remaining"
                        value={provider.remaining}
                        tone={isFull ? "danger" : "good"}
                      />
                    </div>
                  </div>

                  {/* Quota Bar */}
                  <div className="mt-4 space-y-1">
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          isFull
                            ? "bg-red-500"
                            : pct >= 70
                              ? "bg-amber-500"
                              : "bg-teal-600"
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] text-slate-500">
                      <span>
                        Monthly used: {provider.used}/{provider.quota} ({provider.quotaPeriod})
                      </span>
                      <span>
                        Showing {provider.leads.length} of {provider.pagination.totalItems}{" "}
                        matched ({provider.totalLeadsReceived} total)
                      </span>
                    </div>
                  </div>
                </div>

                {/* Leads: stacked cards on mobile, table on md+ */}
                <div className="flex-1">
                  {provider.leads.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-400">
                      No matching leads received yet.
                    </div>
                  ) : (
                    <>
                      {/* Mobile Card List */}
                      <div className="divide-y divide-slate-100 md:hidden">
                        {provider.leads.map((lead) => (
                          <div key={lead.assignmentId} className="space-y-2 p-4 text-xs">
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <div className="font-semibold text-slate-900">
                                  {lead.customerName}
                                </div>
                                <div className="font-mono text-[11px] text-slate-500">
                                  {lead.mobile} · {lead.city}
                                </div>
                              </div>
                              <div className="shrink-0 text-right">
                                <span className="inline-block rounded bg-teal-50 px-1.5 py-0.5 text-[11px] font-medium text-teal-800">
                                  {lead.serviceName}
                                </span>
                                <div className="mt-0.5 text-[10px] uppercase text-slate-400">
                                  {lead.role}
                                </div>
                              </div>
                            </div>
                            <p className="text-slate-600">{lead.description}</p>
                            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                              <span>{formatDate(lead.receivedAt)}</span>
                              {lead.notificationStatus === "FAILED" && (
                                <span
                                  className="rounded bg-red-50 px-1.5 py-0.5 text-[10px] font-semibold text-red-700"
                                  title={lead.notificationError ?? "Email failed"}
                                >
                                  Email Failed
                                </span>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>

                      {/* Tablet / Desktop Table */}
                      <div className="hidden overflow-x-auto md:block">
                        <table className="w-full min-w-[540px] divide-y divide-slate-100 text-left text-xs">
                          <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                            <tr>
                              <th className="px-4 py-2.5">Customer</th>
                              <th className="px-3 py-2.5">City</th>
                              <th className="px-3 py-2.5">Service</th>
                              <th className="px-3 py-2.5">Description</th>
                              <th className="px-3 py-2.5">Received</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {provider.leads.map((lead) => (
                              <tr key={lead.assignmentId} className="hover:bg-slate-50/70">
                                <td className="px-4 py-2.5 align-top">
                                  <div className="font-semibold text-slate-900">
                                    {lead.customerName}
                                  </div>
                                  <div className="font-mono text-[11px] text-slate-500">
                                    {lead.mobile}
                                  </div>
                                </td>
                                <td className="px-3 py-2.5 align-top text-slate-700">
                                  {lead.city}
                                </td>
                                <td className="px-3 py-2.5 align-top">
                                  <span className="inline-block rounded bg-teal-50 px-1.5 py-0.5 text-[11px] font-medium text-teal-800">
                                    {lead.serviceName}
                                  </span>
                                  <div className="mt-0.5 text-[10px] uppercase text-slate-400">
                                    {lead.role}
                                  </div>
                                </td>
                                <td className="max-w-[200px] px-3 py-2.5 align-top text-slate-600">
                                  <p className="line-clamp-2" title={lead.description}>
                                    {lead.description}
                                  </p>
                                  {lead.notificationStatus === "FAILED" && (
                                    <span
                                      className="mt-1 inline-block rounded bg-red-50 px-1.5 py-0.5 text-[10px] font-semibold text-red-700"
                                      title={lead.notificationError ?? "Email failed"}
                                    >
                                      Email Failed
                                    </span>
                                  )}
                                </td>
                                <td className="whitespace-nowrap px-3 py-2.5 align-top text-[11px] text-slate-500">
                                  {formatDate(lead.receivedAt)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </>
                  )}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {data &&
        (data.summary.pendingLeads > 0 || data.summary.failedNotifications > 0) && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
            There are <strong>{data.summary.pendingLeads}</strong> pending lead(s) and{" "}
            <strong>{data.summary.failedNotifications}</strong> failed notification(s).
            Manage retries in{" "}
            <Link href="/test-tools" className="font-semibold underline">
              Test Tools
            </Link>
            .
          </div>
        )}
    </div>
  );
}

function SummaryCard({
  label,
  value,
  sub,
  highlight,
  className = "",
}: {
  label: string;
  value: string;
  sub: string;
  highlight?: "amber" | "red";
  className?: string;
}) {
  const tone =
    highlight === "red"
      ? "border-red-200 bg-red-50 text-red-950"
      : highlight === "amber"
        ? "border-amber-200 bg-amber-50 text-amber-950"
        : "border-slate-200 bg-white text-slate-900";

  return (
    <div className={`rounded-xl border p-3.5 shadow-xs sm:p-4 ${tone} ${className}`}>
      <p className="text-[11px] font-medium opacity-70 sm:text-xs">{label}</p>
      <p className="mt-1 text-xl font-bold tracking-tight sm:text-2xl">{value}</p>
      <p className="mt-0.5 text-[11px] opacity-65">{sub}</p>
    </div>
  );
}

function QuotaPill({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone?: "good" | "danger";
}) {
  const color =
    tone === "danger"
      ? "text-red-700 bg-red-50 ring-red-200"
      : tone === "good"
        ? "text-emerald-700 bg-emerald-50 ring-emerald-200"
        : "text-slate-800 bg-slate-50 ring-slate-200";
  return (
    <div className={`rounded-lg px-2.5 py-1 ring-1 ${color}`}>
      <div className="text-[10px] font-medium uppercase opacity-75">{label}</div>
      <div className="text-sm font-bold leading-tight">{value}</div>
    </div>
  );
}

function SummarySkeleton() {
  return (
    <div
      aria-busy="true"
      aria-label="Loading summary metrics"
      className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-5"
    >
      {Array.from({ length: 5 }).map((_, i) => (
        <div
          key={i}
          className={`animate-pulse rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs sm:p-4 ${
            i === 4 ? "col-span-2 sm:col-span-1" : ""
          }`}
        >
          <div className="h-3 w-20 rounded bg-slate-200" />
          <div className="mt-3 h-7 w-16 rounded bg-slate-200" />
          <div className="mt-2 h-2.5 w-24 rounded bg-slate-100" />
        </div>
      ))}
    </div>
  );
}

function DashboardSkeleton() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Loading provider dashboard"
      className="space-y-4"
    >
      <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
        <RefreshCw className="h-3.5 w-3.5 animate-spin text-teal-600" />
        <span>Loading provider dashboards...</span>
      </div>
      <div className="grid gap-6 xl:grid-cols-2">
        {Array.from({ length: 4 }).map((_, i) => (
          <div
            key={i}
            className="animate-pulse overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs"
          >
            <div className="border-b border-slate-100 p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-2.5">
                  <div className="flex items-center gap-2">
                    <div className="h-4 w-4 rounded bg-slate-200" />
                    <div className="h-5 w-28 rounded bg-slate-200" />
                    <div className="h-5 w-14 rounded-full bg-emerald-100/70" />
                  </div>
                  <div className="flex gap-1.5">
                    <div className="h-5 w-24 rounded-md bg-slate-100" />
                    <div className="h-5 w-20 rounded-md bg-slate-100" />
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {Array.from({ length: 3 }).map((__, j) => (
                    <div key={j} className="h-11 w-16 rounded-lg bg-slate-100" />
                  ))}
                </div>
              </div>
              <div className="mt-4 space-y-2">
                <div className="h-2 w-full rounded-full bg-slate-100" />
                <div className="flex justify-between">
                  <div className="h-2.5 w-32 rounded bg-slate-100" />
                  <div className="h-2.5 w-36 rounded bg-slate-100" />
                </div>
              </div>
            </div>
            <div className="space-y-3 p-5">
              {Array.from({ length: 2 }).map((__, row) => (
                <div key={row} className="grid grid-cols-5 gap-3">
                  <div className="space-y-1.5">
                    <div className="h-3 w-20 rounded bg-slate-200" />
                    <div className="h-2.5 w-16 rounded bg-slate-100" />
                  </div>
                  <div className="h-3 w-14 rounded bg-slate-100" />
                  <div className="h-4 w-16 rounded bg-teal-50" />
                  <div className="h-3 w-full rounded bg-slate-100" />
                  <div className="h-3 w-20 rounded bg-slate-100" />
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
