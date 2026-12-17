/**
 * Studio booking for partners (a studio that is also a label).
 *
 * The partner describes the studio (name, background, price per hour, discounts, services, gear and
 * contacts) and opens time windows on a calendar; anyone books a free window on
 * <slug>.icecreammusic.net/studio as an artist with a contact, and the partner gets a notification in
 * the cabinet, by email and in Telegram, then confirms, cancels or marks the session. Times are Moscow time.
 *
 * Windows live in icecream.partner_studio_slots (created by hand on prod, migration
 * 20261208180000_partner_studio_slots); the studio description is a platform_settings row per partner.
 */
import type { Prisma, PrismaClient } from "@prisma/client";

// No node:crypto import: the cabinet and the booking page use the price and contact helpers in the browser.
const randomUUID = () => globalThis.crypto.randomUUID();

export class PartnerStudioError extends Error {}

type Db = PrismaClient | Prisma.TransactionClient;

const MOSCOW_OFFSET_MS = 3 * 60 * 60 * 1000;
const MAX_SLOTS_PER_DAY = 24;
const MAX_DAYS_AHEAD = 120;
const MAX_DATES_AT_ONCE = 62;
const MAX_SLOTS_AT_ONCE = 400;

// ---------- settings ----------

export interface StudioDiscount {
  id: string;
  title: string;
  percent: number;
  /** Applied by itself to a window this long or longer; 0 = an offer agreed with the studio. */
  minHours: number;
}

export interface StudioService {
  id: string;
  title: string;
  /** Free text: "3000 ₽", "от 5000 ₽", "бесплатно". */
  price: string;
}

export interface StudioContacts {
  telegram: string;
  vk: string;
  whatsapp: string;
  instagram: string;
  phone: string;
  email: string;
  website: string;
}

/** Background photos besides the cover. */
export const STUDIO_MAX_PHOTOS = 8;

export interface PartnerStudioSettings {
  enabled: boolean;
  title: string;
  tagline: string;
  address: string;
  mapUrl: string;
  description: string;
  /** Background of the studio card and the booking page. */
  coverUrl: string;
  /** More photos of the studio: the card background fades through the cover and these. */
  photos: string[];
  /** Colour of the label name over the card, "#rrggbb"; empty = the partner's accent colour. */
  brandColor: string;
  /** Rubles per hour; 0 = the price is agreed. */
  pricePerHour: number;
  /** "со звукорежиссёром", "минимум 2 часа" or the old free-text price. */
  priceNote: string;
  discounts: StudioDiscount[];
  services: StudioService[];
  equipment: string[];
  contacts: StudioContacts;
  /** Default window length for new windows, minutes. */
  slotMinutes: number;
}

export const EMPTY_STUDIO_CONTACTS: StudioContacts = {
  telegram: "",
  vk: "",
  whatsapp: "",
  instagram: "",
  phone: "",
  email: "",
  website: ""
};

export const EMPTY_STUDIO_SETTINGS: PartnerStudioSettings = {
  enabled: false,
  title: "",
  tagline: "",
  address: "",
  mapUrl: "",
  description: "",
  coverUrl: "",
  photos: [],
  brandColor: "",
  pricePerHour: 0,
  priceNote: "",
  discounts: [],
  services: [],
  equipment: [],
  contacts: EMPTY_STUDIO_CONTACTS,
  slotMinutes: 120
};

function text(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().replace(/[ \t]+/gu, " ").slice(0, max) : "";
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function list(value: unknown, max: number): unknown[] {
  return Array.isArray(value) ? value.slice(0, max) : [];
}

function itemId(value: unknown): string {
  const id = text(value, 40);
  return /^[\w-]{4,40}$/u.test(id) ? id : randomUUID().slice(0, 8);
}

/** http(s) links only: a "javascript:" link on the public page would run in the visitor's browser. */
function safeUrl(value: unknown, max = 300): string {
  const raw = text(value, max);
  if (!raw) return "";
  if (raw.startsWith("/") && !raw.startsWith("//")) return raw;
  const withScheme = /^[a-z][a-z0-9+.-]*:/iu.test(raw) ? raw : `https://${raw}`;
  try {
    const url = new URL(withScheme);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : "";
  } catch {
    return "";
  }
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const number = Math.round(Number(value));
  return Number.isFinite(number) && number >= min && number <= max ? number : fallback;
}

export function normalizeStudioSettings(value: unknown): PartnerStudioSettings {
  const source = record(value);
  const contacts = record(source.contacts);
  const legacyPrice = text(source.price, 60);
  return {
    enabled: source.enabled === true,
    title: text(source.title, 80),
    tagline: text(source.tagline, 120),
    address: text(source.address, 160),
    mapUrl: safeUrl(source.mapUrl),
    description: text(source.description, 1500),
    coverUrl: safeUrl(source.coverUrl, 600),
    photos: Array.isArray(source.photos)
      ? [...new Set(source.photos.map((item) => safeUrl(item, 600)).filter(Boolean))].slice(0, STUDIO_MAX_PHOTOS)
      : [],
    brandColor: typeof source.brandColor === "string" && /^#[0-9a-f]{6}$/iu.test(source.brandColor.trim()) ? source.brandColor.trim().toLowerCase() : "",
    pricePerHour: clampInt(source.pricePerHour, 0, 1_000_000, 0),
    priceNote: text(source.priceNote, 80) || legacyPrice,
    discounts: list(source.discounts, 8)
      .map((item) => {
        const row = record(item);
        return {
          id: itemId(row.id),
          title: text(row.title, 60),
          percent: clampInt(row.percent, 1, 90, 0),
          minHours: clampInt(row.minHours, 0, 24, 0)
        };
      })
      .filter((item) => item.title && item.percent > 0),
    services: list(source.services, 16)
      .map((item) => {
        const row = record(item);
        return { id: itemId(row.id), title: text(row.title, 60), price: text(row.price, 40) };
      })
      .filter((item) => item.title),
    equipment: [
      ...new Set(
        list(source.equipment, 30)
          .map((item) => text(item, 50))
          .filter(Boolean)
      )
    ],
    contacts: {
      telegram: text(contacts.telegram, 80),
      vk: text(contacts.vk, 120),
      whatsapp: text(contacts.whatsapp, 40),
      instagram: text(contacts.instagram, 80),
      phone: text(contacts.phone, 40),
      email: text(contacts.email, 120),
      website: safeUrl(contacts.website)
    },
    slotMinutes: clampInt(source.slotMinutes, 30, 720, EMPTY_STUDIO_SETTINGS.slotMinutes)
  };
}

const settingsKey = (partnerId: string) => `partner_studio:${partnerId}`;

export async function readStudioSettings(db: Db, partnerId: string): Promise<PartnerStudioSettings> {
  const row = await db.platform_settings.findUnique({ where: { key: settingsKey(partnerId) }, select: { value_json: true } });
  return normalizeStudioSettings(row?.value_json);
}

/** A saved studio or a booking calendar must remain accessible when a partner broadens their profile. */
export async function hasPartnerStudioWorkspace(db: Db, partnerId: string): Promise<boolean> {
  const settings = await db.platform_settings.findUnique({ where: { key: settingsKey(partnerId) }, select: { id: true } });
  if (settings) return true;
  try {
    const [row] = await db.$queryRaw<{ present: boolean }[]>`
      SELECT EXISTS (
        SELECT 1 FROM icecream.partner_studio_slots WHERE partner_id = ${partnerId}::uuid
      ) AS present
    `;
    return row?.present ?? false;
  } catch (error) {
    if (isStudioTableMissing(error)) return false;
    throw error;
  }
}

export async function writeStudioSettings(db: Db, params: { partnerId: string; userId: string; value: unknown }) {
  const settings = normalizeStudioSettings(params.value);
  if (settings.enabled && !settings.title) throw new PartnerStudioError("Укажите название студии.");
  const value = settings as unknown as Prisma.InputJsonValue;
  await db.platform_settings.upsert({
    where: { key: settingsKey(params.partnerId) },
    create: { id: randomUUID(), key: settingsKey(params.partnerId), value_json: value, updated_by_id: params.userId },
    update: { value_json: value, updated_by_id: params.userId }
  });
  return settings;
}

// ---------- contacts and price ----------

export type StudioContactKind = keyof StudioContacts;

/** Where each filled contact leads: t.me, vk.com, wa.me, tel:, mailto:. */
export function studioContactLinks(contacts: StudioContacts): Array<{ kind: StudioContactKind; label: string; href: string }> {
  const handle = (value: string) => value.replace(/^@/u, "").replace(/^https?:\/\/[^/]+\//u, "").replace(/\/+$/u, "");
  const links: Array<{ kind: StudioContactKind; label: string; href: string }> = [];
  if (contacts.telegram) links.push({ kind: "telegram", label: "Telegram", href: `https://t.me/${encodeURIComponent(handle(contacts.telegram))}` });
  if (contacts.vk) links.push({ kind: "vk", label: "ВКонтакте", href: `https://vk.com/${encodeURIComponent(handle(contacts.vk))}` });
  const whatsapp = contacts.whatsapp.replace(/\D/gu, "");
  if (whatsapp.length >= 10) links.push({ kind: "whatsapp", label: "WhatsApp", href: `https://wa.me/${whatsapp}` });
  if (contacts.instagram) links.push({ kind: "instagram", label: "Instagram", href: `https://instagram.com/${encodeURIComponent(handle(contacts.instagram))}` });
  const phone = contacts.phone.replace(/[^\d+]/gu, "");
  if (phone.replace(/\D/gu, "").length >= 10) links.push({ kind: "phone", label: contacts.phone, href: `tel:${phone}` });
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(contacts.email)) links.push({ kind: "email", label: "Почта", href: `mailto:${contacts.email}` });
  if (contacts.website) links.push({ kind: "website", label: "Сайт", href: contacts.website });
  return links;
}

/**
 * The price of one window: price per hour × hours, less the biggest "from N hours" discount it
 * reaches. Offers without hours (first session, students) are agreed with the studio and not applied.
 */
export function studioSlotPrice(
  settings: Pick<PartnerStudioSettings, "pricePerHour" | "discounts">,
  minutes: number
): { full: number; total: number; discount: StudioDiscount | null } | null {
  if (!settings.pricePerHour || minutes <= 0) return null;
  const hours = minutes / 60;
  const full = Math.round(settings.pricePerHour * hours);
  const discount =
    settings.discounts
      .filter((item) => item.minHours > 0 && hours >= item.minHours)
      .sort((a, b) => b.percent - a.percent)[0] ?? null;
  const total = discount ? Math.round((full * (100 - discount.percent)) / 100) : full;
  return { full, total, discount };
}

export function formatRubles(value: number): string {
  return `${new Intl.NumberFormat("ru-RU").format(value)} ₽`;
}

// ---------- time ----------

/** "2026-12-20" + "15:30" in Moscow time → the UTC moment. */
export function moscowDateTime(date: string, time: string): Date | null {
  const day = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(date.trim());
  const clock = /^(\d{1,2}):(\d{2})$/u.exec(time.trim());
  if (!day || !clock) return null;
  const hours = Number(clock[1]);
  const minutes = Number(clock[2]);
  if (hours > 23 || minutes > 59) return null;
  const utc = Date.UTC(Number(day[1]), Number(day[2]) - 1, Number(day[3]), hours, minutes) - MOSCOW_OFFSET_MS;
  const result = new Date(utc);
  // Rejects dates like 2026-02-31 that Date.UTC would roll over.
  const check = new Date(utc + MOSCOW_OFFSET_MS);
  if (check.getUTCDate() !== Number(day[3]) || check.getUTCMonth() !== Number(day[2]) - 1) return null;
  return result;
}

/** Moscow calendar day "2026-12-20" of a moment. */
export function moscowDay(moment: Date): string {
  return new Date(moment.getTime() + MOSCOW_OFFSET_MS).toISOString().slice(0, 10);
}

/** Moscow clock time "15:30" of a moment. */
export function moscowClock(moment: Date): string {
  return new Date(moment.getTime() + MOSCOW_OFFSET_MS).toISOString().slice(11, 16);
}

/**
 * Start times of `count` windows in a row: from 12:00, 3 windows of 2 hours with a 30-minute break →
 * 12:00, 14:30, 17:00. Windows that would end after midnight are dropped.
 */
export function windowStartTimes(params: { start: string; count: number; minutes: number; gapMinutes: number }): string[] {
  const clock = /^(\d{1,2}):(\d{2})$/u.exec(params.start.trim());
  if (!clock) return [];
  const first = Number(clock[1]) * 60 + Number(clock[2]);
  const count = Math.min(Math.max(Math.round(params.count), 1), MAX_SLOTS_PER_DAY);
  const step = Math.max(Math.round(params.minutes), 1) + Math.max(Math.round(params.gapMinutes), 0);
  const times: string[] = [];
  for (let index = 0; index < count; index += 1) {
    const start = first + index * step;
    if (start + params.minutes > 24 * 60) break;
    times.push(`${String(Math.floor(start / 60)).padStart(2, "0")}:${String(start % 60).padStart(2, "0")}`);
  }
  return times;
}

/**
 * Windows to open on one day: "12:00, 15:00 18:30" with one length. Times in the past, beyond
 * MAX_DAYS_AHEAD or overlapping each other are refused with a message the partner can act on.
 */
export function planStudioSlots(params: {
  date: string;
  times: string;
  minutes: number;
  now?: Date;
}): Array<{ startsAt: Date; endsAt: Date }> {
  const now = params.now ?? new Date();
  const minutes = Math.round(params.minutes);
  if (!Number.isFinite(minutes) || minutes < 30 || minutes > 720) {
    throw new PartnerStudioError("Длительность: от 30 минут до 12 часов.");
  }
  const times = params.times.split(/[\s,;]+/u).map((item) => item.trim()).filter(Boolean);
  if (times.length === 0) throw new PartnerStudioError("Укажите время начала, например 12:00, 15:00.");
  if (times.length > MAX_SLOTS_PER_DAY) throw new PartnerStudioError(`Не больше ${MAX_SLOTS_PER_DAY} окон за день.`);

  const slots = times.map((time) => {
    const startsAt = moscowDateTime(params.date, time);
    if (!startsAt) throw new PartnerStudioError(`Не понял время «${time}». Пишите так: 15:30.`);
    if (startsAt.getTime() <= now.getTime()) throw new PartnerStudioError(`${formatDayShort(params.date)} ${time} уже прошло.`);
    if (startsAt.getTime() > now.getTime() + MAX_DAYS_AHEAD * 24 * 60 * 60 * 1000) {
      throw new PartnerStudioError(`Окна можно открывать не дальше чем на ${MAX_DAYS_AHEAD} дней вперёд.`);
    }
    return { startsAt, endsAt: new Date(startsAt.getTime() + minutes * 60 * 1000) };
  });
  slots.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
  for (let index = 1; index < slots.length; index += 1) {
    if (slots[index].startsAt < slots[index - 1].endsAt) {
      throw new PartnerStudioError(`Окна ${moscowClock(slots[index - 1].startsAt)} и ${moscowClock(slots[index].startsAt)} пересекаются.`);
    }
  }
  return slots;
}

/** The same windows on several days at once (a day picked on the calendar, or repeated by weekday). */
export function planStudioSlotsForDates(params: {
  dates: string[];
  times: string;
  minutes: number;
  now?: Date;
}): Array<{ startsAt: Date; endsAt: Date }> {
  const dates = [...new Set(params.dates.map((date) => String(date).trim()).filter(Boolean))].sort();
  if (dates.length === 0) throw new PartnerStudioError("Выберите день в календаре.");
  if (dates.length > MAX_DATES_AT_ONCE) throw new PartnerStudioError(`Не больше ${MAX_DATES_AT_ONCE} дней за раз.`);
  const slots = dates.flatMap((date) => planStudioSlots({ date, times: params.times, minutes: params.minutes, now: params.now }));
  if (slots.length > MAX_SLOTS_AT_ONCE) throw new PartnerStudioError(`Не больше ${MAX_SLOTS_AT_ONCE} окон за раз.`);
  return slots;
}

/** Days from `from` (inclusive) for `weeks` weeks that fall on the given weekdays (1 = Mon … 7 = Sun). */
export function repeatDates(params: { from: string; weekdays: number[]; weeks: number }): string[] {
  const start = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(params.from);
  if (!start) return [];
  const base = Date.UTC(Number(start[1]), Number(start[2]) - 1, Number(start[3]));
  const weekdays = new Set(params.weekdays);
  const days = Math.min(Math.max(Math.round(params.weeks), 1), 9) * 7;
  const dates: string[] = [];
  for (let index = 0; index < days; index += 1) {
    const day = new Date(base + index * 24 * 60 * 60 * 1000);
    const weekday = day.getUTCDay() === 0 ? 7 : day.getUTCDay();
    if (weekdays.has(weekday)) dates.push(day.toISOString().slice(0, 10));
  }
  return dates;
}

function formatDayShort(date: string): string {
  const [, month, day] = date.split("-");
  return `${day}.${month}`;
}

// ---------- slots ----------

export type StudioSlotStatus = "free" | "booked" | "confirmed" | "done" | "no_show";

const BOOKED_STATUSES: StudioSlotStatus[] = ["booked", "confirmed", "done", "no_show"];

export interface StudioSlot {
  id: string;
  startsAt: string;
  endsAt: string;
  status: StudioSlotStatus;
  artistName: string | null;
  clientName: string | null;
  clientContact: string | null;
  clientComment: string | null;
  services: string[];
  partnerNote: string | null;
  bookedAt: string | null;
}

type SlotRow = {
  id: string;
  starts_at: Date;
  ends_at: Date;
  status: string;
  artist_name: string | null;
  client_name: string | null;
  client_contact: string | null;
  client_comment: string | null;
  client_services: string | null;
  partner_note: string | null;
  booked_at: Date | null;
};

function mapSlot(row: SlotRow): StudioSlot {
  return {
    id: row.id,
    startsAt: new Date(row.starts_at).toISOString(),
    endsAt: new Date(row.ends_at).toISOString(),
    status: (BOOKED_STATUSES as string[]).includes(row.status) ? (row.status as StudioSlotStatus) : "free",
    artistName: row.artist_name,
    clientName: row.client_name,
    clientContact: row.client_contact,
    clientComment: row.client_comment,
    services: row.client_services ? row.client_services.split("\n").filter(Boolean) : [],
    partnerNote: row.partner_note,
    bookedAt: row.booked_at ? new Date(row.booked_at).toISOString() : null
  };
}

/** Raw queries fail with 42P01 while the table is not created yet: read as "no slots". */
export function isStudioTableMissing(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? "");
  return message.includes("partner_studio_slots") && (message.includes("42P01") || /does not exist/iu.test(message));
}

const SLOT_COLUMNS = `id, starts_at, ends_at, status, artist_name, client_name, client_contact, client_comment,
  client_services, partner_note, booked_at`;

/** The partner's windows from a month ago on: the calendar shows past sessions too. */
export async function listPartnerSlots(db: Db, partnerId: string, now: Date = new Date()): Promise<StudioSlot[]> {
  try {
    const rows = await db.$queryRawUnsafe<SlotRow[]>(
      `SELECT ${SLOT_COLUMNS} FROM icecream.partner_studio_slots
       WHERE partner_id = $1::uuid AND ends_at >= $2 ORDER BY starts_at ASC LIMIT 1500`,
      partnerId,
      new Date(now.getTime() - 35 * 24 * 60 * 60 * 1000)
    );
    return rows.map(mapSlot);
  } catch (error) {
    if (isStudioTableMissing(error)) return [];
    throw error;
  }
}

/** Free windows a visitor can book: in the future only, client details never leave the server. */
export async function listFreeSlots(db: Db, partnerId: string, now: Date = new Date()): Promise<Array<{ id: string; startsAt: string; endsAt: string }>> {
  try {
    const rows = await db.$queryRawUnsafe<Array<{ id: string; starts_at: Date; ends_at: Date }>>(
      `SELECT id, starts_at, ends_at FROM icecream.partner_studio_slots
       WHERE partner_id = $1::uuid AND status = 'free' AND starts_at > $2 ORDER BY starts_at ASC LIMIT 600`,
      partnerId,
      new Date(now.getTime() + 30 * 60 * 1000)
    );
    return rows.map((row) => ({ id: row.id, startsAt: new Date(row.starts_at).toISOString(), endsAt: new Date(row.ends_at).toISOString() }));
  } catch (error) {
    if (isStudioTableMissing(error)) return [];
    throw error;
  }
}

export async function addPartnerSlots(
  db: Db,
  params: { partnerId: string; dates: string[]; times: string; minutes: number; now?: Date }
): Promise<number> {
  const slots = planStudioSlotsForDates(params);
  const first = slots[0].startsAt;
  const last = slots.reduce((max, slot) => (slot.endsAt > max ? slot.endsAt : max), slots[0].endsAt);
  const existing = await db.$queryRawUnsafe<Array<{ starts_at: Date; ends_at: Date }>>(
    `SELECT starts_at, ends_at FROM icecream.partner_studio_slots
     WHERE partner_id = $1::uuid AND starts_at < $3 AND ends_at > $2`,
    params.partnerId,
    first,
    last
  );
  for (const slot of slots) {
    const clash = existing.find((row) => slot.startsAt < new Date(row.ends_at) && slot.endsAt > new Date(row.starts_at));
    if (clash) {
      throw new PartnerStudioError(
        `${formatDayShort(moscowDay(slot.startsAt))}: окно ${moscowClock(slot.startsAt)} пересекается с уже открытым ${moscowClock(new Date(clash.starts_at))}.`
      );
    }
  }
  for (const slot of slots) {
    await db.$executeRawUnsafe(
      `INSERT INTO icecream.partner_studio_slots (partner_id, starts_at, ends_at) VALUES ($1::uuid, $2, $3)`,
      params.partnerId,
      slot.startsAt,
      slot.endsAt
    );
  }
  return slots.length;
}

export type StudioSlotAction = "confirm" | "cancel" | "remove" | "done" | "no_show" | "note";

/**
 * The partner's action on one window: confirm a booking, cancel it (the window is free again), mark a
 * past session as held or missed, leave a note on the artist, or remove a free window. Removing a
 * booked window is refused: cancel the booking first, so nobody is dropped silently.
 */
export async function updatePartnerSlot(
  db: Db,
  params: { partnerId: string; slotId: string; action: StudioSlotAction; note?: unknown }
): Promise<void> {
  const where = `id = $1::uuid AND partner_id = $2::uuid`;
  let changed = 0;
  switch (params.action) {
    case "confirm":
      changed = await db.$executeRawUnsafe(
        `UPDATE icecream.partner_studio_slots SET status = 'confirmed', updated_at = now() WHERE ${where} AND status = 'booked'`,
        params.slotId,
        params.partnerId
      );
      break;
    case "done":
    case "no_show":
      changed = await db.$executeRawUnsafe(
        `UPDATE icecream.partner_studio_slots SET status = $3, updated_at = now()
         WHERE ${where} AND status IN ('booked', 'confirmed', 'done', 'no_show') AND starts_at <= now()`,
        params.slotId,
        params.partnerId,
        params.action
      );
      if (changed === 0) throw new PartnerStudioError("Отметить можно только сессию, которая уже началась.");
      break;
    case "note":
      changed = await db.$executeRawUnsafe(
        `UPDATE icecream.partner_studio_slots SET partner_note = $3, updated_at = now() WHERE ${where} AND status <> 'free'`,
        params.slotId,
        params.partnerId,
        text(params.note, 500) || null
      );
      break;
    case "cancel":
      changed = await db.$executeRawUnsafe(
        `UPDATE icecream.partner_studio_slots SET status = 'free', artist_name = NULL, client_name = NULL,
           client_contact = NULL, client_comment = NULL, client_services = NULL, partner_note = NULL,
           booked_at = NULL, updated_at = now()
         WHERE ${where} AND status IN ('booked', 'confirmed')`,
        params.slotId,
        params.partnerId
      );
      break;
    case "remove":
      changed = await db.$executeRawUnsafe(
        `DELETE FROM icecream.partner_studio_slots WHERE ${where} AND status = 'free'`,
        params.slotId,
        params.partnerId
      );
      if (changed === 0) throw new PartnerStudioError("На это окно уже записались: сначала отмените запись.");
      break;
  }
  if (changed === 0) throw new PartnerStudioError("Окно уже изменилось. Обновите страницу.");
}

/** Every free window of one day at once ("закрыть день"). Booked windows stay. */
export async function removeFreeSlotsOnDay(db: Db, params: { partnerId: string; date: string }): Promise<number> {
  const start = moscowDateTime(params.date, "00:00");
  if (!start) throw new PartnerStudioError("Не понял дату.");
  return db.$executeRawUnsafe(
    `DELETE FROM icecream.partner_studio_slots
     WHERE partner_id = $1::uuid AND status = 'free' AND starts_at >= $2 AND starts_at < $3`,
    params.partnerId,
    start,
    new Date(start.getTime() + 24 * 60 * 60 * 1000)
  );
}

// ---------- booking (public) ----------

export const STUDIO_CONTACT_CHANNELS = ["Telegram", "Телефон", "ВКонтакте", "WhatsApp"] as const;

/** The contacts a visitor leaves when booking: any of them, at least one. */
export const STUDIO_BOOKING_CONTACTS = [
  { key: "telegram", channel: "Telegram", max: 60 },
  { key: "vk", channel: "ВКонтакте", max: 100 },
  { key: "phone", channel: "Телефон", max: 40 }
] as const;

/** Joins booking contacts in one line: "Telegram: @vasya · Телефон: +7 900 …". */
export const BOOKING_CONTACT_SEPARATOR = " · ";

export interface StudioBookingInput {
  slotId: unknown;
  artist?: unknown;
  name: unknown;
  /** { telegram, vk, phone } from the booking form. */
  contacts?: unknown;
  /** Older single-contact form: channel + contact. */
  channel?: unknown;
  contact?: unknown;
  comment?: unknown;
  services?: unknown;
}

function bookingContact(input: StudioBookingInput): string {
  const given = record(input.contacts);
  const parts: string[] = [];
  for (const item of STUDIO_BOOKING_CONTACTS) {
    const value = text(given[item.key], item.max).replace(/\s*·\s*/gu, " ");
    if (!value) continue;
    if (item.key === "phone" && value.replace(/\D/gu, "").length < 10) throw new PartnerStudioError("Проверьте номер телефона: в нём должно быть не меньше 10 цифр.");
    if (value.length < 3) throw new PartnerStudioError(`Проверьте ${item.channel}: слишком коротко.`);
    parts.push(`${item.channel}: ${value}`);
  }
  if (parts.length > 0) return parts.join(BOOKING_CONTACT_SEPARATOR);

  const rawContact = text(input.contact, 100);
  if (rawContact.length < 4) throw new PartnerStudioError("Оставьте Telegram, ВКонтакте или телефон, чтобы студия могла связаться.");
  const channel = (STUDIO_CONTACT_CHANNELS as readonly string[]).includes(String(input.channel)) ? String(input.channel) : null;
  return channel ? `${channel}: ${rawContact}` : rawContact;
}

export function normalizeBooking(input: StudioBookingInput, offered: string[] = []) {
  const slotId = String(input.slotId ?? "").trim();
  if (!/^[0-9a-f-]{36}$/iu.test(slotId)) throw new PartnerStudioError("Выберите время.");
  const name = text(input.name, 80);
  if (name.length < 2) throw new PartnerStudioError("Как вас зовут?");
  const artist = text(input.artist, 80) || null;
  const contact = bookingContact(input);
  const comment = text(input.comment, 500) || null;
  const wanted = Array.isArray(input.services) ? input.services.map((item) => text(item, 60)) : [];
  const services = offered.filter((title) => wanted.includes(title));
  return { slotId, artist, name, contact, comment, services };
}

/** Books a free window; two visitors racing for one window: only the first gets it. */
export async function bookStudioSlot(
  db: Db,
  params: { partnerId: string; input: StudioBookingInput; offeredServices?: string[]; now?: Date }
): Promise<StudioSlot> {
  const value = normalizeBooking(params.input, params.offeredServices);
  const now = params.now ?? new Date();
  const rows = await db.$queryRawUnsafe<SlotRow[]>(
    `UPDATE icecream.partner_studio_slots
     SET status = 'booked', artist_name = $3, client_name = $4, client_contact = $5, client_comment = $6,
         client_services = $7, partner_note = NULL, booked_at = now(), updated_at = now()
     WHERE id = $1::uuid AND partner_id = $2::uuid AND status = 'free' AND starts_at > $8
     RETURNING ${SLOT_COLUMNS}`,
    value.slotId,
    params.partnerId,
    value.artist,
    value.name,
    value.contact,
    value.comment,
    value.services.length > 0 ? value.services.join("\n") : null,
    now
  );
  if (!rows[0]) throw new PartnerStudioError("Это время уже заняли. Выберите другое.");
  return mapSlot(rows[0]);
}

/** "пт, 20 декабря · 15:00–17:00" */
export function formatSlotLabel(slot: { startsAt: string; endsAt: string }): string {
  const start = new Date(slot.startsAt);
  const day = new Intl.DateTimeFormat("ru-RU", { weekday: "short", day: "numeric", month: "long", timeZone: "Europe/Moscow" }).format(start);
  return `${day} · ${moscowClock(start)}–${moscowClock(new Date(slot.endsAt))}`;
}
