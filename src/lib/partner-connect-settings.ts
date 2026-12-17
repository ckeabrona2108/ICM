import { z } from "zod";

const message = z.string().trim().max(1000).default("");
const hours = "(?:[01]\\d|2[0-3]):[0-5]\\d";

export const partnerConnectSettingsSchema = z.object({
  studioName: z.string().trim().max(80).default(""),
  greeting: message,
  autoReply: message,
  workingHours: z.string().trim().regex(new RegExp(`^(?:${hours}-${hours})?$`), "Укажите часы в формате 10:00-19:00.")
    .refine((value) => !value || value.slice(0, 5) < value.slice(6), "Начало работы должно быть раньше окончания.").default(""),
  awayMessage: message,
  quickReplies: z.array(z.string().trim().min(1).max(1000)).max(20).default([]),
  notifyStatus: z.boolean().default(true),
  showPrices: z.boolean().default(true),
  showShowcase: z.boolean().default(true),
  showContact: z.boolean().default(true)
}).strict();

export type PartnerConnectSettings = z.infer<typeof partnerConnectSettingsSchema>;
