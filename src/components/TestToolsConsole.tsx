"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  LogOut,
  MailWarning,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Trash2,
  Zap,
} from "lucide-react";

type ProviderRow = {
  id: string;
  code: string;
  name: string;
  isActive: boolean;
  quota: number;
  used: number;
  remaining: number;
  quotaPeriod: string;
  subscriptionActive: boolean;
  services: Array<{ name: string; isMandatory: boolean }>;
};

type TestToolsState = {
  quotaPeriod: string;
  forceEmailFailure: boolean;
  providers: ProviderRow[];
  rotationStates: Array<{
    serviceCode: string;
    serviceName: string;
    lastProviderName: string | null;
    updatedAt: string;
  }>;
  pendingLeads: Array<{
    id: string;
    customerName: string;
    mobile: string;
    city: string;
    serviceName: string;
    pendingReason: string | null;
    createdAt: string;
  }>;
  notifications: {
    sentCount: number;
    pendingOrFailed: Array<{
      id: string;
      leadId: string;
      customerName: string;
      mobile: string;
      serviceName: string;
      providerName: string;
      providerEmail: string;
      status: string;
      attempts: number;
      lastError: string | null;
    }>;
  };
  payments: Array<{
    id: string;
    providerId: string;
    providerName: string;
    amount: number;
    currency: string;
    status: string;
    failureReason: string | null;
    paidAt: string | null;
    createdAt: string;
  }>;
  paymentEvents: Array<{
    id: string;
    eventId: string;
    paymentId: string | null;
    eventType: string;
    outcome: string;
    receivedAt: string;
  }>;
};

type OperationLog = {
  id: string;
  title: string;
  ok: boolean;
  statusCode?: number;
  timestamp: string;
  details: string;
};

export function TestToolsConsole() {
  const router = useRouter();
  const [state, setState] = useState<TestToolsState | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [selectedService, setSelectedService] = useState<
    "SERVICE_1" | "SERVICE_2" | "SERVICE_3" | "MIXED"
  >("SERVICE_1");
  const [selectedProviderId, setSelectedProviderId] = useState<string>("");
  const [logs, setLogs] = useState<OperationLog[]>([]);

  const pushLog = useCallback(
    (title: string, ok: boolean, details: unknown, statusCode?: number) => {
      const formatted =
        typeof details === "string" ? details : JSON.stringify(details, null, 2);
      setLogs((prev) =>
        [
          {
            id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
            title,
            ok,
            statusCode,
            timestamp: new Date().toLocaleTimeString(),
            details: formatted,
          },
          ...prev,
        ].slice(0, 15)
      );
    },
    []
  );

  const loadState = useCallback(async () => {
    try {
      const res = await fetch("/api/test-tools/state", { cache: "no-store" });
      if (res.status === 401) {
        router.refresh();
        return;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as TestToolsState;
      setState(json);
      if (!selectedProviderId && json.providers.length > 0) {
        setSelectedProviderId(json.providers[0].id);
      }
    } catch (err) {
      pushLog(
        "Load Test State",
        false,
        err instanceof Error ? err.message : "Failed to load state"
      );
    } finally {
      setLoading(false);
    }
  }, [router, selectedProviderId, pushLog]);

  useEffect(() => {
    void loadState();
  }, [loadState]);

  async function runAction(
    actionKey: string,
    title: string,
    url: string,
    options: RequestInit,
    evaluateOk?: (status: number, body: Record<string, unknown>) => boolean
  ) {
    setBusyAction(actionKey);
    try {
      const res = await fetch(url, {
        ...options,
        headers: {
          "Content-Type": "application/json",
          ...(options.headers ?? {}),
        },
      });
      if (res.status === 401) {
        router.refresh();
        return;
      }
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      const ok = evaluateOk ? evaluateOk(res.status, data) : res.ok;
      pushLog(title, ok, data, res.status);
      await loadState();
    } catch (err) {
      pushLog(
        title,
        false,
        err instanceof Error ? err.message : "Network request failed."
      );
    } finally {
      setBusyAction(null);
    }
  }

  async function handleLogout() {
    await fetch("/api/test-tools/auth", { method: "DELETE" });
    router.refresh();
  }

  if (loading && !state) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-12 text-center text-sm text-slate-500">
        Loading test tools state...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            Test Tools Console
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Webhook signatures are computed strictly on the server — secrets never reach
            the browser.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadState()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh State
          </button>
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => {
              if (
                window.confirm(
                  "Reset ALL demo leads, assignments, notifications, payments, events, rotation state, and provider quotas back to 10/10?"
                )
              ) {
                void runAction(
                  "reset",
                  "Reset Demo Data",
                  "/api/test-tools/reset",
                  { method: "POST" }
                );
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-800 hover:bg-red-100 disabled:opacity-60"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Reset Demo Data
          </button>
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </button>
        </div>
      </div>

      {/* Action Panels */}
      <div className="grid gap-5 lg:grid-cols-3">
        {/* 1. Lead Generation & Concurrency */}
        <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center gap-2">
            <Zap className="h-4 w-4 text-teal-700" />
            <h2 className="text-sm font-semibold text-slate-900">
              Lead &amp; Concurrency Tests
            </h2>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="genService"
              className="block text-xs font-medium text-slate-600"
            >
              Target Service
            </label>
            <select
              id="genService"
              value={selectedService}
              onChange={(e) =>
                setSelectedService(
                  e.target.value as "SERVICE_1" | "SERVICE_2" | "SERVICE_3" | "MIXED"
                )
              }
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="SERVICE_1">Service 1</option>
              <option value="SERVICE_2">Service 2</option>
              <option value="SERVICE_3">Service 3</option>
              <option value="MIXED">Mixed (S1 / S2 / S3)</option>
            </select>
          </div>

          <div className="flex flex-col gap-2">
            <ActionButton
              loading={busyAction === "gen-1"}
              disabled={busyAction !== null}
              onClick={() =>
                void runAction(
                  "gen-1",
                  `Generate 1 Test Lead (${selectedService})`,
                  "/api/test-tools/generate-leads",
                  {
                    method: "POST",
                    body: JSON.stringify({ count: 1, serviceCode: selectedService }),
                  }
                )
              }
            >
              Generate Test Lead (1)
            </ActionButton>
            <ActionButton
              loading={busyAction === "gen-10"}
              disabled={busyAction !== null}
              variant="teal"
              onClick={() =>
                void runAction(
                  "gen-10",
                  `Generate 10 Concurrent Leads (${selectedService})`,
                  "/api/test-tools/generate-leads",
                  {
                    method: "POST",
                    body: JSON.stringify({ count: 10, serviceCode: selectedService }),
                  }
                )
              }
            >
              Generate 10 Leads Simultaneously
            </ActionButton>
            <ActionButton
              loading={busyAction === "gen-20"}
              disabled={busyAction !== null}
              variant="dark"
              onClick={() =>
                void runAction(
                  "gen-20",
                  `Generate 20 Concurrent Leads (${selectedService})`,
                  "/api/test-tools/generate-leads",
                  {
                    method: "POST",
                    body: JSON.stringify({ count: 20, serviceCode: selectedService }),
                  }
                )
              }
            >
              Generate 20 Leads Simultaneously
            </ActionButton>
          </div>
        </section>

        {/* 2. Payment Webhook Simulation */}
        <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-teal-700" />
            <h2 className="text-sm font-semibold text-slate-900">
              Payment &amp; Webhook Simulation
            </h2>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="webhookProvider"
              className="block text-xs font-medium text-slate-600"
            >
              Provider for Subscription
            </label>
            <select
              id="webhookProvider"
              value={selectedProviderId}
              onChange={(e) => setSelectedProviderId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              {state?.providers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} (used {p.used}/{p.quota})
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-2">
            <ActionButton
              loading={busyAction === "wh-success"}
              disabled={busyAction !== null || !selectedProviderId}
              variant="emerald"
              onClick={() =>
                void runAction(
                  "wh-success",
                  "Simulate Successful Payment Webhook",
                  "/api/test-tools/webhook-simulate",
                  {
                    method: "POST",
                    body: JSON.stringify({
                      mode: "success",
                      providerId: selectedProviderId,
                    }),
                  },
                  (s, b) => s === 200 && b.webhookHttpStatus === 200
                )
              }
            >
              Simulate Successful Payment
            </ActionButton>
            <ActionButton
              loading={busyAction === "wh-failed"}
              disabled={busyAction !== null || !selectedProviderId}
              variant="amber"
              onClick={() =>
                void runAction(
                  "wh-failed",
                  "Simulate Failed Payment Webhook",
                  "/api/test-tools/webhook-simulate",
                  {
                    method: "POST",
                    body: JSON.stringify({
                      mode: "failed",
                      providerId: selectedProviderId,
                    }),
                  },
                  (s, b) => s === 200 && b.webhookHttpStatus === 200
                )
              }
            >
              Simulate Failed Payment
            </ActionButton>
            <ActionButton
              loading={busyAction === "wh-dup"}
              disabled={busyAction !== null}
              onClick={() =>
                void runAction(
                  "wh-dup",
                  "Trigger Duplicate Webhook Event",
                  "/api/test-tools/webhook-simulate",
                  {
                    method: "POST",
                    body: JSON.stringify({ mode: "duplicate" }),
                  },
                  (s, b) => s === 200 && b.webhookHttpStatus === 409
                )
              }
            >
              Trigger Duplicate Webhook (Expect 409)
            </ActionButton>
            <ActionButton
              loading={busyAction === "wh-invalid"}
              disabled={busyAction !== null}
              variant="danger"
              onClick={() =>
                void runAction(
                  "wh-invalid",
                  "Test Invalid Webhook Signature",
                  "/api/test-tools/webhook-simulate",
                  {
                    method: "POST",
                    body: JSON.stringify({ mode: "invalid_signature" }),
                  },
                  (s, b) => s === 200 && b.webhookHttpStatus === 401
                )
              }
            >
              Test Invalid Signature (Expect 401)
            </ActionButton>
          </div>
        </section>

        {/* 3. Notification Failure & Recovery Controls */}
        <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center gap-2">
            <MailWarning className="h-4 w-4 text-teal-700" />
            <h2 className="text-sm font-semibold text-slate-900">
              Notifications &amp; Recovery
            </h2>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-xs font-semibold text-slate-900">
                  Force Email Failure
                </p>
                <p className="text-[11px] text-slate-500">
                  Persisted in Postgres (<code className="font-mono">SystemSetting</code>).
                </p>
              </div>
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() =>
                  void runAction(
                    "toggle-email-fail",
                    `Set Force Email Failure = ${!state?.forceEmailFailure}`,
                    "/api/test-tools/settings",
                    {
                      method: "PATCH",
                      body: JSON.stringify({
                        forceEmailFailure: !state?.forceEmailFailure,
                      }),
                    }
                  )
                }
                className={`rounded-full px-3 py-1 text-xs font-bold transition ${
                  state?.forceEmailFailure
                    ? "bg-red-600 text-white hover:bg-red-700"
                    : "bg-slate-300 text-slate-800 hover:bg-slate-400"
                }`}
              >
                {state?.forceEmailFailure ? "ON" : "OFF"}
              </button>
            </div>
          </div>

          <div className="flex flex-col gap-2 text-xs text-slate-600">
            <div className="flex justify-between rounded bg-slate-50 px-3 py-2">
              <span>Sent notifications</span>
              <strong className="text-emerald-700">
                {state?.notifications.sentCount ?? 0}
              </strong>
            </div>
            <div className="flex justify-between rounded bg-slate-50 px-3 py-2">
              <span>Failed / pending notifications</span>
              <strong className="text-red-700">
                {state?.notifications.pendingOrFailed.length ?? 0}
              </strong>
            </div>
            <div className="flex justify-between rounded bg-slate-50 px-3 py-2">
              <span>Pending lead allocations</span>
              <strong className="text-amber-700">
                {state?.pendingLeads.length ?? 0}
              </strong>
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <ActionButton
              loading={busyAction === "retry-notifs"}
              disabled={busyAction !== null}
              onClick={() =>
                void runAction(
                  "retry-notifs",
                  "Retry All Failed Notifications",
                  "/api/test-tools/retry-notifications",
                  { method: "POST", body: JSON.stringify({}) }
                )
              }
            >
              Retry Failed Notifications
            </ActionButton>
            <ActionButton
              loading={busyAction === "retry-pending-all"}
              disabled={busyAction !== null}
              onClick={() =>
                void runAction(
                  "retry-pending-all",
                  "Retry All Pending Lead Allocations",
                  "/api/test-tools/retry-pending",
                  { method: "POST", body: JSON.stringify({}) }
                )
              }
            >
              Retry All Pending Allocations
            </ActionButton>
          </div>
        </section>
      </div>

      {/* Latest Operation Results Log */}
      {logs.length > 0 && (
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <h2 className="text-sm font-semibold text-slate-900">
            Operation Results Log
          </h2>
          <div className="mt-3 space-y-2.5">
            {logs.map((entry) => (
              <div
                key={entry.id}
                className={`rounded-lg border p-3 text-xs ${
                  entry.ok
                    ? "border-emerald-200 bg-emerald-50/70 text-emerald-950"
                    : "border-red-200 bg-red-50/70 text-red-950"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 font-semibold">
                  <span className="flex items-center gap-1.5">
                    {entry.ok ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    ) : (
                      <AlertCircle className="h-4 w-4 text-red-600" />
                    )}
                    {entry.title}
                  </span>
                  <span className="font-mono text-[11px] opacity-75">
                    {entry.statusCode ? `HTTP ${entry.statusCode} · ` : ""}
                    {entry.timestamp}
                  </span>
                </div>
                <pre className="mt-2 max-h-48 overflow-auto rounded bg-white/80 p-2 font-mono text-[11px] text-slate-800">
                  {entry.details}
                </pre>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Provider Quotas & Active Toggle */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="flex flex-col items-start justify-between gap-2 border-b border-slate-100 p-4 sm:flex-row sm:items-center sm:p-5">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Provider Quotas &amp; Availability
            </h2>
            <p className="text-xs text-slate-500">
              Period: {state?.quotaPeriod} · Toggle any provider inactive to test pending
              allocation and round-robin skipping.
            </p>
          </div>
          <div className="flex flex-wrap gap-2 text-[11px]">
            {state?.rotationStates.map((r) => (
              <span
                key={r.serviceCode}
                className="rounded-full bg-slate-100 px-2.5 py-1 font-medium text-slate-700"
              >
                {r.serviceName} cursor:{" "}
                <strong>{r.lastProviderName ?? "Start"}</strong>
              </span>
            ))}
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] divide-y divide-slate-100 text-left text-xs">
            <thead className="bg-slate-50 text-[11px] font-semibold uppercase text-slate-500">
              <tr>
                <th className="px-4 py-2.5">Provider</th>
                <th className="px-3 py-2.5">Services</th>
                <th className="px-3 py-2.5">Quota</th>
                <th className="px-3 py-2.5">Used</th>
                <th className="px-3 py-2.5">Remaining</th>
                <th className="px-3 py-2.5">Subscription</th>
                <th className="px-4 py-2.5 text-right">Status Toggle</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {state?.providers.map((p) => (
                <tr key={p.id}>
                  <td className="px-4 py-2.5 font-semibold text-slate-900">
                    {p.name}
                  </td>
                  <td className="px-3 py-2.5 text-slate-600">
                    {p.services
                      .map((s) => `${s.name}${s.isMandatory ? "*" : ""}`)
                      .join(", ")}
                  </td>
                  <td className="px-3 py-2.5 font-mono">{p.quota}</td>
                  <td className="px-3 py-2.5 font-mono">{p.used}</td>
                  <td className="px-3 py-2.5 font-mono font-bold text-teal-800">
                    {p.remaining}
                  </td>
                  <td className="px-3 py-2.5">
                    <span
                      className={`rounded px-2 py-0.5 text-[11px] font-semibold ${
                        p.subscriptionActive
                          ? "bg-emerald-50 text-emerald-700"
                          : "bg-slate-100 text-slate-600"
                      }`}
                    >
                      {p.subscriptionActive ? "Active" : "Inactive"}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() =>
                        void runAction(
                          `prov-${p.id}`,
                          `${p.isActive ? "Deactivate" : "Activate"} ${p.name}`,
                          `/api/test-tools/providers/${p.id}`,
                          {
                            method: "PATCH",
                            body: JSON.stringify({ isActive: !p.isActive }),
                          }
                        )
                      }
                      className={`rounded-lg px-3 py-1 text-[11px] font-semibold transition ${
                        p.isActive
                          ? "border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100"
                          : "border border-emerald-300 bg-emerald-50 text-emerald-900 hover:bg-emerald-100"
                      }`}
                    >
                      {p.isActive ? "Deactivate" : "Activate"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Pending Leads & Failed Notifications */}
      <div className="grid gap-5 lg:grid-cols-2">
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
          <div className="border-b border-slate-100 p-4">
            <h2 className="text-sm font-semibold text-slate-900">
              Pending Lead Allocations ({state?.pendingLeads.length ?? 0})
            </h2>
          </div>
          {!state?.pendingLeads.length ? (
            <p className="p-6 text-center text-xs text-slate-400">
              No pending leads right now.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 text-xs">
              {state.pendingLeads.map((lead) => (
                <div
                  key={lead.id}
                  className="flex flex-col items-stretch justify-between gap-3 p-4 sm:flex-row sm:items-start"
                >
                  <div className="space-y-0.5">
                    <div className="font-semibold text-slate-900">
                      {lead.customerName} ·{" "}
                      <span className="font-mono text-slate-500">
                        {lead.mobile}
                      </span>{" "}
                      · {lead.serviceName}
                    </div>
                    <p className="text-amber-800">{lead.pendingReason}</p>
                  </div>
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() =>
                      void runAction(
                        `retry-lead-${lead.id}`,
                        `Retry Pending Lead (${lead.customerName})`,
                        "/api/test-tools/retry-pending",
                        {
                          method: "POST",
                          body: JSON.stringify({ leadId: lead.id }),
                        }
                      )
                    }
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 text-[11px] font-semibold hover:bg-slate-50"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Retry
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
          <div className="border-b border-slate-100 p-4">
            <h2 className="text-sm font-semibold text-slate-900">
              Failed / Pending Notifications (
              {state?.notifications.pendingOrFailed.length ?? 0})
            </h2>
          </div>
          {!state?.notifications.pendingOrFailed.length ? (
            <p className="p-6 text-center text-xs text-slate-400">
              No failed or pending notifications.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 text-xs">
              {state.notifications.pendingOrFailed.map((n) => (
                <div
                  key={n.id}
                  className="flex flex-col items-stretch justify-between gap-3 p-4 sm:flex-row sm:items-start"
                >
                  <div className="space-y-0.5">
                    <div className="font-semibold text-slate-900">
                      {n.providerName} ← {n.customerName} ({n.serviceName})
                    </div>
                    <p className="text-red-700">
                      {n.status} · attempts: {n.attempts}
                      {n.lastError ? ` · ${n.lastError}` : ""}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() =>
                      void runAction(
                        `retry-notif-${n.id}`,
                        `Retry Notification (${n.providerName})`,
                        "/api/test-tools/retry-notifications",
                        {
                          method: "POST",
                          body: JSON.stringify({ notificationId: n.id }),
                        }
                      )
                    }
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 text-[11px] font-semibold hover:bg-slate-50"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Retry
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Payment & Webhook Event History */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="border-b border-slate-100 p-4">
          <h2 className="text-sm font-semibold text-slate-900">
            Payment Event History ({state?.paymentEvents.length ?? 0})
          </h2>
        </div>
        {!state?.paymentEvents.length ? (
          <p className="p-6 text-center text-xs text-slate-400">
            No payment webhook events recorded yet.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[600px] divide-y divide-slate-100 text-left text-xs">
              <thead className="bg-slate-50 text-[11px] font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2">Event ID</th>
                  <th className="px-3 py-2">Type</th>
                  <th className="px-3 py-2">Payment ID</th>
                  <th className="px-3 py-2">Outcome</th>
                  <th className="px-4 py-2">Received At</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {state.paymentEvents.map((evt) => (
                  <tr key={evt.id}>
                    <td className="px-4 py-2 font-mono text-[11px]">{evt.eventId}</td>
                    <td className="px-3 py-2">{evt.eventType}</td>
                    <td className="px-3 py-2 font-mono text-[11px] text-slate-500">
                      {evt.paymentId ?? "—"}
                    </td>
                    <td className="px-3 py-2">
                      <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                        {evt.outcome}
                      </span>
                    </td>
                    <td className="px-4 py-2 text-slate-500">
                      {new Date(evt.receivedAt).toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

function ActionButton({
  children,
  onClick,
  disabled,
  loading,
  variant = "default",
}: {
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  loading?: boolean;
  variant?: "default" | "teal" | "dark" | "emerald" | "amber" | "danger";
}) {
  const styles: Record<typeof variant, string> = {
    default: "border border-slate-300 bg-white text-slate-800 hover:bg-slate-50",
    teal: "bg-teal-700 text-white hover:bg-teal-800",
    dark: "bg-slate-900 text-white hover:bg-slate-800",
    emerald: "bg-emerald-700 text-white hover:bg-emerald-800",
    amber: "bg-amber-600 text-white hover:bg-amber-700",
    danger: "bg-red-700 text-white hover:bg-red-800",
  };

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`inline-flex min-h-[38px] w-full items-center justify-center gap-2 rounded-lg px-3.5 py-2.5 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-55 ${styles[variant]}`}
    >
      {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
      {children}
    </button>
  );
}
