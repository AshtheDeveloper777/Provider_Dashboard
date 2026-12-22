"use client";

import { FormEvent, useState } from "react";
import Link from "next/link";
import { AlertCircle, CheckCircle2, Clock, Loader2 } from "lucide-react";

type ServiceOption = {
  id: string;
  code: string;
  name: string;
  description: string | null;
};

type SubmitSuccess = {
  lead: {
    id: string;
    customerName: string;
    mobile: string;
    city: string;
    serviceName: string;
    status: "ASSIGNED" | "PENDING";
    pendingReason: string | null;
  };
  assignedProviders: Array<{
    providerName: string;
    role: "MANDATORY" | "POOL";
  }>;
  notifications: Array<{
    providerName: string;
    status: "SENT" | "FAILED";
    error: string | null;
  }>;
};

export function RequestServiceForm({
  services,
}: {
  services: ServiceOption[];
}) {
  const [customerName, setCustomerName] = useState("");
  const [mobile, setMobile] = useState("");
  const [city, setCity] = useState("");
  const [serviceId, setServiceId] = useState("");
  const [description, setDescription] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [result, setResult] = useState<SubmitSuccess | null>(null);
  const [isDuplicate, setIsDuplicate] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setErrorMessage(null);
    setFieldErrors({});
    setResult(null);
    setIsDuplicate(false);

    try {
      const res = await fetch("/api/leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerName,
          mobile,
          city,
          serviceId,
          description,
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        if (res.status === 409) {
          setIsDuplicate(true);
        }
        setErrorMessage(data.error ?? "Unable to submit enquiry.");
        if (data.fieldErrors) {
          setFieldErrors(data.fieldErrors);
        }
        return;
      }

      setResult(data as SubmitSuccess);
      setCustomerName("");
      setMobile("");
      setCity("");
      setServiceId("");
      setDescription("");
    } catch {
      setErrorMessage("Network error. Please check your connection and try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <form
        onSubmit={handleSubmit}
        noValidate
        className="space-y-5 rounded-xl border border-slate-200 bg-white p-5 shadow-xs sm:p-8"
      >
        {errorMessage && (
          <div
            role="alert"
            className={`flex items-start gap-3 rounded-lg border p-4 text-sm ${
              isDuplicate
                ? "border-amber-300 bg-amber-50 text-amber-900"
                : "border-red-200 bg-red-50 text-red-900"
            }`}
          >
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
            <div>
              <p className="font-semibold">
                {isDuplicate ? "Duplicate Enquiry Blocked" : "Submission Error"}
              </p>
              <p className="mt-0.5">{errorMessage}</p>
            </div>
          </div>
        )}

        <div className="grid gap-5 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label
              htmlFor="customerName"
              className="block text-sm font-medium text-slate-800"
            >
              Customer Name <span className="text-red-600">*</span>
            </label>
            <input
              id="customerName"
              name="customerName"
              type="text"
              required
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder="e.g. Aarav Sharma"
              className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 outline-none transition focus:border-teal-600 focus:ring-2 focus:ring-teal-100"
            />
            {fieldErrors.customerName && (
              <p className="text-xs text-red-600">{fieldErrors.customerName[0]}</p>
            )}
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="mobile"
              className="block text-sm font-medium text-slate-800"
            >
              Mobile Number <span className="text-red-600">*</span>
            </label>
            <input
              id="mobile"
              name="mobile"
              type="tel"
              required
              value={mobile}
              onChange={(e) => setMobile(e.target.value)}
              placeholder="e.g. 9876543210 or +91 98765 43210"
              className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 outline-none transition focus:border-teal-600 focus:ring-2 focus:ring-teal-100"
            />
            <p className="text-xs text-slate-500">
              Normalized to 10 digits. Same mobile cannot submit the same service twice.
            </p>
            {fieldErrors.mobile && (
              <p className="text-xs text-red-600">{fieldErrors.mobile[0]}</p>
            )}
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="city"
              className="block text-sm font-medium text-slate-800"
            >
              City <span className="text-red-600">*</span>
            </label>
            <input
              id="city"
              name="city"
              type="text"
              required
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder="e.g. Bengaluru"
              className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 outline-none transition focus:border-teal-600 focus:ring-2 focus:ring-teal-100"
            />
            {fieldErrors.city && (
              <p className="text-xs text-red-600">{fieldErrors.city[0]}</p>
            )}
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="serviceId"
              className="block text-sm font-medium text-slate-800"
            >
              Service Type <span className="text-red-600">*</span>
            </label>
            <select
              id="serviceId"
              name="serviceId"
              required
              value={serviceId}
              onChange={(e) => setServiceId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none transition focus:border-teal-600 focus:ring-2 focus:ring-teal-100"
            >
              <option value="">Select a service...</option>
              {services.map((svc) => (
                <option key={svc.id} value={svc.id}>
                  {svc.name}
                </option>
              ))}
            </select>
            {fieldErrors.serviceId && (
              <p className="text-xs text-red-600">{fieldErrors.serviceId[0]}</p>
            )}
          </div>
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="description"
            className="block text-sm font-medium text-slate-800"
          >
            Description of the Requirement <span className="text-red-600">*</span>
          </label>
          <textarea
            id="description"
            name="description"
            rows={4}
            required
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Describe what you need help with, preferred timeline, and any details..."
            className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 outline-none transition focus:border-teal-600 focus:ring-2 focus:ring-teal-100"
          />
          {fieldErrors.description && (
            <p className="text-xs text-red-600">{fieldErrors.description[0]}</p>
          )}
        </div>

        <div className="flex flex-col-reverse items-stretch justify-between gap-3 pt-2 sm:flex-row sm:items-center">
          <p className="text-xs text-slate-500">
            Enquiries are automatically routed to 3 eligible providers under database locks.
          </p>
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
          >
            {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
            {submitting ? "Submitting..." : "Submit Enquiry"}
          </button>
        </div>
      </form>

      {result && (
        <div
          role="status"
          className={`rounded-xl border p-6 shadow-xs ${
            result.lead.status === "ASSIGNED"
              ? "border-emerald-200 bg-emerald-50 text-emerald-950"
              : "border-amber-300 bg-amber-50 text-amber-950"
          }`}
        >
          <div className="flex items-start gap-3">
            {result.lead.status === "ASSIGNED" ? (
              <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-emerald-600" />
            ) : (
              <Clock className="mt-0.5 h-6 w-6 shrink-0 text-amber-600" />
            )}
            <div className="w-full space-y-3">
              <div>
                <h3 className="text-base font-semibold">
                  {result.lead.status === "ASSIGNED"
                    ? "Enquiry Submitted & Automatically Distributed"
                    : "Enquiry Saved as Pending Allocation"}
                </h3>
                <p className="mt-1 text-sm opacity-90">
                  Lead ID: <code className="font-mono text-xs">{result.lead.id}</code> ·{" "}
                  {result.lead.customerName} ({result.lead.mobile}) ·{" "}
                  {result.lead.serviceName}
                </p>
              </div>

              {result.lead.status === "ASSIGNED" ? (
                <div className="space-y-2">
                  <p className="text-xs font-semibold uppercase tracking-wide opacity-75">
                    Assigned Providers ({result.assignedProviders.length})
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {result.assignedProviders.map((p) => (
                      <span
                        key={p.providerName}
                        className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1 text-xs font-medium text-emerald-900 ring-1 ring-emerald-200"
                      >
                        {p.providerName}
                        <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-emerald-800">
                          {p.role}
                        </span>
                      </span>
                    ))}
                  </div>

                  {result.notifications.some((n) => n.status === "FAILED") && (
                    <p className="rounded-lg bg-amber-100 px-3 py-2 text-xs text-amber-900">
                      Lead &amp; assignments were saved safely, but one or more email
                      notifications failed and are queued for retry in Test Tools.
                    </p>
                  )}
                </div>
              ) : (
                <p className="rounded-lg bg-white/70 px-3 py-2 text-sm ring-1 ring-amber-200">
                  <strong>Reason:</strong> {result.lead.pendingReason}
                  <br />
                  <span className="text-xs opacity-80">
                    No provider quota was consumed and rotation was not advanced. It can
                    be retried later from Test Tools.
                  </span>
                </p>
              )}

              <div>
                <Link
                  href="/dashboard"
                  className="text-sm font-semibold underline underline-offset-2 hover:opacity-80"
                >
                  View live updates on Provider Dashboard →
                </Link>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
