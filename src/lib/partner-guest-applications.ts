/**
 * Partnership applications from people without an account (the /partners form for guests).
 * Stored in platform_settings under `partner_application:<created ISO>:<uuid>`, so no new table is needed:
 * a handful a week, read only by admins. The contact (Telegram, VK, email or phone) is how the team answers;
 * the account is created after approval.
 */
import { randomUUID } from "node:crypto";

import { z } from "zod";

import { prisma } from "@/lib/prisma";

import {
  APPLICATION_STATUSES,
  CONTACT_KINDS,
  normalizeContact,
  type ApplicationStatus,
  type ContactKind,
  type PartnerApplication
} from "./partner-guest-applications-shared";

export * from "./partner-guest-applications-shared";

export const APPLICATION_PREFIX = "partner_application:";

const trimmed = (min: number, max: number) => z.string().trim().min(min).max(max);

export const guestApplicationSchema = z.object({
  brand: trimmed(2, 100),
  specialty: trimmed(2, 160),
  link: z.union([z.literal(""), z.string().trim().max(300).regex(/^https?:\/\/\S+$/u)]).optional(),
  description: trimmed(10, 2000),
  contactKind: z.enum(CONTACT_KINDS),
  contact: trimmed(2, 200),
  privacy: z.literal(true),
  /** Honeypot: people never see it, bots fill it. */
  website: z.string().max(200).optional()
});
export type GuestApplicationInput = z.infer<typeof guestApplicationSchema>;


export class ApplicationError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const HOUR_MS = 3_600_000;
/** All guests together: a flood from many addresses still cannot fill the table. */
const GLOBAL_PER_HOUR = 30;

function keyTime(key: string): number {
  const iso = key.slice(APPLICATION_PREFIX.length).split("|")[0];
  return Date.parse(iso);
}

function fromRow(row: { key: string; value_json: unknown }): PartnerApplication | null {
  const value = row.value_json as Partial<PartnerApplication> | null;
  if (!value || typeof value !== "object" || !value.id || !value.brand || !value.contact) return null;
  const contactKind = CONTACT_KINDS.includes(value.contactKind as ContactKind) ? (value.contactKind as ContactKind) : "email";
  const status = APPLICATION_STATUSES.includes(value.status as ApplicationStatus) ? (value.status as ApplicationStatus) : "new";
  return {
    id: String(value.id),
    key: row.key,
    createdAt: String(value.createdAt ?? new Date(keyTime(row.key)).toISOString()),
    brand: String(value.brand),
    specialty: String(value.specialty ?? ""),
    link: value.link ? String(value.link) : null,
    description: String(value.description ?? ""),
    contactKind,
    contact: String(value.contact),
    status,
    note: value.note ? String(value.note) : null,
    updatedAt: value.updatedAt ? String(value.updatedAt) : null
  };
}

/**
 * Saves a guest application. Returns null for a bot (honeypot) or a repeat of the same application within
 * a day: the guest sees the same "sent" screen, the team gets nothing twice.
 */
export async function createGuestApplication(input: GuestApplicationInput, now = new Date()): Promise<PartnerApplication | null> {
  if (input.website?.trim()) return null;
  const contact = normalizeContact(input.contactKind, input.contact);
  if (!contact) {
    throw new ApplicationError(400, {
      telegram: "Укажите ник в Telegram, например @username.",
      vk: "Укажите ссылку на страницу ВКонтакте, например vk.com/username.",
      email: "Укажите действующий email.",
      phone: "Укажите телефон с кодом страны, например +7 900 000-00-00."
    }[input.contactKind]);
  }

  const recent = await prisma.platform_settings.findMany({
    where: { key: { startsWith: APPLICATION_PREFIX }, created_at: { gte: new Date(now.getTime() - 24 * HOUR_MS) } },
    select: { key: true, value_json: true, created_at: true }
  });
  const sameBrand = input.brand.toLowerCase();
  const duplicate = recent.map(fromRow).find((item) => item && item.contact === contact && item.brand.toLowerCase() === sameBrand);
  if (duplicate) return null;
  const lastHour = recent.filter((row) => row.created_at.getTime() >= now.getTime() - HOUR_MS).length;
  if (lastHour >= GLOBAL_PER_HOUR) throw new ApplicationError(429, "Сейчас много заявок. Попробуйте через час или напишите нам во ВКонтакте.");

  const id = randomUUID();
  const application: PartnerApplication = {
    id,
    key: `${APPLICATION_PREFIX}${now.toISOString()}|${id}`,
    createdAt: now.toISOString(),
    brand: input.brand,
    specialty: input.specialty,
    link: input.link?.trim() || null,
    description: input.description,
    contactKind: input.contactKind,
    contact,
    status: "new",
    note: null,
    updatedAt: null
  };
  const { key, ...stored } = application;
  await prisma.platform_settings.create({ data: { key, value_json: stored } });
  return application;
}

export async function listPartnerApplications(limit = 200): Promise<PartnerApplication[]> {
  const rows = await prisma.platform_settings.findMany({
    where: { key: { startsWith: APPLICATION_PREFIX } },
    orderBy: { key: "desc" },
    take: limit,
    select: { key: true, value_json: true }
  });
  return rows.map(fromRow).filter((item): item is PartnerApplication => item !== null);
}

export async function countNewPartnerApplications(): Promise<number> {
  return (await listPartnerApplications()).filter((item) => item.status === "new").length;
}

export async function updatePartnerApplication(
  id: string,
  change: { status?: ApplicationStatus; note?: string | null },
  adminId: string,
  now = new Date()
): Promise<PartnerApplication> {
  const row = await prisma.platform_settings.findFirst({
    where: { key: { startsWith: APPLICATION_PREFIX, endsWith: `|${id}` } },
    select: { key: true, value_json: true }
  });
  const current = row ? fromRow(row) : null;
  if (!row || !current) throw new ApplicationError(404, "Заявка не найдена.");
  const next: PartnerApplication = {
    ...current,
    status: change.status ?? current.status,
    note: change.note === undefined ? current.note : change.note?.trim().slice(0, 1000) || null,
    updatedAt: now.toISOString()
  };
  const { key, ...stored } = next;
  await prisma.platform_settings.update({ where: { key }, data: { value_json: stored, updated_by_id: adminId } });
  return next;
}
