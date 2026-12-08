/** Shared bits of the studio screens: Moscow-time formatting, the month grid and a JSON fetch. */

export const MOSCOW_TZ = "Europe/Moscow";

export const dayLongFormat = new Intl.DateTimeFormat("ru-RU", { weekday: "long", day: "numeric", month: "long", timeZone: MOSCOW_TZ });
export const dayShortFormat = new Intl.DateTimeFormat("ru-RU", { weekday: "short", day: "numeric", month: "short", timeZone: MOSCOW_TZ });
export const timeFormat = new Intl.DateTimeFormat("ru-RU", { hour: "2-digit", minute: "2-digit", timeZone: MOSCOW_TZ });
const monthFormat = new Intl.DateTimeFormat("ru-RU", { month: "long", year: "numeric", timeZone: "UTC" });
const dayOfDateFormat = new Intl.DateTimeFormat("ru-RU", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

export const WEEKDAYS = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];

export function moscowDayOf(iso: string): string {
  return new Date(new Date(iso).getTime() + 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

export function moscowToday(): string {
  return new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

export function slotTimeRange(slot: { startsAt: string; endsAt: string }): string {
  return `${timeFormat.format(new Date(slot.startsAt))}–${timeFormat.format(new Date(slot.endsAt))}`;
}

export function slotMinutes(slot: { startsAt: string; endsAt: string }): number {
  return Math.round((new Date(slot.endsAt).getTime() - new Date(slot.startsAt).getTime()) / 60_000);
}

export function formatDuration(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest} мин`;
  return rest ? `${hours} ч ${rest} мин` : `${hours} ч`;
}

/** "2026-12" → "декабрь 2026" */
export function monthTitle(month: string): string {
  const [year, value] = month.split("-").map(Number);
  return monthFormat.format(new Date(Date.UTC(year, value - 1, 1))).replace(/\s*г\.$/u, "");
}

/** "2026-12-20" → "воскресенье, 20 декабря" */
export function dateTitle(date: string): string {
  const [year, month, day] = date.split("-").map(Number);
  return dayOfDateFormat.format(new Date(Date.UTC(year, month - 1, day)));
}

export function shiftMonth(month: string, delta: number): string {
  const [year, value] = month.split("-").map(Number);
  const next = new Date(Date.UTC(year, value - 1 + delta, 1));
  return next.toISOString().slice(0, 7);
}

/** Weekday of a date, 1 = Monday … 7 = Sunday. */
export function weekdayOf(date: string): number {
  const [year, month, day] = date.split("-").map(Number);
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return weekday === 0 ? 7 : weekday;
}

/** The month as weeks of seven cells from Monday; days of the neighbouring months are null. */
export function monthGrid(month: string): Array<Array<string | null>> {
  const [year, value] = month.split("-").map(Number);
  const daysInMonth = new Date(Date.UTC(year, value, 0)).getUTCDate();
  const offset = weekdayOf(`${month}-01`) - 1;
  const cells: Array<string | null> = Array.from({ length: offset }, () => null);
  for (let day = 1; day <= daysInMonth; day += 1) cells.push(`${month}-${String(day).padStart(2, "0")}`);
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks: Array<Array<string | null>> = [];
  for (let index = 0; index < cells.length; index += 7) weeks.push(cells.slice(index, index + 7));
  return weeks;
}

export function groupByDay<T extends { startsAt: string }>(items: T[]): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const key = moscowDayOf(item.startsAt);
    map.set(key, [...(map.get(key) ?? []), item]);
  }
  return map;
}

export async function sendJson<T>(url: string, method: string, body?: unknown): Promise<T> {
  const response = await fetch(url, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const payload = (await response.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!response.ok || !payload) throw new Error(payload?.error ?? `Ошибка ${response.status}`);
  return payload;
}

/** A booking keeps all contacts in one line; each one becomes its own chip. */
export function splitBookingContacts(contact: string): Array<{ label: string; href: string | null }> {
  return contact
    .split(" · ")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => ({ label: part, href: contactHref(part) }));
}

/** A telegram handle or a phone in a booking contact becomes a link the partner can tap. */
export function contactHref(contact: string): string | null {
  const value = contact.replace(/^(Telegram|Телефон|ВКонтакте|WhatsApp):\s*/u, "");
  const channel = /^(Telegram|Телефон|ВКонтакте|WhatsApp):/u.exec(contact)?.[1] ?? null;
  const telegram = /^@?([a-z0-9_]{4,32})$/iu.exec(value);
  if ((channel === "Telegram" || (!channel && value.startsWith("@"))) && telegram) return `https://t.me/${telegram[1]}`;
  if (channel === "ВКонтакте") return `https://vk.com/${value.replace(/^@/u, "").replace(/^https?:\/\/(m\.)?vk\.com\//u, "")}`;
  const digits = value.replace(/\D/gu, "");
  if (channel === "WhatsApp" && digits.length >= 10) return `https://wa.me/${digits}`;
  if ((channel === "Телефон" || !channel) && digits.length >= 10 && /^[\d\s()+-]+$/u.test(value)) return `tel:${value.replace(/[^\d+]/gu, "")}`;
  return null;
}
