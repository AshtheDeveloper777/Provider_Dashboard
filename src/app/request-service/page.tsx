import { prisma } from "@/lib/prisma";
import { RequestServiceForm } from "@/components/RequestServiceForm";

export const dynamic = "force-dynamic";

export default async function RequestServicePage() {
  const services = await prisma.service.findMany({
    orderBy: { code: "asc" },
    select: {
      id: true,
      code: true,
      name: true,
      description: true,
    },
  });

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="space-y-2">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
          Request a Service
        </h1>
        <p className="text-sm text-slate-600">
          Submit your enquiry below. Our system validates duplicates at the database
          level and automatically distributes each lead to 3 eligible providers.
        </p>
      </div>

      <RequestServiceForm services={services} />

      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="text-sm font-semibold text-slate-900">
          Service Allocation Overview
        </h2>
        <ul className="mt-2.5 space-y-1.5 text-xs text-slate-600">
          {services.map((svc) => (
            <li key={svc.id}>
              <strong className="text-slate-800">{svc.name}:</strong>{" "}
              {svc.description}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
