export const DEFAULT_MONTHLY_QUOTA = 10;
export const REQUIRED_PROVIDERS_PER_LEAD = 3;
export const FORCE_EMAIL_FAILURE_SETTING_KEY = "force_email_failure";

export const SEED_SERVICES = [
  {
    code: "SERVICE_1",
    name: "Service 1",
    description: "Mandatory: Provider 1. Pool (pick 2): Providers 2, 3, 4.",
  },
  {
    code: "SERVICE_2",
    name: "Service 2",
    description: "Mandatory: Provider 5. Pool (pick 2): Providers 6, 7, 8.",
  },
  {
    code: "SERVICE_3",
    name: "Service 3",
    description: "Mandatory: Providers 1 & 4. Pool (pick 1): Providers 2, 3, 5, 6, 7, 8.",
  },
] as const;

export const SEED_PROVIDERS = [
  { code: "PROVIDER_1", name: "Provider 1", email: "provider1@prowider.example" },
  { code: "PROVIDER_2", name: "Provider 2", email: "provider2@prowider.example" },
  { code: "PROVIDER_3", name: "Provider 3", email: "provider3@prowider.example" },
  { code: "PROVIDER_4", name: "Provider 4", email: "provider4@prowider.example" },
  { code: "PROVIDER_5", name: "Provider 5", email: "provider5@prowider.example" },
  { code: "PROVIDER_6", name: "Provider 6", email: "provider6@prowider.example" },
  { code: "PROVIDER_7", name: "Provider 7", email: "provider7@prowider.example" },
  { code: "PROVIDER_8", name: "Provider 8", email: "provider8@prowider.example" },
] as const;

export type SeedAllocationRule = {
  serviceCode: (typeof SEED_SERVICES)[number]["code"];
  providerCode: (typeof SEED_PROVIDERS)[number]["code"];
  isMandatory: boolean;
  poolOrder: number;
};

export const SEED_ALLOCATION_RULES: readonly SeedAllocationRule[] = [
  // Service 1: P1 mandatory; P2, P3, P4 pool (pick 2)
  { serviceCode: "SERVICE_1", providerCode: "PROVIDER_1", isMandatory: true, poolOrder: 0 },
  { serviceCode: "SERVICE_1", providerCode: "PROVIDER_2", isMandatory: false, poolOrder: 1 },
  { serviceCode: "SERVICE_1", providerCode: "PROVIDER_3", isMandatory: false, poolOrder: 2 },
  { serviceCode: "SERVICE_1", providerCode: "PROVIDER_4", isMandatory: false, poolOrder: 3 },

  // Service 2: P5 mandatory; P6, P7, P8 pool (pick 2)
  { serviceCode: "SERVICE_2", providerCode: "PROVIDER_5", isMandatory: true, poolOrder: 0 },
  { serviceCode: "SERVICE_2", providerCode: "PROVIDER_6", isMandatory: false, poolOrder: 1 },
  { serviceCode: "SERVICE_2", providerCode: "PROVIDER_7", isMandatory: false, poolOrder: 2 },
  { serviceCode: "SERVICE_2", providerCode: "PROVIDER_8", isMandatory: false, poolOrder: 3 },

  // Service 3: P1 & P4 mandatory; P2, P3, P5, P6, P7, P8 pool (pick 1)
  { serviceCode: "SERVICE_3", providerCode: "PROVIDER_1", isMandatory: true, poolOrder: 0 },
  { serviceCode: "SERVICE_3", providerCode: "PROVIDER_4", isMandatory: true, poolOrder: 0 },
  { serviceCode: "SERVICE_3", providerCode: "PROVIDER_2", isMandatory: false, poolOrder: 1 },
  { serviceCode: "SERVICE_3", providerCode: "PROVIDER_3", isMandatory: false, poolOrder: 2 },
  { serviceCode: "SERVICE_3", providerCode: "PROVIDER_5", isMandatory: false, poolOrder: 3 },
  { serviceCode: "SERVICE_3", providerCode: "PROVIDER_6", isMandatory: false, poolOrder: 4 },
  { serviceCode: "SERVICE_3", providerCode: "PROVIDER_7", isMandatory: false, poolOrder: 5 },
  { serviceCode: "SERVICE_3", providerCode: "PROVIDER_8", isMandatory: false, poolOrder: 6 },
];
