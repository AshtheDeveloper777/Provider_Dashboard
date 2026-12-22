import Link from "next/link";
import { ArrowRight, CheckCircle2, LayoutDashboard, Send, ShieldCheck } from "lucide-react";

const CARDS = [
  {
    href: "/request-service",
    title: "Customer Enquiry Form",
    description:
      "Public form to submit enquiries for Service 1, Service 2, or Service 3 with mobile normalization and database-level duplicate prevention.",
    icon: Send,
    cta: "Open form",
  },
  {
    href: "/dashboard",
    title: "Provider Dashboard",
    description:
      "All 8 providers in one live view with monthly quota (10), used/remaining counts, search, service filter, pagination, and 3-second polling.",
    icon: LayoutDashboard,
    cta: "View dashboard",
  },
  {
    href: "/test-tools",
    title: "Protected Test Tools",
    description:
      "Password-gated testing console for 1/10/20 concurrent leads, payment webhooks, duplicate/invalid signature checks, provider toggles, and retries.",
    icon: ShieldCheck,
    cta: "Open test tools",
  },
];

const RULES = [
  "Service 1: Provider 1 (mandatory) + 2 from Providers 2, 3, 4 via persistent round-robin.",
  "Service 2: Provider 5 (mandatory) + 2 from Providers 6, 7, 8 via persistent round-robin.",
  "Service 3: Providers 1 & 4 (mandatory) + 1 from Providers 2, 3, 5, 6, 7, 8 via persistent round-robin.",
  "Exactly 3 providers per lead or saved as PENDING with a recorded reason (zero quota consumed).",
  "Serialized with PostgreSQL transaction-scoped advisory locks and CHECK (used >= 0 AND used <= quota).",
];

export default function HomePage() {
  return (
    <div className="space-y-10 py-6">
      <section className="space-y-4">
        <span className="inline-flex items-center rounded-full bg-teal-50 px-3 py-1 text-xs font-semibold text-teal-800 ring-1 ring-teal-200">
          PostgreSQL + Prisma + Next.js App Router
        </span>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-4xl">
          Prowider — Lead Generation &amp; Automatic Distribution
        </h1>
        <p className="max-w-3xl text-base text-slate-600">
          Reliable customer enquiry capture, rule-based fair round-robin distribution across
          8 service providers, real-time 3-second dashboard polling, HMAC-SHA256 verified
          payment webhooks, and recoverable email notifications.
        </p>
      </section>

      <section className="grid gap-5 md:grid-cols-3">
        {CARDS.map((card) => {
          const Icon = card.icon;
          return (
            <Link
              key={card.href}
              href={card.href}
              className="group flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-6 shadow-xs transition hover:border-teal-600 hover:shadow-sm"
            >
              <div className="space-y-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-teal-50 text-teal-700">
                  <Icon className="h-5 w-5" />
                </div>
                <h2 className="text-lg font-semibold text-slate-900">{card.title}</h2>
                <p className="text-sm leading-relaxed text-slate-600">
                  {card.description}
                </p>
              </div>
              <div className="mt-6 flex items-center gap-1.5 text-sm font-medium text-teal-700 group-hover:gap-2">
                {card.cta}
                <ArrowRight className="h-4 w-4 transition" />
              </div>
            </Link>
          );
        })}
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
        <h2 className="text-base font-semibold text-slate-900">
          Database-Persisted Allocation Rules
        </h2>
        <ul className="mt-4 space-y-2.5">
          {RULES.map((rule) => (
            <li key={rule} className="flex items-start gap-2.5 text-sm text-slate-700">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-teal-600" />
              <span>{rule}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
