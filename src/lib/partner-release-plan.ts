/**
 * The partner's release plan: the month on a calendar (releases by their release date and status),
 * the place of each release in the moderation queue with the day the answer is expected, the last
 * day to send a release so moderation accepts it within the month, and reminders when the plan
 * lags. Moderation works on working days (moderation-schedule.ts: weekends, holidays, the admin's
 * own days off) and partners' releases lead the queue.
 */
import { releaseLiveDate } from "@/lib/release-live-date";
import type { PrismaClient } from "@prisma/client";

import {
  countAcceptedPartnerReleases,
  moscowMonth,
  moscowMonthBounds,
  PARTNER_MONTHLY_MINIMUM,
  readPartnerPlanPauses,
  type PartnerAccount
} from "@/lib/partner-account";
import { primaryArtistName } from "@/lib/partner-artist-name";
import {
  fitReleaseDate,
  getModerationWindow,
  isDayOff,
  MODERATION_EVENING_HOUR,
  mskDayOf,
  type MskDay,
  type ReleaseDateFit
} from "@/lib/moderation-schedule";
import { getReleaseLifecycleStatus } from "@/lib/release-counts";
import { normalizeReleaseCoverUrl } from "@/lib/release-cover";
import { isReleaseHiddenFromCabinet } from "@/lib/release-deletion-state";
import { isMergedResubmissionCopy, readReleaseTimeline } from "@/lib/release-timeline";

const DAY_MS = 86_400_000;
const MSK_OFFSET_MS = 3 * 60 * 60 * 1000;

const dayKey = (day: MskDay) => day.toISOString().slice(0, 10);
const addDays = (day: MskDay, days: number): MskDay => new Date(day.getTime() + days * DAY_MS);
/** Noon of a Moscow day: a moment "sent during the working day". */
const noonOf = (day: MskDay) => new Date(day.getTime() + 12 * 60 * 60 * 1000 - MSK_OFFSET_MS);

// ---------- deadline ----------

export interface PlanDeadline {
  /** Last day to send a release (before 18:00 Moscow) so moderation answers within the month. */
  sendBy: string | null;
  /** Working days of moderation left to send, today included while it is a working day before 18:00. */
  workingDaysLeft: number;
  /** sendBy has passed: nothing sent now is accepted this month. */
  passed: boolean;
}

/** Last working day of a month, as a Moscow day. */
function lastWorkingDay(month: string): MskDay | null {
  const { start, end } = moscowMonthBounds(month);
  const first = mskDayOf(start);
  for (let day = addDays(mskDayOf(new Date(end.getTime() - 1)), 0); day.getTime() >= first.getTime(); day = addDays(day, -1)) {
    if (!isDayOff(day)) return day;
  }
  return null;
}

export function planDeadline(month: string, now: Date = new Date()): PlanDeadline {
  const last = lastWorkingDay(month);
  if (!last) return { sendBy: null, workingDaysLeft: 0, passed: true };
  const first = mskDayOf(moscowMonthBounds(month).start);
  let sendBy: MskDay | null = null;
  for (let day = last; day.getTime() >= first.getTime(); day = addDays(day, -1)) {
    if (isDayOff(day)) continue;
    if (getModerationWindow(noonOf(day)).latest.getTime() <= last.getTime()) {
      sendBy = day;
      break;
    }
  }
  if (!sendBy) return { sendBy: null, workingDaysLeft: 0, passed: true };

  const today = mskDayOf(now);
  const evening = new Date(now.getTime() + MSK_OFFSET_MS).getUTCHours() >= MODERATION_EVENING_HOUR;
  let left = 0;
  for (let day = today; day.getTime() <= sendBy.getTime(); day = addDays(day, 1)) {
    if (isDayOff(day)) continue;
    if (day.getTime() === today.getTime() && evening) continue;
    left += 1;
  }
  return { sendBy: dayKey(sendBy), workingDaysLeft: left, passed: left === 0 };
}

// ---------- moderation queue ----------

export interface QueueEntry {
  id: string;
  queuedAt: Date;
  partner: boolean;
}

export interface QueuePlace {
  /** 1 = next to be checked. */
  position: number;
  /** Releases in the queue before and with this one, counted the way moderators take them. */
  total: number;
  /** Day the answer is expected by (end of the working day). */
  expectedBy: string;
  /** The expected day has passed: moderation runs late. */
  late: boolean;
}

/** Partners lead the queue, each group in the order releases came in. */
export function rankModerationQueue(entries: QueueEntry[], now: Date = new Date()): Map<string, QueuePlace> {
  const ordered = [...entries].sort(
    (a, b) => Number(b.partner) - Number(a.partner) || a.queuedAt.getTime() - b.queuedAt.getTime() || a.id.localeCompare(b.id)
  );
  const today = mskDayOf(now);
  const places = new Map<string, QueuePlace>();
  ordered.forEach((entry, index) => {
    const expected = getModerationWindow(entry.queuedAt).latest;
    places.set(entry.id, {
      position: index + 1,
      total: ordered.length,
      expectedBy: dayKey(expected),
      late: expected.getTime() < today.getTime()
    });
  });
  return places;
}

/**
 * Places of the partners' releases in the queue: every release waiting for moderation counts, a
 * partner's release goes before any other.
 */
export async function loadPartnerQueue(db: PrismaClient, now: Date = new Date()): Promise<Map<string, QueuePlace>> {
  const partners = await db
    .$queryRawUnsafe<Array<{ user_id: string }>>(`SELECT user_id FROM icecream.partner_accounts WHERE status = 'active'`)
    .catch(() => []);
  const partnerUsers = new Set(partners.map((row) => row.user_id));
  if (partnerUsers.size === 0) return new Map();
  const rows = await db.release.findMany({
    where: { status: "moderating" },
    select: { id: true, userId: true, status: true, roles: true, moderationStartedAt: true }
  });
  const entries: QueueEntry[] = [];
  for (const row of rows) {
    if (isReleaseHiddenFromCabinet(row.roles) || isMergedResubmissionCopy(row.roles)) continue;
    if (getReleaseLifecycleStatus(String(row.status), row.roles) !== "moderation") continue;
    const queuedAt = readReleaseTimeline(row.roles, { moderationStartedAt: row.moderationStartedAt }).queuedAt;
    if (!queuedAt) continue;
    entries.push({ id: row.id, queuedAt, partner: partnerUsers.has(row.userId) });
  }
  return rankModerationQueue(entries, now);
}

// ---------- calendar ----------

export type CalendarReleaseStatus = "approved" | "moderation" | "verification" | "changes" | "draft";

export interface CalendarRelease {
  id: string;
  title: string;
  artist: string;
  coverUrl: string | null;
  /** Release date "2026-12-20". */
  date: string;
  status: CalendarReleaseStatus;
  /** Accepted within the plan month (counts toward the minimum). */
  countsThisMonth: boolean;
  queue: QueuePlace | null;
}

export interface CalendarDay {
  date: string;
  dayOff: boolean;
  /** For a new release sent now: will moderation make it before this release date? null for past days. */
  fit: ReleaseDateFit | null;
}

export interface PartnerCalendarView {
  month: string;
  /** The month the plan counts now: the current Moscow month. */
  planMonth: string;
  minimum: number;
  accepted: number;
  onModeration: number;
  changes: number;
  drafts: number;
  paused: boolean;
  deadline: PlanDeadline;
  /** Releases still to send for the plan: minimum minus accepted and waiting. */
  stillNeeded: number;
  days: CalendarDay[];
  releases: CalendarRelease[];
  /** Releases on moderation now with their place in the queue, earliest first. */
  queue: CalendarRelease[];
}

function toCalendarStatus(status: string, roles: unknown): CalendarReleaseStatus {
  const lifecycle = getReleaseLifecycleStatus(status, roles);
  if (lifecycle === "approved" || lifecycle === "dsp_confirmed") return "approved";
  if (lifecycle === "moderation") return "moderation";
  if (lifecycle === "pending_verification") return "verification";
  if (lifecycle === "changes_required") return "changes";
  return "draft";
}

export function monthDays(month: string, now: Date = new Date()): CalendarDay[] {
  const [year, value] = month.split("-").map(Number);
  const count = new Date(Date.UTC(year, value, 0)).getUTCDate();
  const today = mskDayOf(now);
  const days: CalendarDay[] = [];
  for (let index = 1; index <= count; index += 1) {
    const day = new Date(Date.UTC(year, value - 1, index));
    days.push({
      date: dayKey(day),
      dayOff: isDayOff(day),
      fit: day.getTime() <= today.getTime() ? null : fitReleaseDate(now, day)
    });
  }
  return days;
}

export function normalizeCalendarMonth(value: string | null | undefined, now: Date = new Date()): string {
  const text = String(value ?? "").trim();
  return /^\d{4}-(0[1-9]|1[0-2])$/u.test(text) ? text : moscowMonth(now);
}

export async function loadPartnerCalendar(
  db: PrismaClient,
  partner: PartnerAccount,
  month: string,
  now: Date = new Date()
): Promise<PartnerCalendarView> {
  const planMonth = moscowMonth(now);
  const { start: planStart, end: planEnd } = moscowMonthBounds(planMonth);
  const [rows, accepted, pauses, queue] = await Promise.all([
    db.release.findMany({
      where: { userId: partner.userId },
      select: { id: true, title: true, performer: true, status: true, date: true, startDate: true, roles: true, preview: true, moderationStartedAt: true },
      orderBy: { date: "asc" }
    }),
    countAcceptedPartnerReleases(db, partner.userId, planMonth),
    readPartnerPlanPauses(db),
    loadPartnerQueue(db, now)
  ]);

  const releases: CalendarRelease[] = [];
  let onModeration = 0;
  let changes = 0;
  let drafts = 0;
  const queued: CalendarRelease[] = [];
  for (const row of rows) {
    if (isReleaseHiddenFromCabinet(row.roles) || isMergedResubmissionCopy(row.roles)) continue;
    const status = toCalendarStatus(String(row.status), row.roles);
    const timeline = readReleaseTimeline(row.roles, { moderationStartedAt: row.moderationStartedAt });
    const approvedAt = timeline.approvedAt;
    const item: CalendarRelease = {
      id: row.id,
      title: row.title || "Без названия",
      artist: primaryArtistName(row.performer),
      coverUrl: normalizeReleaseCoverUrl(row.preview, row.id),
      date: releaseLiveDate(row).toISOString().slice(0, 10),
      status,
      countsThisMonth: status === "approved" && Boolean(approvedAt && approvedAt >= planStart && approvedAt < planEnd),
      queue: status === "moderation" ? queue.get(row.id) ?? null : null
    };
    if (status === "moderation") {
      onModeration += 1;
      queued.push(item);
    }
    if (status === "changes") changes += 1;
    if (status === "draft") drafts += 1;
    if (item.date.slice(0, 7) === month) releases.push(item);
  }
  queued.sort((a, b) => (a.queue?.position ?? 9999) - (b.queue?.position ?? 9999));

  return {
    month,
    planMonth,
    minimum: PARTNER_MONTHLY_MINIMUM,
    accepted,
    onModeration,
    changes,
    drafts,
    paused: pauses.includes(planMonth),
    deadline: planDeadline(planMonth, now),
    stillNeeded: Math.max(0, PARTNER_MONTHLY_MINIMUM - accepted - onModeration),
    days: monthDays(month, now),
    releases,
    queue: queued
  };
}

// ---------- labels ----------

const WEEKDAY_SHORT = ["вс", "пн", "вт", "ср", "чт", "пт", "сб"];
const MONTH_GENITIVE = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];

/** "сегодня" / "завтра" / "пн, 15 декабря". */
export function relativeDayLabel(date: string, now: Date = new Date()): string {
  const [year, month, day] = date.split("-").map(Number);
  const target = Date.UTC(year, month - 1, day);
  const today = mskDayOf(now).getTime();
  if (target === today) return "сегодня";
  if (target === today + DAY_MS) return "завтра";
  const weekday = WEEKDAY_SHORT[new Date(target).getUTCDay()];
  return `${weekday}, ${day} ${MONTH_GENITIVE[month - 1]}`;
}

/** "3-й в очереди · ответ ожидается завтра до 18:00". */
export function queueLine(place: QueuePlace, now: Date = new Date()): string {
  const answer = place.late
    ? "проверка задерживается, ответ — в ближайшее время"
    : `ответ ожидается ${relativeDayLabel(place.expectedBy, now)} до ${MODERATION_EVENING_HOUR}:00`;
  const position = place.position === 1 ? "следующий в очереди" : `${place.position}-й в очереди`;
  return `${position} · ${answer}`;
}
