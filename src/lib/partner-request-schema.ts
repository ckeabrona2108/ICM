import { z } from "zod";

export const REQUEST_STATUS_LABELS = {
  new: "Новая",
  reviewing: "На рассмотрении",
  needs_details: "Требуется уточнение",
  negotiating: "Согласование условий",
  accepted: "Принята",
  rejected: "Отклонена",
  project: "Преобразована в проект",
  completed: "Завершена",
  cancelled: "Отменена"
} as const;
export type RequestStatus = keyof typeof REQUEST_STATUS_LABELS;
export const REQUEST_TRANSITIONS: Record<RequestStatus, readonly RequestStatus[]> = {
  new: ["reviewing", "needs_details", "negotiating", "accepted", "rejected", "cancelled"],
  reviewing: ["needs_details", "negotiating", "accepted", "rejected", "cancelled"],
  needs_details: ["reviewing", "negotiating", "accepted", "rejected", "cancelled"],
  negotiating: ["reviewing", "needs_details", "accepted", "rejected", "cancelled"],
  accepted: ["completed", "cancelled"],
  rejected: [],
  project: [],
  completed: [],
  cancelled: []
};

/** Inbox tabs: a few buckets instead of nine raw statuses. */
export const REQUEST_GROUPS = {
  new: ["new"],
  open: ["reviewing", "needs_details", "negotiating", "accepted"],
  closed: ["project", "completed", "rejected", "cancelled"]
} as const satisfies Record<string, readonly RequestStatus[]>;
export type RequestGroup = keyof typeof REQUEST_GROUPS;
export const requestGroupSchema = z.enum(["new", "open", "closed"]);

const requestStatuses = Object.keys(REQUEST_STATUS_LABELS) as [RequestStatus, ...RequestStatus[]];
export const requestStatusSchema = z.enum(requestStatuses);
const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/u).refine((value) => {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}, "Проверьте желаемую дату.");

export const publicPartnerRequestSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("start"),
    partnerSlug: z.string().min(3).max(50).regex(/^[a-z0-9-]+$/u),
    serviceSlug: z.string().min(3).max(50).regex(/^[a-z0-9-]+$/u).optional(),
    name: z.string().trim().min(1).max(120),
    // Optional when the client picked Telegram or VK: pressing «Запустить» in the bot confirms the request.
    email: z.union([z.string().trim().toLowerCase().email().max(254), z.literal("")]).default(""),
    channel: z.enum(["telegram", "vk"]).optional(),
    description: z.string().trim().min(10).max(2000),
    desiredDate: dateSchema.optional(),
    budget: z.string().trim().max(80).default(""),
    details: z.string().trim().max(1200).default(""),
    consent: z.literal(true),
    website: z.string().max(500).default(""),
    /** A beat bought from the showcase: the server checks it against the published page. */
    beat: z.object({ itemId: z.string().uuid(), license: z.number().int().min(0).max(5) }).optional()
  }),
  z.object({
    action: z.literal("confirm"),
    requestId: z.string().uuid(),
    code: z.string().regex(/^\d{8}$/u),
    channel: z.enum(["telegram", "vk"]).optional()
  })
]);

export const partnerRequestMutationSchema = z.discriminatedUnion("action", [
  z.object({
    id: z.string().uuid(),
    action: z.literal("update"),
    status: requestStatusSchema,
    note: z.string().trim().max(2000)
  }),
  z.object({ id: z.string().uuid(), action: z.literal("report_spam") })
]);

export type PartnerRequestStart = Extract<z.infer<typeof publicPartnerRequestSchema>, { action: "start" }>;
export type PartnerRequestMutation = z.infer<typeof partnerRequestMutationSchema>;
