import { randomBytes, randomInt } from "node:crypto";

import type { Prisma, PrismaClient } from "@prisma/client";

import { grantAiTokensAsGift } from "@/lib/ai-token-service";
import {
  demoActivate,
  demoAdminReissue,
  demoAdminSetDone,
  demoAdminStats,
  demoClaim,
  demoOverview,
  demoSpin,
  isLuckyWheelDemo
} from "@/lib/lucky-wheel-demo";
import {
  LUCKY_WHEEL_BASE_FREEZES,
  LUCKY_WHEEL_LADDER,
  LUCKY_WHEEL_LIMITED,
  LUCKY_WHEEL_SECTORS,
  formatWheelDay,
  listDays,
  luckyWheelGiftReminder,
  luckyWheelNeedsContract,
  luckyWheelPending,
  luckyWheelPendingText,
  luckyWheelSector,
  luckyWheelStreaks,
  moscowDay,
  moscowHour,
  type LuckyWheelGift,
  type LuckyWheelOverview,
  type LuckyWheelSector,
  type LuckyWheelSpinResult
} from "@/lib/lucky-wheel-shared";
import { deliverUserNotificationSafely } from "@/lib/notification-delivery-service";
import { grantLadderMonth, readReferralContractState } from "@/lib/referrals";
import { getPartnerPlatformMember } from "@/lib/partner-platform";
import { openSupportTicketFromTeam } from "@/lib/support-service";

type Db = PrismaClient | Prisma.TransactionClient;

export class LuckyWheelError extends Error {}

function demoWrap<T>(run: () => T): T {
  try {
    return run();
  } catch (error) {
    throw new LuckyWheelError(error instanceof Error ? error.message : "Ошибка демо");
  }
}

export interface LuckyWheelSettings {
  enabled: boolean;
  startsOn: string;
  endsOn: string;
  prizesExpireOn: string;
  tokenBudget: number;
  /** Campaign-wide limit per limited prize (release, repost, lyrics, cartoon). */
  prizeLimits: Record<string, number>;
}

function defaultLimits(): Record<string, number> {
  return Object.fromEntries(LUCKY_WHEEL_LIMITED.map((sector) => [sector.prize, sector.defaultLimit ?? 0]));
}

const DEFAULT_SETTINGS: LuckyWheelSettings = {
  enabled: false,
  startsOn: "2026-12-10",
  endsOn: "2026-12-25",
  prizesExpireOn: "2027-01-31",
  tokenBudget: 30000,
  prizeLimits: defaultLimits()
};

const isoDay = (value: Date | string) => (typeof value === "string" ? value.slice(0, 10) : value.toISOString().slice(0, 10));

export async function getLuckyWheelSettings(db: Db): Promise<LuckyWheelSettings> {
  if (isLuckyWheelDemo()) return { ...DEFAULT_SETTINGS, enabled: true };
  const rows = await db.$queryRaw<Array<{
    enabled: boolean;
    starts_on: Date;
    ends_on: Date;
    prizes_expire_on: Date;
    token_budget: number;
    prize_limits: Record<string, unknown> | null;
  }>>`SELECT enabled, starts_on, ends_on, prizes_expire_on, token_budget, prize_limits
      FROM icecream.lucky_wheel_settings WHERE id = 1`;
  const row = rows[0];
  if (!row) return DEFAULT_SETTINGS;
  return {
    enabled: row.enabled,
    startsOn: isoDay(row.starts_on),
    endsOn: isoDay(row.ends_on),
    prizesExpireOn: isoDay(row.prizes_expire_on),
    tokenBudget: Number(row.token_budget),
    prizeLimits: Object.fromEntries(
      LUCKY_WHEEL_LIMITED.map((sector) => {
        const stored = Number(row.prize_limits?.[sector.prize]);
        return [sector.prize, Number.isFinite(stored) && stored >= 0 ? stored : sector.defaultLimit ?? 0];
      })
    )
  };
}

export async function updateLuckyWheelSettings(db: Db, input: LuckyWheelSettings): Promise<void> {
  if (isLuckyWheelDemo()) throw new LuckyWheelError("В демо-режиме настройки не сохраняются.");
  await db.$executeRaw`
    INSERT INTO icecream.lucky_wheel_settings
      (id, enabled, starts_on, ends_on, prizes_expire_on, token_budget, prize_limits, updated_at)
    VALUES (1, ${input.enabled}, ${input.startsOn}::date, ${input.endsOn}::date, ${input.prizesExpireOn}::date,
      ${input.tokenBudget}, ${JSON.stringify(input.prizeLimits)}::jsonb, now())
    ON CONFLICT (id) DO UPDATE SET enabled = EXCLUDED.enabled, starts_on = EXCLUDED.starts_on,
      ends_on = EXCLUDED.ends_on, prizes_expire_on = EXCLUDED.prizes_expire_on, token_budget = EXCLUDED.token_budget,
      prize_limits = EXCLUDED.prize_limits, updated_at = now()`;
}

function isActive(settings: LuckyWheelSettings, today: string): boolean {
  return settings.enabled && today >= settings.startsOn && today <= settings.endsOn;
}

async function isVerified(db: Db, userId: string): Promise<boolean> {
  return (await readReferralContractState(db as PrismaClient, userId).catch(() => "none")) === "approved";
}

async function tokensGiven(db: Db): Promise<number> {
  const rows = await db.$queryRaw<Array<{ total: bigint | number | null }>>`
    SELECT (SELECT COALESCE(SUM(tokens), 0) FROM icecream.lucky_wheel_spins)
         + (SELECT COALESCE(SUM(tokens), 0) FROM icecream.lucky_wheel_ladder) AS total`;
  return Number(rows[0]?.total ?? 0);
}

async function limitedGiven(db: Db): Promise<Map<string, number>> {
  const rows = await db.$queryRaw<Array<{ prize: string; n: bigint }>>`
    SELECT prize, COUNT(*) AS n FROM icecream.lucky_wheel_spins GROUP BY prize`;
  return new Map(rows.map((row) => [row.prize, Number(row.n)]));
}

/** A personal one-time code that pays for one release, extras included. */
async function createReleaseCode(db: Db, userId: string, settings: LuckyWheelSettings, note: string): Promise<{ id: string; code: string }> {
  const code = `NY${randomBytes(5).toString("hex").toUpperCase()}`;
  const created = await db.partner_codes.create({
    data: {
      code,
      label: "Новогодняя рулетка",
      active: true,
      coversReleasePayment: true,
      maxUses: 1,
      // Valid through the last day in Moscow.
      expiresAt: new Date(`${settings.prizesExpireOn}T20:59:59Z`),
      allowedUserId: userId,
      notes: note
    },
    select: { id: true, code: true }
  });
  return created;
}

async function grantTokens(db: Db, userId: string, amount: number, description: string) {
  if (amount <= 0) return;
  await grantAiTokensAsGift({
    prisma: db as unknown as Parameters<typeof grantAiTokensAsGift>[0]["prisma"],
    userId,
    amount,
    description,
    metadata: { source: "lucky_wheel" }
  });
}

interface UserRows {
  spins: Array<{
    id: string;
    day: string;
    kind: string;
    prize: string;
    tokens: number;
    code: string | null;
    used: number | null;
    done_at: Date | null;
    created_at: Date;
  }>;
  ladder: Array<{
    step: number;
    prize: string;
    tokens: number;
    code: string | null;
    used: number | null;
    done_at: Date | null;
    created_at: Date;
  }>;
  remindersOff: boolean;
}

async function readUserRows(db: Db, userId: string): Promise<UserRows> {
  const spins = await db.$queryRaw<UserRows["spins"]>`
    SELECT s.id, to_char(s.day, 'YYYY-MM-DD') AS day, s.kind, s.prize, s.tokens, c.code, c."usedCount" AS used, s.done_at, s.created_at
    FROM icecream.lucky_wheel_spins s
    LEFT JOIN icecream.partner_codes c ON c.id = s.partner_code_id
    WHERE s.user_id = ${userId}::uuid ORDER BY s.day`;
  const ladder = await db.$queryRaw<UserRows["ladder"]>`
    SELECT l.step, l.prize, l.tokens, c.code, c."usedCount" AS used, l.done_at, l.created_at
    FROM icecream.lucky_wheel_ladder l
    LEFT JOIN icecream.partner_codes c ON c.id = l.partner_code_id
    WHERE l.user_id = ${userId}::uuid ORDER BY l.step`;
  const reminders = await db.$queryRaw<Array<{ off: boolean }>>`
    SELECT off FROM icecream.lucky_wheel_reminders WHERE user_id = ${userId}::uuid`;
  return { spins, ladder, remindersOff: Boolean(reminders[0]?.off) };
}

function countFreezesLeft(spins: UserRows["spins"]): number {
  const won = spins.filter((row) => row.prize === "freeze").length;
  const used = spins.filter((row) => row.kind === "saved").length;
  return Math.max(0, LUCKY_WHEEL_BASE_FREEZES + won - used);
}

function streaksOf(settings: LuckyWheelSettings, spins: UserRows["spins"], today: string) {
  return luckyWheelStreaks(listDays(settings.startsOn, settings.endsOn), new Set(spins.map((row) => row.day)), today);
}

export async function getLuckyWheelOverview(db: PrismaClient, userId: string, now = new Date()): Promise<LuckyWheelOverview> {
  if (isLuckyWheelDemo()) return demoOverview(userId);
  const settings = await getLuckyWheelSettings(db);
  const today = moscowDay(now);
  const [rows, verified] = await Promise.all([readUserRows(db, userId), isVerified(db, userId)]);
  const byDay = new Map(rows.spins.map((row) => [row.day, row]));
  const { streak, bestStreak } = streaksOf(settings, rows.spins, today);
  const takenSteps = new Set(rows.ladder.map((row) => row.step));

  const gifts: LuckyWheelGift[] = [
    ...rows.spins.map((row) => {
      const sector = luckyWheelSector(row.prize);
      return {
        id: row.id,
        source: "spin" as const,
        kind: sector?.kind ?? "tokens",
        prize: row.prize,
        label: sector?.label ?? row.prize,
        tokens: row.tokens,
        code: row.code,
        codeUsed: Number(row.used ?? 0) > 0,
        doneAt: row.done_at ? row.done_at.toISOString() : null,
        createdAt: row.created_at.toISOString()
      };
    }),
    ...rows.ladder.map((row) => {
      const step = LUCKY_WHEEL_LADDER.find((item) => item.days === row.step);
      return {
        id: `ladder:${row.step}`,
        source: "ladder" as const,
        kind: step?.kind ?? "tokens",
        prize: row.prize,
        label: step?.label ?? row.prize,
        tokens: row.tokens,
        code: row.code,
        codeUsed: Number(row.used ?? 0) > 0,
        doneAt: row.done_at ? row.done_at.toISOString() : null,
        createdAt: row.created_at.toISOString()
      };
    })
  ].sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return {
    enabled: settings.enabled,
    active: isActive(settings, today),
    startsOn: settings.startsOn,
    endsOn: settings.endsOn,
    prizesExpireOn: settings.prizesExpireOn,
    today,
    spunToday: byDay.has(today),
    streak,
    bestStreak,
    freezesLeft: countFreezesLeft(rows.spins),
    verified,
    remindersOff: rows.remindersOff,
    days: listDays(settings.startsOn, settings.endsOn).map((day) => {
      const row = byDay.get(day);
      if (row) return { day, state: row.kind === "saved" ? "saved" : "spin", prize: row.prize };
      if (day === today) return { day, state: "today", prize: null };
      return { day, state: day < today ? "missed" : "future", prize: null };
    }),
    ladder: LUCKY_WHEEL_LADDER.map((step) => ({
      ...step,
      state: takenSteps.has(step.days) ? "taken" : bestStreak >= step.days ? "ready" : "locked"
    })),
    gifts
  };
}

function pickSector(sectors: LuckyWheelSector[]): LuckyWheelSector {
  // Weights have up to two decimal places; scale to integers for randomInt.
  const scaled = sectors.map((sector) => Math.round(sector.weight * 100));
  let roll = randomInt(scaled.reduce((sum, weight) => sum + weight, 0));
  for (let index = 0; index < sectors.length; index += 1) {
    roll -= scaled[index];
    if (roll < 0) return sectors[index];
  }
  return sectors[0];
}

/** Today's spin, or — with `missedDay` — a spin for a missed day that spends a freeze and keeps the streak. */
export async function spinLuckyWheel(
  prisma: PrismaClient,
  userId: string,
  missedDay: string | null = null,
  now = new Date()
): Promise<LuckyWheelSpinResult> {
  const result = await spinOnce(prisma, userId, missedDay, now);
  if (result.prize === "cartoon" && !isLuckyWheelDemo()) {
    // Our team writes first: the artist does not have to find support on their own.
    await openSupportTicketFromTeam({
      prisma,
      userId,
      subject: "🎬 Мультик из новогодней рулетки",
      body:
        "Добрый день! Поздравляем — в новогодней рулетке вам выпал мультик с вашим треком и персонажем 🎉\n\n" +
        "Где вам будет удобно связаться, чтобы мы сделали его вместе с вами? Напишите здесь Telegram, VK или другой удобный способ, " +
        "а также какой трек взять.",
      adminNote: "Рулетка: артисту выпал мультик. Связаться и договориться о треке и персонаже."
    }).catch((error) => console.error("[lucky-wheel] cartoon support ticket failed", { userId, error }));
  }
  return result;
}

async function spinOnce(
  prisma: PrismaClient,
  userId: string,
  missedDay: string | null,
  now: Date
): Promise<LuckyWheelSpinResult> {
  if (isLuckyWheelDemo()) return demoWrap(() => demoSpin(userId, missedDay));
  const settings = await getLuckyWheelSettings(prisma);
  const today = moscowDay(now);
  if (!isActive(settings, today)) throw new LuckyWheelError("Рулетка сейчас не работает.");
  if (missedDay !== null && (!/^\d{4}-\d{2}-\d{2}$/u.test(missedDay) || missedDay < settings.startsOn || missedDay >= today)) {
    throw new LuckyWheelError("Заморозкой можно спасти только пропущенный день акции.");
  }
  const day = missedDay ?? today;
  const verified = await isVerified(prisma, userId);

  return prisma.$transaction(async (tx) => {
    // One spin at a time across the site: keeps the jackpot and token limits exact.
    await tx.$queryRaw`SELECT 1 AS locked FROM (SELECT pg_advisory_xact_lock(hashtext('lucky-wheel'))) AS lock`;
    const rows = await readUserRows(tx, userId);
    if (rows.spins.some((row) => row.day === day)) {
      throw new LuckyWheelError(missedDay ? "Этот день уже засчитан." : "Сегодня ты уже крутил рулетку. Возвращайся завтра!");
    }
    if (missedDay && countFreezesLeft(rows.spins) <= 0) throw new LuckyWheelError("Заморозок нет — их можно выиграть на колесе.");

    const budgetLeft = settings.tokenBudget - (await tokensGiven(tx));
    const given = await limitedGiven(tx);
    const allowed = LUCKY_WHEEL_SECTORS.filter((sector) => {
      if (luckyWheelNeedsContract(sector.kind) && !verified) return false;
      if (sector.defaultLimit !== undefined && (given.get(sector.prize) ?? 0) >= (settings.prizeLimits[sector.prize] ?? 0)) return false;
      if (sector.tokens > 0) return sector.tokens <= budgetLeft;
      return true;
    });
    if (allowed.length === 0) throw new LuckyWheelError("Подарки в рулетке закончились. Спасибо, что играл!");
    const sector = pickSector(allowed);

    let code: { id: string; code: string } | null = null;
    if (sector.kind === "code") code = await createReleaseCode(tx, userId, settings, `Рулетка ${day}`);

    await tx.$executeRaw`
      INSERT INTO icecream.lucky_wheel_spins (user_id, day, kind, prize, tokens, partner_code_id)
      VALUES (${userId}::uuid, ${day}::date, ${missedDay ? "saved" : "spin"}, ${sector.prize}, ${sector.tokens}, ${code?.id ?? null}::uuid)`;
    await grantTokens(tx, userId, sector.tokens, `Новогодняя рулетка, ${day}`);

    return { prize: sector.prize, label: sector.label, tokens: sector.tokens, code: code?.code ?? null, note: sector.note };
  });
}

export async function claimLuckyWheelStep(prisma: PrismaClient, userId: string, days: number): Promise<{ label: string; code: string | null }> {
  if (isLuckyWheelDemo()) return demoWrap(() => demoClaim(userId, days));
  const step = LUCKY_WHEEL_LADDER.find((item) => item.days === days);
  if (!step) throw new LuckyWheelError("Такой награды нет.");
  const settings = await getLuckyWheelSettings(prisma);
  const today = moscowDay();
  // Earned rewards stay available after the campaign, even with the wheel switched off, until the gifts expire.
  if (!settings.enabled && today <= settings.endsOn) throw new LuckyWheelError("Рулетка сейчас не работает.");
  if (today > settings.prizesExpireOn) throw new LuckyWheelError("Срок подарков истёк.");
  if (luckyWheelNeedsContract(step.kind) && !(await isVerified(prisma, userId))) {
    throw new LuckyWheelError("Этот подарок выдаётся после подписания договора. Пройди верификацию — и забирай.");
  }

  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 AS locked FROM (SELECT pg_advisory_xact_lock(hashtext(${`lucky-wheel:${userId}`}))) AS lock`;
    const rows = await readUserRows(tx, userId);
    if (rows.ladder.some((row) => row.step === days)) throw new LuckyWheelError("Эта награда уже получена.");
    const { bestStreak } = streaksOf(settings, rows.spins, moscowDay());
    if (bestStreak < days) throw new LuckyWheelError(`Нужно ${days} дней подряд, у тебя пока ${bestStreak}.`);

    const code = step.kind === "code" ? await createReleaseCode(tx, userId, settings, `Рулетка: ${days} дней`) : null;
    await tx.$executeRaw`
      INSERT INTO icecream.lucky_wheel_ladder (user_id, step, prize, tokens, partner_code_id)
      VALUES (${userId}::uuid, ${days}, ${step.prize}, ${step.tokens}, ${code?.id ?? null}::uuid)`;
    await grantTokens(tx, userId, step.tokens, `Новогодняя рулетка: ${days} дней`);
    return { label: step.label, code: code?.code ?? null };
  });
}

/** "Активировать": switches on a won plan month, on top of whatever plan the artist has. */
/** `byAdmin`: switched on from the admin page for the artist; no contract or date check. */
export async function activateLuckyWheelMonth(
  prisma: PrismaClient,
  userId: string,
  giftId: string,
  options: { byAdmin?: boolean; now?: Date } = {}
): Promise<{ label: string }> {
  if (isLuckyWheelDemo()) return demoWrap(() => demoActivate(userId, giftId));
  if (!options.byAdmin) {
    const settings = await getLuckyWheelSettings(prisma);
    if (moscowDay(options.now ?? new Date()) > settings.prizesExpireOn) throw new LuckyWheelError("Срок подарков истёк.");
    if (!(await isVerified(prisma, userId))) throw new LuckyWheelError("Месяц подписки включается после подписания договора.");
  }

  const ladderStep = giftId.startsWith("ladder:") ? Number(giftId.slice(7)) : null;
  if (ladderStep === null && !/^[0-9a-f-]{36}$/iu.test(giftId)) throw new LuckyWheelError("Подарок не найден.");
  // Taken first, so two clicks cannot switch on two months.
  const claimed =
    ladderStep !== null
      ? await prisma.$queryRaw<Array<{ prize: string }>>`
          UPDATE icecream.lucky_wheel_ladder SET done_at = now()
          WHERE user_id = ${userId}::uuid AND step = ${ladderStep} AND done_at IS NULL RETURNING prize`
      : await prisma.$queryRaw<Array<{ prize: string }>>`
          UPDATE icecream.lucky_wheel_spins SET done_at = now()
          WHERE id = ${giftId}::uuid AND user_id = ${userId}::uuid AND done_at IS NULL RETURNING prize`;
  const prize = claimed[0]?.prize;
  const sector = prize ? luckyWheelSector(prize) : undefined;
  const plan = sector?.plan ?? LUCKY_WHEEL_LADDER.find((step) => step.prize === prize)?.plan;
  if (!prize || !plan) throw new LuckyWheelError("Этот месяц уже включён или подарок не найден.");

  try {
    await grantLadderMonth(prisma, userId, plan);
  } catch (error) {
    if (ladderStep !== null) {
      await prisma.$executeRaw`UPDATE icecream.lucky_wheel_ladder SET done_at = NULL WHERE user_id = ${userId}::uuid AND step = ${ladderStep}`;
    } else {
      await prisma.$executeRaw`UPDATE icecream.lucky_wheel_spins SET done_at = NULL WHERE id = ${giftId}::uuid`;
    }
    throw error;
  }
  return { label: sector?.label ?? `${plan} на месяц` };
}

export async function setLuckyWheelReminders(db: Db, userId: string, off: boolean): Promise<void> {
  if (isLuckyWheelDemo()) return;
  await db.$executeRaw`
    INSERT INTO icecream.lucky_wheel_reminders (user_id, off) VALUES (${userId}::uuid, ${off})
    ON CONFLICT (user_id) DO UPDATE SET off = EXCLUDED.off`;
}

/**
 * Daytime in Moscow (12:00–21:00). During the campaign: one reminder a day to artists who already
 * play and have not spun today. After it: two reminders about gifts not used yet.
 */
export async function runLuckyWheelReminders(prisma: PrismaClient, now = new Date()): Promise<number> {
  if (isLuckyWheelDemo()) return 0;
  const settings = await getLuckyWheelSettings(prisma).catch(() => null);
  const today = moscowDay(now);
  if (!settings || moscowHour(now) < 12 || moscowHour(now) >= 21) return 0;
  if (!isActive(settings, today)) return sendGiftReminders(prisma, settings, now);

  const users = await prisma.$queryRaw<Array<{ user_id: string }>>`
    SELECT s.user_id
    FROM icecream.lucky_wheel_spins s
    LEFT JOIN icecream.lucky_wheel_reminders r ON r.user_id = s.user_id
    WHERE s.day >= ${settings.startsOn}::date
      AND COALESCE(r.off, false) = false
      AND (r.last_sent_day IS NULL OR r.last_sent_day < ${today}::date)
    GROUP BY s.user_id
    HAVING bool_and(s.day <> ${today}::date)
    LIMIT 300`;

  for (const user of users) {
    await prisma.$executeRaw`
      INSERT INTO icecream.lucky_wheel_reminders (user_id, last_sent_day) VALUES (${user.user_id}::uuid, ${today}::date)
      ON CONFLICT (user_id) DO UPDATE SET last_sent_day = EXCLUDED.last_sent_day`;
    await deliverUserNotificationSafely(prisma, {
      id: `lucky-wheel-${today}-${user.user_id}`,
      userId: user.user_id,
      kind: "account_lucky_wheel",
      title: "🎄 Рулетка ждёт",
      message: "Сегодняшний спин ещё не сделан — крути, чтобы серия дней не сгорела.",
      href: "/dashboard/lucky-wheel",
      sendEmail: false,
      sendPush: true
    });
  }
  return users.length;
}

/** Letters per run (every 10 minutes): the site's mail service takes 100 an hour for everything. */
const GIFT_REMINDERS_PER_RUN = 8;

async function sendGiftReminders(prisma: PrismaClient, settings: LuckyWheelSettings, now: Date): Promise<number> {
  const due = luckyWheelGiftReminder(settings, moscowDay(now));
  if (!due) return 0;

  // last_sent_day tells who already had this reminder: the daily ones stop with the campaign.
  const users = await prisma.$queryRaw<Array<{ user_id: string }>>`
    SELECT s.user_id
    FROM icecream.lucky_wheel_spins s
    LEFT JOIN icecream.lucky_wheel_reminders r ON r.user_id = s.user_id
    WHERE COALESCE(r.off, false) = false
      AND (r.last_sent_day IS NULL OR r.last_sent_day < ${due.since}::date)
    GROUP BY s.user_id
    ORDER BY s.user_id`;

  let sent = 0;
  for (const { user_id: userId } of users) {
    if (sent >= GIFT_REMINDERS_PER_RUN) break;
    // An artist of a label platform does not see the wheel or its gifts.
    if (await getPartnerPlatformMember(prisma, userId)) continue;
    const pending = luckyWheelPending(await getLuckyWheelOverview(prisma, userId, now));
    if (pending.length === 0) continue;

    // Claimed in one statement, so two runs at once cannot send it twice.
    const claimed = await prisma.$queryRaw<Array<{ user_id: string }>>`
      INSERT INTO icecream.lucky_wheel_reminders AS r (user_id, last_sent_day) VALUES (${userId}::uuid, ${moscowDay(now)}::date)
      ON CONFLICT (user_id) DO UPDATE SET last_sent_day = EXCLUDED.last_sent_day
      WHERE r.last_sent_day IS NULL OR r.last_sent_day < ${due.since}::date
      RETURNING r.user_id`;
    if (claimed.length === 0) continue;

    const gifts = luckyWheelPendingText(pending);
    const until = formatWheelDay(settings.prizesExpireOn);
    await deliverUserNotificationSafely(prisma, {
      id: `lucky-wheel-gifts-${due.stage}-${settings.endsOn}-${userId}`,
      userId,
      kind: "account_lucky_wheel",
      title: due.stage === "ended" ? "🎁 У вас остались подарки с рулетки" : "⏳ Подарки с рулетки скоро сгорят",
      message:
        due.stage === "ended"
          ? `Рулетка закончилась, а подарки ждут: ${gifts}. Использовать их можно до ${until} включительно.`
          : `Не использовано: ${gifts}. Подарки действуют до ${until} включительно, потом пропадут.`,
      href: "/dashboard/lucky-wheel",
      emailCta: true
    });
    sent += 1;
  }
  return sent;
}

export interface LuckyWheelAdminWin {
  /** The gift id the artist sees: the spin id, or "ladder:<days>". */
  giftId: string;
  userId: string;
  email: string | null;
  name: string | null;
  source: "spin" | "ladder";
  kind: string;
  prize: string;
  label: string;
  day: string;
  tokens: number;
  code: string | null;
  codeUsed: boolean;
  codeActive: boolean;
  doneAt: string | null;
}

export interface LuckyWheelAdminStats {
  settings: LuckyWheelSettings;
  participants: number;
  spins: number;
  tokensGiven: number;
  byPrize: Array<{ prize: string; count: number }>;
  ladder: Array<{ step: number; count: number }>;
  given: Record<string, number>;
  /** Every prize won (freezes aside), newest first, for checking and fixing by hand. */
  wins: LuckyWheelAdminWin[];
  codesUsed: number;
  codesTotal: number;
}

type WinRow = {
  gift_id: string;
  user_id: string;
  email: string | null;
  name: string | null;
  source: "spin" | "ladder";
  prize: string;
  step: number | null;
  day: string;
  tokens: number;
  code: string | null;
  used: number | null;
  active: boolean | null;
  done_at: Date | null;
};

function mapWin(row: WinRow): LuckyWheelAdminWin {
  const step = row.step !== null ? LUCKY_WHEEL_LADDER.find((item) => item.days === Number(row.step)) : undefined;
  const sector = luckyWheelSector(row.prize);
  return {
    giftId: row.gift_id,
    userId: row.user_id,
    email: row.email,
    name: row.name,
    source: row.source,
    kind: step?.kind ?? sector?.kind ?? "tokens",
    prize: row.prize,
    label: step ? `${step.label} (за ${step.days} дн. подряд)` : sector?.label ?? row.prize,
    day: row.day,
    tokens: Number(row.tokens),
    code: row.code,
    codeUsed: Number(row.used ?? 0) > 0,
    codeActive: row.active !== false,
    doneAt: row.done_at ? row.done_at.toISOString() : null
  };
}

export async function getLuckyWheelAdminStats(prisma: PrismaClient): Promise<LuckyWheelAdminStats> {
  if (isLuckyWheelDemo()) return demoAdminStats(await getLuckyWheelSettings(prisma).catch(() => DEFAULT_SETTINGS));
  const settings = await getLuckyWheelSettings(prisma);
  const [totals, byPrize, ladder, wins, codes, given] = await Promise.all([
    prisma.$queryRaw<Array<{ participants: bigint; spins: bigint }>>`
      SELECT COUNT(DISTINCT user_id) AS participants,
             COUNT(*) AS spins
      FROM icecream.lucky_wheel_spins`,
    prisma.$queryRaw<Array<{ prize: string; n: bigint }>>`
      SELECT prize, COUNT(*) AS n FROM icecream.lucky_wheel_spins GROUP BY prize ORDER BY n DESC`,
    prisma.$queryRaw<Array<{ step: number; n: bigint }>>`
      SELECT step, COUNT(*) AS n FROM icecream.lucky_wheel_ladder GROUP BY step ORDER BY step`,
    prisma.$queryRaw<WinRow[]>`
      SELECT * FROM (
        SELECT s.id::text AS gift_id, s.user_id::text AS user_id, u.email, u.name, 'spin' AS source, s.prize,
               NULL::int AS step, to_char(s.day, 'YYYY-MM-DD') AS day, s.tokens, c.code, c."usedCount" AS used,
               c.active, s.done_at, s.created_at
        FROM icecream.lucky_wheel_spins s
        JOIN icecream."user" u ON u.id = s.user_id
        LEFT JOIN icecream.partner_codes c ON c.id = s.partner_code_id
        WHERE s.prize <> 'freeze'
        UNION ALL
        SELECT 'ladder:' || l.step AS gift_id, l.user_id::text, u.email, u.name, 'ladder', l.prize,
               l.step, to_char(l.created_at AT TIME ZONE 'Europe/Moscow', 'YYYY-MM-DD'), l.tokens, c.code,
               c."usedCount", c.active, l.done_at, l.created_at
        FROM icecream.lucky_wheel_ladder l
        JOIN icecream."user" u ON u.id = l.user_id
        LEFT JOIN icecream.partner_codes c ON c.id = l.partner_code_id
      ) wins ORDER BY created_at DESC LIMIT 2000`,
    prisma.$queryRaw<Array<{ total: bigint; used: bigint }>>`
      SELECT COUNT(*) AS total, COUNT(*) FILTER (WHERE "usedCount" > 0) AS used
      FROM icecream.partner_codes WHERE label = 'Новогодняя рулетка'`,
    tokensGiven(prisma)
  ]);
  return {
    settings,
    participants: Number(totals[0]?.participants ?? 0),
    spins: Number(totals[0]?.spins ?? 0),
    tokensGiven: given,
    byPrize: byPrize.map((row) => ({ prize: row.prize, count: Number(row.n) })),
    given: Object.fromEntries(byPrize.map((row) => [row.prize, Number(row.n)])),
    ladder: ladder.map((row) => ({ step: Number(row.step), count: Number(row.n) })),
    wins: wins.map(mapWin),
    codesUsed: Number(codes[0]?.used ?? 0),
    codesTotal: Number(codes[0]?.total ?? 0)
  };
}

/** The admin marks a hand-made prize (the cartoon) as done, or undoes the mark. */
export async function setLuckyWheelPrizeFulfilled(db: Db, spinId: string, done: boolean): Promise<void> {
  if (isLuckyWheelDemo()) return demoWrap(() => demoAdminSetDone(spinId, done));
  await db.$executeRaw`
    UPDATE icecream.lucky_wheel_spins SET done_at = ${done ? new Date() : null}
    WHERE id = ${spinId}::uuid`;
}

/** Admin: a new free-release code in place of a lost or broken one. The old code stops working. */
export async function reissueLuckyWheelCode(prisma: PrismaClient, userId: string, giftId: string): Promise<{ code: string }> {
  if (isLuckyWheelDemo()) return demoWrap(() => demoAdminReissue(userId, giftId));
  const settings = await getLuckyWheelSettings(prisma);
  const ladderStep = giftId.startsWith("ladder:") ? Number(giftId.slice(7)) : null;
  return prisma.$transaction(async (tx) => {
    const rows =
      ladderStep !== null
        ? await tx.$queryRaw<Array<{ partner_code_id: string | null; prize: string }>>`
            SELECT partner_code_id, prize FROM icecream.lucky_wheel_ladder
            WHERE user_id = ${userId}::uuid AND step = ${ladderStep} FOR UPDATE`
        : await tx.$queryRaw<Array<{ partner_code_id: string | null; prize: string }>>`
            SELECT partner_code_id, prize FROM icecream.lucky_wheel_spins
            WHERE id = ${giftId}::uuid AND user_id = ${userId}::uuid FOR UPDATE`;
    const row = rows[0];
    if (!row || row.prize !== "release") throw new LuckyWheelError("Это не бесплатный релиз.");
    if (row.partner_code_id) {
      const old = await tx.partner_codes.findUnique({ where: { id: row.partner_code_id }, select: { usedCount: true } });
      if (old && old.usedCount > 0) throw new LuckyWheelError("Старый код уже использован — релиз оплачен им.");
      await tx.partner_codes.update({ where: { id: row.partner_code_id }, data: { active: false } });
    }
    const created = await createReleaseCode(tx, userId, settings, `Рулетка: перевыпуск ${giftId}`);
    if (ladderStep !== null) {
      await tx.$executeRaw`UPDATE icecream.lucky_wheel_ladder SET partner_code_id = ${created.id}::uuid
        WHERE user_id = ${userId}::uuid AND step = ${ladderStep}`;
    } else {
      await tx.$executeRaw`UPDATE icecream.lucky_wheel_spins SET partner_code_id = ${created.id}::uuid WHERE id = ${giftId}::uuid`;
    }
    return { code: created.code };
  });
}
