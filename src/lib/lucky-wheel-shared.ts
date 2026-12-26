/** New Year lucky wheel: prizes, ladder and Moscow days. Safe for the browser. */

export type LuckyWheelPrize =
  | "tokens_30"
  | "tokens_70"
  | "release"
  | "standard_month"
  | "pro_month"
  | "enterprise_month"
  | "cartoon"
  | "freeze";

/** How a prize reaches the artist. */
export type LuckyWheelPrizeKind =
  | "tokens" // on the AI Studio balance at once
  | "code" // a personal one-time code for a free release
  | "month" // a month of a plan, switched on by the artist with a button
  | "manual" // made by our team: the artist writes to support, the admin marks it done
  | "freeze"; // saves a missed day: the artist spins for it and the streak goes on

export type LuckyWheelPlan = "STANDARD" | "PRO" | "ENTERPRISE";

export interface LuckyWheelSector {
  prize: LuckyWheelPrize;
  kind: LuckyWheelPrizeKind;
  label: string;
  short: string;
  tokens: number;
  plan?: LuckyWheelPlan;
  /** Relative chance, out of 100. */
  weight: number;
  color: string;
  /** How many the whole campaign gives away; the admin can change it. No limit when absent. */
  defaultLimit?: number;
  /** What the artist does next, shown under the prize. */
  note: string;
}

const MONTH_NOTE = "Включи месяц кнопкой «Активировать» в «Моих подарках», когда будет удобно — до конца января.";

// Order is the order around the wheel. Every sector has the same width; the chance is decided
// on the server. Freeze takes two places, half its chance each, so it is seen more often.
export const LUCKY_WHEEL_SECTORS: LuckyWheelSector[] = [
  { prize: "tokens_30", kind: "tokens", label: "30 AI-токенов", short: "30 ✦", tokens: 30, weight: 20, color: "#3b82f6", note: "Токены уже на балансе AI-студии." },
  { prize: "freeze", kind: "freeze", label: "Заморозка ❄️", short: "❄️", tokens: 0, weight: 15.25, color: "#0ea5e9", note: "Пропустишь день — нажми на него в календаре, прокрутишь за него, и серия не сгорит." },
  { prize: "standard_month", kind: "month", plan: "STANDARD", label: "STANDARD на месяц", short: "⭐", tokens: 0, weight: 15, color: "#22c55e", defaultLimit: 50, note: MONTH_NOTE },
  { prize: "tokens_70", kind: "tokens", label: "70 AI-токенов", short: "70 ✦", tokens: 70, weight: 20, color: "#8b5cf6", note: "Токены уже на балансе AI-студии." },
  { prize: "pro_month", kind: "month", plan: "PRO", label: "PRO на месяц", short: "💎", tokens: 0, weight: 2.5, color: "#14b8a6", defaultLimit: 10, note: MONTH_NOTE },
  { prize: "release", kind: "code", label: "Бесплатный релиз", short: "🎁", tokens: 0, weight: 10, color: "#ef4444", defaultLimit: 30, note: "Вставь код в поле «Код партнёра» на шаге «Коды и даты релиза» и нажми «Применить»." },
  { prize: "enterprise_month", kind: "month", plan: "ENTERPRISE", label: "ENTERPRISE на месяц", short: "👑", tokens: 0, weight: 1, color: "#f59e0b", defaultLimit: 3, note: MONTH_NOTE },
  { prize: "freeze", kind: "freeze", label: "Заморозка ❄️", short: "❄️", tokens: 0, weight: 15.25, color: "#0ea5e9", note: "Пропустишь день — нажми на него в календаре, прокрутишь за него, и серия не сгорит." },
  { prize: "cartoon", kind: "manual", label: "Мультик с твоим треком и персонажем", short: "🎬", tokens: 0, weight: 1, color: "#a855f7", defaultLimit: 2, note: "Мы уже написали тебе в поддержку — ответь там, где удобно связаться, и сделаем мультик вместе. Его можно будет залить и к себе." }
];

/** Freezes everyone has at the start; more come from the wheel. */
export const LUCKY_WHEEL_BASE_FREEZES = 1;

/** Prizes with a campaign-wide limit, in wheel order. */
export const LUCKY_WHEEL_LIMITED = LUCKY_WHEEL_SECTORS.filter((sector) => sector.defaultLimit !== undefined);

/** Counts the streak and the best streak over the campaign days. */
export function luckyWheelStreaks(days: string[], played: Set<string>, today: string): { streak: number; bestStreak: number } {
  let best = 0;
  let run = 0;
  for (const day of days) {
    if (day > today) break;
    if (played.has(day)) {
      run += 1;
      best = Math.max(best, run);
    } else if (day !== today) {
      run = 0;
    }
  }
  return { streak: run, bestStreak: best };
}

/** Free releases and plan months go only to artists with a signed licence agreement. */
export function luckyWheelNeedsContract(kind: LuckyWheelPrizeKind): boolean {
  return kind === "code" || kind === "month";
}

export interface LuckyWheelLadderStep {
  days: number;
  kind: "tokens" | "code" | "month";
  prize: string;
  plan?: LuckyWheelPlan;
  tokens: number;
  label: string;
}

// Days in a row. A missed day breaks the streak unless a freeze saves it; steps already
// reached stay reached.
export const LUCKY_WHEEL_LADDER: LuckyWheelLadderStep[] = [
  { days: 3, kind: "tokens", prize: "tokens", tokens: 100, label: "100 AI-токенов" },
  { days: 5, kind: "code", prize: "release", tokens: 0, label: "Бесплатный релиз" },
  { days: 7, kind: "month", prize: "standard_month", plan: "STANDARD", tokens: 0, label: "STANDARD на месяц" },
  { days: 10, kind: "tokens", prize: "tokens", tokens: 200, label: "200 AI-токенов" },
  { days: 12, kind: "month", prize: "pro_month", plan: "PRO", tokens: 0, label: "PRO на месяц" }
];

export function luckyWheelSector(prize: string): LuckyWheelSector | undefined {
  return LUCKY_WHEEL_SECTORS.find((sector) => sector.prize === prize);
}


/** YYYY-MM-DD of the given moment in Moscow (UTC+3, no daylight saving). */
export function moscowDay(now: Date = new Date()): string {
  return new Date(now.getTime() + 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

export function moscowHour(now: Date = new Date()): number {
  return new Date(now.getTime() + 3 * 60 * 60 * 1000).getUTCHours();
}

export function listDays(from: string, to: string): string[] {
  const days: string[] = [];
  const cursor = new Date(`${from}T00:00:00Z`);
  const end = new Date(`${to}T00:00:00Z`);
  while (cursor <= end && days.length < 62) {
    days.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return days;
}

export interface LuckyWheelDay {
  day: string;
  /** "saved": a missed day spun later with a freeze. */
  state: "spin" | "saved" | "missed" | "today" | "future";
  prize: string | null;
}

export interface LuckyWheelGift {
  /** The spin id, or "ladder:<days>". */
  id: string;
  source: "spin" | "ladder";
  kind: LuckyWheelPrizeKind;
  prize: string;
  label: string;
  tokens: number;
  code: string | null;
  codeUsed: boolean;
  /** Plan months: when the artist switched the month on. Manual prizes: when our team did it. */
  doneAt: string | null;
  createdAt: string;
}

export interface LuckyWheelOverview {
  enabled: boolean;
  active: boolean;
  startsOn: string;
  endsOn: string;
  prizesExpireOn: string;
  today: string;
  spunToday: boolean;
  /** Days in a row up to today (or yesterday, if today is not spun yet). */
  streak: number;
  /** The longest streak so far: the ladder goes by it. */
  bestStreak: number;
  freezesLeft: number;
  verified: boolean;
  remindersOff: boolean;
  days: LuckyWheelDay[];
  ladder: Array<LuckyWheelLadderStep & { state: "taken" | "ready" | "locked" }>;
  gifts: LuckyWheelGift[];
}

/** The campaign is over: no more spins, only the gifts already won. */
export function luckyWheelEnded(overview: Pick<LuckyWheelOverview, "today" | "endsOn">): boolean {
  return overview.today > overview.endsOn;
}

export interface LuckyWheelPending {
  /** A gift id, or "claim:<days>" for a reward for days in a row not taken yet. */
  id: string;
  label: string;
}

/** What the artist still has to use: rewards not taken, free releases not spent, months not switched on. */
export function luckyWheelPending(
  overview: Pick<LuckyWheelOverview, "today" | "prizesExpireOn" | "gifts" | "ladder">
): LuckyWheelPending[] {
  if (overview.today > overview.prizesExpireOn) return [];
  return [
    ...overview.ladder.filter((step) => step.state === "ready").map((step) => ({ id: `claim:${step.days}`, label: step.label })),
    ...overview.gifts
      .filter((gift) => (gift.kind === "code" && gift.code !== null && !gift.codeUsed) || (gift.kind === "month" && !gift.doneAt))
      .map((gift) => ({ id: gift.id, label: gift.label }))
  ];
}

/** "Бесплатный релиз ×2, PRO на месяц" */
export function luckyWheelPendingText(pending: LuckyWheelPending[]): string {
  const counts = new Map<string, number>();
  for (const item of pending) counts.set(item.label, (counts.get(item.label) ?? 0) + 1);
  return [...counts].map(([label, count]) => (count > 1 ? `${label} ×${count}` : label)).join(", ");
}

/** "31 января" */
export function formatWheelDay(day: string): string {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString("ru-RU", { day: "numeric", month: "long", timeZone: "UTC" });
}

/** How long before the gifts expire the last reminder goes out. */
export const LUCKY_WHEEL_LAST_CALL_DAYS = 7;

/** Which of the two reminders about unused gifts is due, and the day its turn began. */
export function luckyWheelGiftReminder(
  settings: { endsOn: string; prizesExpireOn: string },
  today: string
): { stage: "ended" | "last_call"; since: string } | null {
  if (today <= settings.endsOn || today > settings.prizesExpireOn) return null;
  const lastCall = shiftDay(settings.prizesExpireOn, -LUCKY_WHEEL_LAST_CALL_DAYS);
  if (today >= lastCall) return { stage: "last_call", since: lastCall };
  return { stage: "ended", since: shiftDay(settings.endsOn, 1) };
}

function shiftDay(day: string, by: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + by);
  return date.toISOString().slice(0, 10);
}

export interface LuckyWheelSpinResult {
  prize: LuckyWheelPrize;
  label: string;
  tokens: number;
  code: string | null;
  note: string | null;
}
