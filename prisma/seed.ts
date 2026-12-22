import { PrismaClient } from "@prisma/client";
import { getCurrentQuotaPeriod } from "../src/lib/period";
import {
  DEFAULT_MONTHLY_QUOTA,
  FORCE_EMAIL_FAILURE_SETTING_KEY,
  SEED_ALLOCATION_RULES,
  SEED_PROVIDERS,
  SEED_SERVICES,
} from "../src/lib/seed-data";

const prisma = new PrismaClient();

export async function seedDatabase(client: PrismaClient = prisma) {
  const currentPeriod = getCurrentQuotaPeriod();

  const serviceByCode = new Map<string, string>();
  for (const svc of SEED_SERVICES) {
    const record = await client.service.upsert({
      where: { code: svc.code },
      update: { name: svc.name, description: svc.description },
      create: {
        code: svc.code,
        name: svc.name,
        description: svc.description,
      },
    });
    serviceByCode.set(svc.code, record.id);

    await client.rotationState.upsert({
      where: { serviceId: record.id },
      update: {},
      create: { serviceId: record.id, lastProviderId: null },
    });
  }

  const providerByCode = new Map<string, string>();
  for (const prov of SEED_PROVIDERS) {
    const record = await client.provider.upsert({
      where: { code: prov.code },
      update: { name: prov.name, email: prov.email },
      create: {
        code: prov.code,
        name: prov.name,
        email: prov.email,
        isActive: true,
        quota: DEFAULT_MONTHLY_QUOTA,
        used: 0,
        quotaPeriod: currentPeriod,
        subscriptionActive: true,
      },
    });
    providerByCode.set(prov.code, record.id);
  }

  for (const rule of SEED_ALLOCATION_RULES) {
    const serviceId = serviceByCode.get(rule.serviceCode);
    const providerId = providerByCode.get(rule.providerCode);
    if (!serviceId || !providerId) {
      throw new Error(`Missing service/provider mapping for rule ${JSON.stringify(rule)}`);
    }
    await client.providerService.upsert({
      where: {
        providerId_serviceId: { providerId, serviceId },
      },
      update: {
        isMandatory: rule.isMandatory,
        poolOrder: rule.poolOrder,
      },
      create: {
        providerId,
        serviceId,
        isMandatory: rule.isMandatory,
        poolOrder: rule.poolOrder,
      },
    });
  }

  await client.systemSetting.upsert({
    where: { key: FORCE_EMAIL_FAILURE_SETTING_KEY },
    update: {},
    create: {
      key: FORCE_EMAIL_FAILURE_SETTING_KEY,
      value: "false",
    },
  });

  console.log(
    `Seeded ${SEED_SERVICES.length} services, ${SEED_PROVIDERS.length} providers, ${SEED_ALLOCATION_RULES.length} allocation rules (period ${currentPeriod}).`
  );
}

seedDatabase()
  .catch((err) => {
    console.error("Seed failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
