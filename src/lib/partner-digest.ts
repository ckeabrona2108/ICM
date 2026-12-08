/**
 * Partners' regular messages, run by the daily in-app timer (10:00 Moscow):
 * - plan reminders: mid-month and 3 working days before the last day to send, while the month's
 *   minimum is not covered (accepted + on moderation), once each per month;
 * - the weekly digest on Mondays: what came out, was accepted or returned last week, streams,
 *   money credited, the plan and what comes out next week — one email per partner per week.
 */
import type { Prisma, PrismaClient } from "@prisma/client";

import { canReceiveAccountEmail } from "@/lib/account-security";
import { getAnalyticsOverview } from "@/lib/analytics-query-service";
import { loadModerationCalendar } from "@/lib/moderation-calendar-settings";
import { deliverUserNotificationSafely } from "@/lib/notification-delivery-service";
import { readNotificationSettings } from "@/lib/notification-settings";
import { toNotificationStorageId } from "@/lib/notification-storage-id";
import {
  countAcceptedPartnerReleases,
  moscowMonth,
  PARTNER_MONTHLY_MINIMUM,
  partnerHostFor,
  readPartnerPlanPauses,
  type PartnerAccount
} from "@/lib/partner-account";
import { primaryArtistName } from "@/lib/partner-artist-name";
import { planDeadline, relativeDayLabel } from "@/lib/partner-release-plan";
import { getReleaseLifecycleStatus } from "@/lib/release-counts";
import { isReleaseHiddenFromCabinet } from "@/lib/release-deletion-state";
import { isMergedResubmissionCopy, readReleaseTimeline } from "@/lib/release-timeline";
import { sendPreparedUserEmail } from "@/lib/user-event-email";

const DAY_MS = 86_400_000;
const MSK_OFFSET_MS = 3 * 60 * 60 * 1000;
const MONTHS_IN = ["январе", "феврале", "марте", "апреле", "мае", "июне", "июле", "августе", "сентябре", "октябре", "ноябре", "декабре"];
const MONTHS_NOM = ["январь", "февраль", "март", "апрель", "май", "июнь", "июль", "август", "сентябрь", "октябрь", "ноябрь", "декабрь"];
const MONTHS_GEN = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];

function plural(count: number, one: string, few: string, many: string): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}

const releasesWord = (count: number) => plural(count, "релиз", "релиза", "релизов");

async function listActivePartners(db: PrismaClient): Promise<Array<Pick<PartnerAccount, "id" | "userId" | "slug" | "brandName" | "accentColor">>> {
  const rows = await db
    .$queryRawUnsafe<Array<{ id: string; user_id: string; slug: string; brand_name: string; accent_color: string | null }>>(
      `SELECT id, user_id, slug, brand_name, accent_color FROM icecream.partner_accounts WHERE status = 'active'`
    )
    .catch(() => []);
  return rows.map((row) => ({ id: row.id, userId: row.user_id, slug: row.slug, brandName: row.brand_name, accentColor: row.accent_color || "#7b3df5" }));
}

async function alreadyNotified(db: PrismaClient, eventId: string): Promise<boolean> {
  const row = await db.ai_user_notifications.findUnique({ where: { id: toNotificationStorageId(eventId) }, select: { id: true } }).catch(() => null);
  return Boolean(row);
}

interface PartnerRelease {
  id: string;
  title: string;
  artist: string;
  date: string;
  status: "approved" | "moderation" | "changes" | "other";
  queuedAt: Date | null;
  approvedAt: Date | null;
  changesRequestedAt: Date | null;
}

async function loadReleases(db: PrismaClient, userId: string): Promise<PartnerRelease[]> {
  const rows = await db.release.findMany({
    where: { userId },
    select: { id: true, title: true, performer: true, status: true, date: true, roles: true, moderationStartedAt: true }
  });
  const items: PartnerRelease[] = [];
  for (const row of rows) {
    if (isReleaseHiddenFromCabinet(row.roles) || isMergedResubmissionCopy(row.roles)) continue;
    const lifecycle = getReleaseLifecycleStatus(String(row.status), row.roles);
    const timeline = readReleaseTimeline(row.roles, { moderationStartedAt: row.moderationStartedAt });
    items.push({
      id: row.id,
      title: row.title || "Без названия",
      artist: primaryArtistName(row.performer),
      date: row.date.toISOString().slice(0, 10),
      status:
        lifecycle === "approved" || lifecycle === "dsp_confirmed"
          ? "approved"
          : lifecycle === "moderation"
            ? "moderation"
            : lifecycle === "changes_required"
              ? "changes"
              : "other",
      queuedAt: timeline.queuedAt,
      approvedAt: timeline.approvedAt,
      changesRequestedAt: timeline.changesRequestedAt
    });
  }
  return items;
}

// ---------- plan reminders ----------

export type PlanReminderStage = "mid" | "last";

/** Which reminder is due today, if any. */
export function planReminderStage(params: {
  dayOfMonth: number;
  stillNeeded: number;
  workingDaysLeft: number;
  passed: boolean;
}): PlanReminderStage | null {
  if (params.stillNeeded <= 0 || params.passed) return null;
  if (params.workingDaysLeft <= 3) return "last";
  if (params.dayOfMonth >= 15) return "mid";
  return null;
}

export async function runPartnerPlanReminders(db: PrismaClient, now: Date = new Date()) {
  const month = moscowMonth(now);
  const pauses = await readPartnerPlanPauses(db);
  if (pauses.includes(month)) return { month, sent: 0, paused: true };
  // The admin's own days off move the last day to send.
  await loadModerationCalendar(db).catch(() => null);
  const deadline = planDeadline(month, now);
  const dayOfMonth = new Date(now.getTime() + MSK_OFFSET_MS).getUTCDate();
  let sent = 0;
  for (const partner of await listActivePartners(db)) {
    const [accepted, releases] = await Promise.all([countAcceptedPartnerReleases(db, partner.userId, month), loadReleases(db, partner.userId)]);
    const onModeration = releases.filter((release) => release.status === "moderation").length;
    const stillNeeded = Math.max(0, PARTNER_MONTHLY_MINIMUM - accepted - onModeration);
    const stage = planReminderStage({ dayOfMonth, stillNeeded, workingDaysLeft: deadline.workingDaysLeft, passed: deadline.passed });
    if (!stage || !deadline.sendBy) continue;
    const id = `partner-plan-${stage}-${partner.id}-${month}`;
    // "last" replaces "mid": a partner who got the last call does not need the mid-month one too.
    if ((await alreadyNotified(db, id)) || (stage === "mid" && (await alreadyNotified(db, `partner-plan-last-${partner.id}-${month}`)))) continue;
    const by = relativeDayLabel(deadline.sendBy, now);
    await deliverUserNotificationSafely(db, {
      id,
      userId: partner.userId,
      kind: "partner_plan_reminder",
      title: stage === "last" ? "План месяца: последние дни" : "План месяца: середина месяца",
      message:
        `Принято ${accepted} из ${PARTNER_MONTHLY_MINIMUM}` +
        (onModeration > 0 ? `, на модерации ${onModeration}` : "") +
        `. Чтобы успеть в ${MONTHS_IN[Number(month.slice(5, 7)) - 1]}, отправьте ещё ${stillNeeded} ${releasesWord(stillNeeded)} до ${by}, 18:00` +
        (stage === "last" ? ` — осталось ${deadline.workingDaysLeft} ${plural(deadline.workingDaysLeft, "рабочий день", "рабочих дня", "рабочих дней")} модерации.` : "."),
      href: "/dashboard/partner/calendar",
      sendTelegram: true,
      sendVk: true
    });
    sent += 1;
  }
  return { month, sent, paused: false };
}

// ---------- weekly digest ----------

export interface WeeklyDigestData {
  brandName: string;
  accent: string;
  host: string;
  /** Monday the past week started, "2026-12-07". */
  weekStart: string;
  weekEnd: string;
  released: Array<{ title: string; artist: string }>;
  accepted: Array<{ title: string; artist: string }>;
  returned: Array<{ title: string; artist: string }>;
  sent: number;
  streams: number;
  streamsChangePercent: number | null;
  credited: number;
  plan: { month: string; accepted: number; minimum: number; onModeration: number; paused: boolean; sendBy: string | null; passed: boolean };
  upcoming: Array<{ title: string; artist: string; date: string }>;
}

function escapeHtml(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

const rub = (value: number) => `${new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2, minimumFractionDigits: value % 1 ? 2 : 0 }).format(value)} ₽`;
const num = (value: number) => new Intl.NumberFormat("ru-RU").format(value);

function dayMonth(date: string): string {
  return `${Number(date.slice(8, 10))} ${MONTHS_GEN[Number(date.slice(5, 7)) - 1]}`;
}

export function buildWeeklyDigestEmail(data: WeeklyDigestData, now: Date = new Date()): { subject: string; text: string; html: string } {
  const range = `${dayMonth(data.weekStart)} — ${dayMonth(data.weekEnd)}`;
  const monthIn = MONTHS_IN[Number(data.plan.month.slice(5, 7)) - 1];
  const monthNom = MONTHS_NOM[Number(data.plan.month.slice(5, 7)) - 1];
  const change =
    data.streamsChangePercent === null ? "" : ` (${data.streamsChangePercent >= 0 ? "+" : "−"}${Math.abs(Math.round(data.streamsChangePercent))}% к прошлой неделе)`;
  const planLine = data.plan.paused
    ? `В ${monthIn} план не действует — каникулы.`
    : data.plan.accepted >= data.plan.minimum
      ? `План на ${monthNom} выполнен: принято ${data.plan.accepted} из ${data.plan.minimum}.`
      : `План на ${monthNom}: принято ${data.plan.accepted} из ${data.plan.minimum}` +
        (data.plan.onModeration ? `, на модерации ${data.plan.onModeration}` : "") +
        (data.plan.sendBy && !data.plan.passed ? `. Успеть отправить — до ${relativeDayLabel(data.plan.sendBy, now)}, 18:00.` : ".");
  const list = (items: Array<{ title: string; artist: string }>) => items.map((item) => `${item.artist} — ${item.title}`);
  const subject = `${data.brandName}: неделя ${range}`;
  const cabinet = `https://${data.host}/dashboard/partner`;

  const text = [
    `Сводка ${data.brandName} за неделю ${range}`,
    "",
    `Прослушивания: ${num(data.streams)}${change}`,
    `Начислено: ${rub(data.credited)}`,
    `Отправлено на модерацию: ${data.sent}`,
    `Принято: ${data.accepted.length}${data.accepted.length ? ` — ${list(data.accepted).join("; ")}` : ""}`,
    data.returned.length ? `Вернули на правки: ${list(data.returned).join("; ")}` : "",
    `Вышло: ${data.released.length}${data.released.length ? ` — ${list(data.released).join("; ")}` : ""}`,
    "",
    planLine,
    data.upcoming.length ? `\nВыходят на этой неделе:\n${data.upcoming.map((item) => `${dayMonth(item.date)}: ${item.artist} — ${item.title}`).join("\n")}` : "",
    "",
    `Кабинет: ${cabinet}`
  ]
    .filter((line) => line !== "")
    .join("\n");

  const accent = /^#[0-9a-f]{6}$/iu.test(data.accent) ? data.accent : "#7b61ff";
  const tile = (value: string, label: string) =>
    `<td width="50%" style="padding:6px;"><div style="background:#f6f4fd;border-radius:14px;padding:14px 16px;">` +
    `<div style="font-size:22px;font-weight:700;color:#1f2330;">${escapeHtml(value)}</div>` +
    `<div style="font-size:12.5px;color:#6b6880;margin-top:2px;">${escapeHtml(label)}</div></div></td>`;
  const section = (title: string, items: string[]) =>
    items.length === 0
      ? ""
      : `<p style="margin:20px 0 8px;font-size:13px;font-weight:700;color:#1f2330;">${escapeHtml(title)}</p>` +
        items.map((item) => `<p style="margin:0 0 6px;font-size:14px;line-height:1.5;color:#3b3f4e;">• ${escapeHtml(item)}</p>`).join("");

  const html =
    `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(subject)}</title></head>` +
    `<body style="margin:0;padding:0;background:#f3f1fb;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;">` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f1fb;padding:28px 12px;"><tr><td align="center">` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:22px;overflow:hidden;">` +
    `<tr><td style="background:${accent};padding:26px 28px;">` +
    `<div style="font-size:12px;font-weight:700;letter-spacing:2px;color:rgba(255,255,255,0.8);">НЕДЕЛЯ ЛЕЙБЛА</div>` +
    `<div style="font-size:26px;font-weight:700;color:#ffffff;margin-top:6px;">${escapeHtml(data.brandName)}</div>` +
    `<div style="font-size:14px;color:rgba(255,255,255,0.85);margin-top:4px;">${escapeHtml(range)}</div></td></tr>` +
    `<tr><td style="padding:20px 22px 8px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>` +
    tile(num(data.streams), `прослушиваний${change}`) +
    tile(rub(data.credited), "начислено за неделю") +
    `</tr><tr>` +
    tile(String(data.accepted.length), `${plural(data.accepted.length, "релиз принят", "релиза принято", "релизов принято")}`) +
    tile(String(data.released.length), `${plural(data.released.length, "релиз вышел", "релиза вышло", "релизов вышло")}`) +
    `</tr></table></td></tr>` +
    `<tr><td style="padding:4px 28px 8px;">` +
    `<div style="margin-top:8px;background:#f6f4fd;border-left:4px solid ${accent};border-radius:10px;padding:12px 14px;font-size:14px;line-height:1.5;color:#1f2330;">${escapeHtml(planLine)}</div>` +
    section("Приняты модерацией", list(data.accepted)) +
    section("Вернули на правки", list(data.returned)) +
    section("Вышли", list(data.released)) +
    section("Выходят на этой неделе", data.upcoming.map((item) => `${dayMonth(item.date)} — ${item.artist} — ${item.title}`)) +
    (data.sent ? `<p style="margin:16px 0 0;font-size:13px;color:#6b6880;">Отправлено на модерацию за неделю: ${data.sent}</p>` : "") +
    `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:24px 0 26px;"><tr><td style="border-radius:12px;background:${accent};">` +
    `<a href="${escapeHtml(cabinet)}" style="display:inline-block;padding:13px 24px;font-size:15px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:12px;">Открыть кабинет</a>` +
    `</td></tr></table></td></tr></table>` +
    `<p style="max-width:560px;margin:14px auto 0;font-size:12px;line-height:1.5;color:#8a8799;text-align:center;">` +
    `Сводка приходит по понедельникам партнёрам ICECREAMMUSIC. Отключить письма можно в профиле, в уведомлениях.</p>` +
    `</td></tr></table></body></html>`;

  return { subject, text, html };
}

const DIGEST_KEY = "partner_weekly_digest";

/** "2026-12-07": the Monday (Moscow) of the week `at` falls in. */
export function mondayOf(at: Date): string {
  const msk = new Date(at.getTime() + MSK_OFFSET_MS);
  const day = new Date(Date.UTC(msk.getUTCFullYear(), msk.getUTCMonth(), msk.getUTCDate()));
  const shift = (day.getUTCDay() + 6) % 7;
  return new Date(day.getTime() - shift * DAY_MS).toISOString().slice(0, 10);
}

export async function loadWeeklyDigestData(
  db: PrismaClient,
  partner: Pick<PartnerAccount, "id" | "userId" | "slug" | "brandName" | "accentColor">,
  now: Date = new Date()
): Promise<WeeklyDigestData> {
  const thisMonday = mondayOf(now);
  const end = new Date(Date.parse(`${thisMonday}T00:00:00Z`) - MSK_OFFSET_MS);
  const start = new Date(end.getTime() - 7 * DAY_MS);
  const weekStart = new Date(start.getTime() + MSK_OFFSET_MS).toISOString().slice(0, 10);
  const weekEnd = new Date(end.getTime() + MSK_OFFSET_MS - DAY_MS).toISOString().slice(0, 10);
  const nextWeekEnd = new Date(Date.parse(`${thisMonday}T00:00:00Z`) + 7 * DAY_MS).toISOString().slice(0, 10);
  const month = moscowMonth(now);
  const inWeek = (at: Date | null) => Boolean(at && at >= start && at < end);

  const [releases, overview, credited, accepted, pauses] = await Promise.all([
    loadReleases(db, partner.userId),
    getAnalyticsOverview(db, { user_id: partner.userId, days: 7 }).catch(() => null),
    db.royalty_transactions.aggregate({
      where: { user_id: partner.userId, reversed_at: null, created_at: { gte: start, lt: end } },
      _sum: { net_amount: true }
    }),
    countAcceptedPartnerReleases(db, partner.userId, month),
    readPartnerPlanPauses(db)
  ]);
  const deadline = planDeadline(month, now);
  const short = (release: PartnerRelease) => ({ title: release.title, artist: release.artist });

  return {
    brandName: partner.brandName,
    accent: partner.accentColor,
    host: partnerHostFor(partner.slug),
    weekStart,
    weekEnd,
    released: releases.filter((release) => release.status === "approved" && release.date >= weekStart && release.date <= weekEnd).map(short),
    accepted: releases.filter((release) => release.status === "approved" && inWeek(release.approvedAt)).map(short),
    returned: releases.filter((release) => release.status === "changes" && inWeek(release.changesRequestedAt)).map(short),
    sent: releases.filter((release) => inWeek(release.queuedAt)).length,
    streams: overview?.totalStreams ?? 0,
    streamsChangePercent: overview?.streamsChangePercent ?? null,
    credited: Math.round(Number(credited._sum.net_amount ?? 0) * 100) / 100,
    plan: {
      month,
      accepted,
      minimum: PARTNER_MONTHLY_MINIMUM,
      onModeration: releases.filter((release) => release.status === "moderation").length,
      paused: pauses.includes(month),
      sendBy: deadline.sendBy,
      passed: deadline.passed
    },
    upcoming: releases
      .filter((release) => release.status === "approved" && release.date >= thisMonday && release.date < nextWeekEnd)
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((release) => ({ title: release.title, artist: release.artist, date: release.date }))
  };
}

/** Mondays only; each partner once per week, remembered in platform_settings across restarts. */
export async function runPartnerWeeklyDigest(db: PrismaClient, now: Date = new Date()) {
  const msk = new Date(now.getTime() + MSK_OFFSET_MS);
  if (msk.getUTCDay() !== 1) return { skipped: "not monday" as const, sent: 0 };
  const week = mondayOf(now);
  await loadModerationCalendar(db).catch(() => null);
  const row = await db.platform_settings.findUnique({ where: { key: DIGEST_KEY }, select: { value_json: true } }).catch(() => null);
  const stored = (row?.value_json ?? {}) as { week?: string; sent?: string[] };
  const done = new Set(stored.week === week ? stored.sent ?? [] : []);
  let sent = 0;
  for (const partner of await listActivePartners(db)) {
    if (done.has(partner.id)) continue;
    done.add(partner.id);
    try {
      const [user, settings] = await Promise.all([
        db.user.findUnique({ where: { id: partner.userId }, select: { email: true } }),
        readNotificationSettings(db, partner.userId).catch(() => ({ email: true }))
      ]);
      if (!settings.email || !canReceiveAccountEmail(user?.email)) continue;
      const letter = buildWeeklyDigestEmail(await loadWeeklyDigestData(db, partner, now), now);
      if (await sendPreparedUserEmail({ to: user?.email, ...letter })) sent += 1;
    } catch (error) {
      console.error("[partner-digest] failed for", partner.id, error);
    }
  }
  const value = { week, sent: [...done] } as Prisma.InputJsonValue;
  await db.platform_settings.upsert({
    where: { key: DIGEST_KEY },
    create: { id: globalThis.crypto.randomUUID(), key: DIGEST_KEY, value_json: value },
    update: { value_json: value }
  });
  return { week, sent };
}
