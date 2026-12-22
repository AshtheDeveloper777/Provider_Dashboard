import { z } from "zod";
import { isValidNormalizedMobile, normalizeMobile } from "./phone";

export const createLeadSchema = z.object({
  customerName: z
    .string()
    .trim()
    .min(2, "Customer name must be at least 2 characters.")
    .max(120, "Customer name must be under 120 characters."),
  mobile: z
    .string()
    .trim()
    .min(1, "Mobile number is required.")
    .transform((val) => normalizeMobile(val))
    .refine((val) => isValidNormalizedMobile(val), {
      message: "Enter a valid 10-digit mobile number.",
    }),
  city: z
    .string()
    .trim()
    .min(2, "City must be at least 2 characters.")
    .max(80, "City must be under 80 characters."),
  serviceId: z.string().trim().min(1, "Please select a service type."),
  description: z
    .string()
    .trim()
    .min(5, "Please describe your requirement (at least 5 characters).")
    .max(1500, "Description must be under 1500 characters."),
});

export type CreateLeadInput = z.infer<typeof createLeadSchema>;

export const subscribeSchema = z.object({
  providerId: z.string().trim().min(1, "providerId is required."),
  planName: z.string().trim().min(1).max(120).optional(),
  amount: z.number().int().positive().max(100_000_000).optional(),
  currency: z.string().trim().min(3).max(3).toUpperCase().optional(),
});

export const webhookPayloadSchema = z.object({
  eventId: z.string().trim().min(1, "eventId is required.").max(200),
  paymentId: z.string().trim().min(1, "paymentId is required.").max(200),
  status: z.enum(["success", "failed"]),
  eventType: z.string().trim().max(100).optional(),
  failureReason: z.string().trim().max(500).optional(),
});

export type WebhookPayload = z.infer<typeof webhookPayloadSchema>;

export const dashboardQuerySchema = z.object({
  search: z.string().trim().max(120).optional().default(""),
  serviceId: z.string().trim().max(120).optional().default(""),
  page: z.coerce.number().int().min(1).max(1000).optional().default(1),
  pageSize: z.coerce.number().int().min(1).max(50).optional().default(5),
});

export const generateLeadsSchema = z.object({
  count: z.union([z.literal(1), z.literal(10), z.literal(20)]),
  serviceCode: z.enum(["SERVICE_1", "SERVICE_2", "SERVICE_3", "MIXED"]).default("SERVICE_1"),
});

export const toggleProviderSchema = z.object({
  isActive: z.boolean(),
});

export const toggleSettingSchema = z.object({
  forceEmailFailure: z.boolean(),
});

export const simulateWebhookSchema = z.object({
  mode: z.enum(["success", "failed", "duplicate", "invalid_signature"]),
  providerId: z.string().trim().min(1).optional(),
  eventId: z.string().trim().min(1).optional(),
  paymentId: z.string().trim().min(1).optional(),
});

export const retryPendingSchema = z.object({
  leadId: z.string().trim().min(1).optional(),
});

export const retryNotificationSchema = z.object({
  notificationId: z.string().trim().min(1).optional(),
});
