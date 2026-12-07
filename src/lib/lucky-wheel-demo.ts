import { randomInt, randomUUID } from "node:crypto";

import {
  LUCKY_WHEEL_BASE_FREEZES,
  LUCKY_WHEEL_LADDER,
  LUCKY_WHEEL_SECTORS,
  listDays,
  luckyWheelStreaks,
  type LuckyWheelGift,
  type LuckyWheelOverview,
  type LuckyWheelSpinResult
} from "@/lib/lucky-wheel-shared";
import type { LuckyWheelAdminStats, LuckyWheelSettings } from "@/lib/lucky-wheel";

/** Local demo: LUCKY_WHEEL_DEMO=1 outside production. Nothing is written to the database (the
 * local one is production) — state lives in memory. Reopening the cabinet after a spin is the
 * next day; add ?skip=1 to the cabinet address to skip a day and try a freeze. */
export function isLuckyWheelDemo(): boolean {
  return process.env.LUCKY_WHEEL_DEMO === "1" && process.env.NODE_ENV !== "production";
}

const STARTS_ON = "2026-12-10";
const ENDS_ON = "2026-12-25";
const DAYS = listDays(STARTS_ON, ENDS_ON);

interface DemoState {
  spins: Map<string, { prize: string; saved: boolean }>;
  ladder: Set<number>;
  gifts: LuckyWheelGift[];
  dayIndex: number;
}

const states = new Map<string, DemoState>();

function state(userId: string): DemoState {
  let current = states.get(userId);
  if (!current) {
    current = { spins: new Map(), ladder: new Set(), gifts: [], dayIndex: 0 };
    states.set(userId, current);
  }
  return current;
}

function today(current: DemoState): string {
  return DAYS[Math.min(current.dayIndex, DAYS.length - 1)];
}

function freezesLeft(current: DemoState): number {
  const spins = [...current.spins.values()];
  return Math.max(0, LUCKY_WHEEL_BASE_FREEZES + spins.filter((spin) => spin.prize === "freeze").length - spins.filter((spin) => spin.saved).length);
}

export function demoOverview(userId: string): LuckyWheelOverview {
  const current = state(userId);
  const day = today(current);
  const { streak, bestStreak } = luckyWheelStreaks(DAYS, new Set(current.spins.keys()), day);
  return {
    enabled: true,
    active: true,
    startsOn: STARTS_ON,
    endsOn: ENDS_ON,
    prizesExpireOn: "2027-01-31",
    today: day,
    spunToday: current.spins.has(day),
    streak,
    bestStreak,
    freezesLeft: freezesLeft(current),
    verified: true,
    remindersOff: false,
    days: DAYS.map((item) => {
      const spin = current.spins.get(item);
      if (spin) return { day: item, state: spin.saved ? "saved" : "spin", prize: spin.prize };
      if (item === day) return { day: item, state: "today", prize: null };
      return { day: item, state: item < day ? "missed" : "future", prize: null };
    }),
    ladder: LUCKY_WHEEL_LADDER.map((step) => ({
      ...step,
      state: current.ladder.has(step.days) ? "taken" : bestStreak >= step.days ? "ready" : "locked"
    })),
    gifts: [...current.gifts].reverse()
  };
}

/** Opening the cabinet again is the next day once today's spin is done; `skip` moves on regardless. */
export function demoNextDay(userId: string, skip = false): void {
  const current = state(userId);
  if ((skip || current.spins.has(today(current))) && current.dayIndex < DAYS.length - 1) current.dayIndex += 1;
}

const demoCode = () => `NYDEMO${randomInt(100000, 999999)}`;

export function demoSpin(userId: string, missedDay: string | null): LuckyWheelSpinResult {
  const current = state(userId);
  const day = missedDay ?? today(current);
  if (current.spins.has(day)) throw new Error("Демо: этот день уже прокручен — обнови страницу, будет следующий день.");
  if (missedDay && (missedDay >= today(current) || freezesLeft(current) <= 0)) throw new Error("Нет заморозки для этого дня.");
  const total = LUCKY_WHEEL_SECTORS.reduce((sum, sector) => sum + Math.round(sector.weight * 100), 0);
  let roll = randomInt(total);
  const sector = LUCKY_WHEEL_SECTORS.find((item) => (roll -= Math.round(item.weight * 100)) < 0) ?? LUCKY_WHEEL_SECTORS[0];
  current.spins.set(day, { prize: sector.prize, saved: Boolean(missedDay) });
  const code = sector.kind === "code" ? demoCode() : null;
  if (sector.kind !== "freeze") {
    current.gifts.push({
      id: randomUUID(),
      source: "spin",
      kind: sector.kind,
      prize: sector.prize,
      label: sector.label,
      tokens: sector.tokens,
      code,
      codeUsed: false,
      doneAt: null,
      createdAt: new Date().toISOString()
    });
  }
  return { prize: sector.prize, label: sector.label, tokens: sector.tokens, code, note: `${sector.note} (Демо: ничего не начислено.)` };
}

export function demoClaim(userId: string, days: number): { label: string; code: string | null } {
  const current = state(userId);
  const step = LUCKY_WHEEL_LADDER.find((item) => item.days === days);
  if (!step || current.ladder.has(days)) throw new Error("Эта награда уже получена.");
  if (demoOverview(userId).bestStreak < days) throw new Error("Ещё рано.");
  current.ladder.add(days);
  const code = step.kind === "code" ? demoCode() : null;
  current.gifts.push({
    id: `ladder:${days}`,
    source: "ladder",
    kind: step.kind,
    prize: step.prize,
    label: step.label,
    tokens: step.tokens,
    code,
    codeUsed: false,
    doneAt: null,
    createdAt: new Date().toISOString()
  });
  return { label: step.label, code };
}

export function demoActivate(userId: string, giftId: string): { label: string } {
  const gift = state(userId).gifts.find((item) => item.id === giftId && item.kind === "month");
  if (!gift || gift.doneAt) throw new Error("Этот месяц уже включён или подарок не найден.");
  gift.doneAt = new Date().toISOString();
  return { label: gift.label };
}

/** Admin page in the demo: every artist who played since the server started. */
export function demoAdminStats(settings: LuckyWheelSettings): LuckyWheelAdminStats {
  const wins = [...states.entries()].flatMap(([userId, current]) =>
    current.gifts.map((gift) => ({
      giftId: gift.id,
      userId,
      email: "демо",
      name: "Вы (демо)",
      source: gift.source,
      kind: gift.kind,
      prize: gift.prize,
      label: gift.label,
      day: gift.createdAt.slice(0, 10),
      tokens: gift.tokens,
      code: gift.code,
      codeUsed: gift.codeUsed,
      codeActive: true,
      doneAt: gift.doneAt
    }))
  );
  const counts = new Map<string, number>();
  for (const current of states.values()) {
    for (const spin of current.spins.values()) counts.set(spin.prize, (counts.get(spin.prize) ?? 0) + 1);
  }
  return {
    settings,
    participants: states.size,
    spins: [...states.values()].reduce((sum, current) => sum + current.spins.size, 0),
    tokensGiven: wins.reduce((sum, win) => sum + win.tokens, 0),
    byPrize: [...counts.entries()].map(([prize, count]) => ({ prize, count })),
    given: Object.fromEntries(counts),
    ladder: [],
    wins: wins.reverse(),
    codesUsed: 0,
    codesTotal: wins.filter((win) => win.code).length
  };
}

function findGift(giftId: string, userId?: string): LuckyWheelGift | undefined {
  for (const [owner, current] of states.entries()) {
    if (userId && owner !== userId) continue;
    const gift = current.gifts.find((item) => item.id === giftId);
    if (gift) return gift;
  }
  return undefined;
}

export function demoAdminSetDone(giftId: string, done: boolean): void {
  const gift = findGift(giftId);
  if (!gift) throw new Error("Подарок не найден.");
  gift.doneAt = done ? new Date().toISOString() : null;
}

export function demoAdminReissue(userId: string, giftId: string): { code: string } {
  const gift = findGift(giftId, userId);
  if (!gift || gift.kind !== "code") throw new Error("Это не бесплатный релиз.");
  gift.code = demoCode();
  return { code: gift.code };
}
