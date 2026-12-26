"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, Copy, Gift, Loader2, Lock, Snowflake } from "lucide-react";

import {
  LUCKY_WHEEL_SECTORS,
  luckyWheelEnded,
  type LuckyWheelGift,
  type LuckyWheelOverview,
  type LuckyWheelSpinResult
} from "@/lib/lucky-wheel-shared";
import { cn } from "@/lib/utils";

const TILE = "rounded-[24px] border border-white/[0.09] bg-[#13151d] p-5";
export const SPIN_MS = 4800;
const SECTOR_DEG = 360 / LUCKY_WHEEL_SECTORS.length;

/** The wheel angle that stops the won sector under the pointer, a few full turns on. */
export function landingRotation(current: number, prize: string): number {
  // A prize may take more than one place (freeze): stop at any of them.
  const places = LUCKY_WHEEL_SECTORS.flatMap((sector, place) => (sector.prize === prize ? [place] : []));
  const index = places.length ? places[Math.floor(Math.random() * places.length)] : 0;
  // Land inside the sector, not on its edge.
  const jitter = (Math.random() - 0.5) * SECTOR_DEG * 0.6;
  return current - (current % 360) + 360 * 6 + 360 - (index * SECTOR_DEG + SECTOR_DEG / 2) + jitter;
}

export function CodeChipLink({ code }: { code: string }) {
  const [copied, setCopied] = React.useState(false);
  return (
    <CodeChip
      code={code}
      copied={copied}
      onCopy={(value) => {
        void navigator.clipboard.writeText(value).catch(() => undefined);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1500);
      }}
    />
  );
}

function formatDay(day: string, withMonth = false) {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString("ru-RU", withMonth ? { day: "numeric", month: "long" } : { day: "numeric" });
}

export async function post<T>(body: Record<string, unknown>): Promise<T> {
  const response = await fetch("/api/lucky-wheel", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
  const data = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Error(data.error || "Не получилось. Попробуй ещё раз.");
  return data;
}

export function Wheel({ rotation, spinning }: { rotation: number; spinning: boolean }) {
  const radius = 150;
  const point = (deg: number, r: number) => {
    const rad = ((deg - 90) * Math.PI) / 180;
    return [160 + r * Math.cos(rad), 160 + r * Math.sin(rad)];
  };
  return (
    <div className="relative mx-auto aspect-square w-full max-w-[340px]">
      <div className="absolute left-1/2 top-[-6px] z-10 h-0 w-0 -translate-x-1/2 border-x-[14px] border-t-[26px] border-x-transparent border-t-white drop-shadow-[0_4px_8px_rgba(0,0,0,0.5)]" />
      <svg
        viewBox="0 0 320 320"
        className="h-full w-full drop-shadow-[0_20px_50px_rgba(236,72,153,0.25)]"
        style={{
          transform: `rotate(${rotation}deg)`,
          transition: spinning ? `transform ${SPIN_MS}ms cubic-bezier(0.12, 0.8, 0.12, 1)` : "none"
        }}
      >
        <circle cx="160" cy="160" r="158" fill="#0d0f16" stroke="rgba(255,255,255,0.15)" strokeWidth="2" />
        {LUCKY_WHEEL_SECTORS.map((sector, index) => {
          const start = index * SECTOR_DEG;
          const end = start + SECTOR_DEG;
          const [x1, y1] = point(start, radius);
          const [x2, y2] = point(end, radius);
          const [tx, ty] = point(start + SECTOR_DEG / 2, radius * 0.66);
          return (
            <g key={index}>
              <path d={`M160 160 L${x1} ${y1} A${radius} ${radius} 0 0 1 ${x2} ${y2} Z`} fill={sector.color} opacity={0.92} />
              <text
                x={tx}
                y={ty}
                fill="white"
                fontSize="19"
                fontWeight="700"
                textAnchor="middle"
                dominantBaseline="middle"
                transform={`rotate(${start + SECTOR_DEG / 2} ${tx} ${ty})`}
              >
                {sector.short}
              </text>
            </g>
          );
        })}
        {LUCKY_WHEEL_SECTORS.map((_, index) => {
          const [x, y] = point(index * SECTOR_DEG, radius);
          return <line key={index} x1="160" y1="160" x2={x} y2={y} stroke="rgba(13,15,22,0.6)" strokeWidth="2" />;
        })}
        <circle cx="160" cy="160" r="30" fill="#0d0f16" stroke="rgba(255,255,255,0.25)" strokeWidth="3" />
        <text x="160" y="161" textAnchor="middle" dominantBaseline="middle" fontSize="24">🎄</text>
      </svg>
    </div>
  );
}

export function LuckyWheelClient({ initial }: { initial: LuckyWheelOverview }) {
  const router = useRouter();
  const [overview, setOverview] = React.useState(initial);
  const [rotation, setRotation] = React.useState(0);
  const [spinning, setSpinning] = React.useState(false);
  const [result, setResult] = React.useState<LuckyWheelSpinResult | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [copied, setCopied] = React.useState<string | null>(null);
  // A missed day picked in the calendar: the next spin is for it and spends a freeze.
  const [savingDay, setSavingDay] = React.useState<string | null>(null);

  const refresh = React.useCallback(async () => {
    const response = await fetch("/api/lucky-wheel", { cache: "no-store" });
    if (response.ok) setOverview((await response.json()) as LuckyWheelOverview);
  }, []);

  const canSpin = overview.active && !spinning && (savingDay !== null || !overview.spunToday);

  const spin = async () => {
    if (!canSpin) return;
    setError(null);
    setResult(null);
    setSpinning(true);
    try {
      const { result: won } = await post<{ result: LuckyWheelSpinResult }>({ action: "spin", day: savingDay ?? undefined });
      setRotation((current) => landingRotation(current, won.prize));
      window.setTimeout(() => {
        setSpinning(false);
        setResult(won);
        setSavingDay(null);
        void refresh();
      }, SPIN_MS + 150);
    } catch (spinError) {
      setSpinning(false);
      setError(spinError instanceof Error ? spinError.message : "Не получилось.");
    }
  };

  const act = async (key: string, body: Record<string, unknown>) => {
    setBusy(key);
    setError(null);
    try {
      await post(body);
      await refresh();
      // The tokens and the plan in the cabinet header change too.
      router.refresh();
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : "Не получилось.");
    } finally {
      setBusy(null);
    }
  };

  const copy = async (code: string) => {
    await navigator.clipboard.writeText(code).catch(() => undefined);
    setCopied(code);
    window.setTimeout(() => setCopied(null), 1500);
  };

  if (luckyWheelEnded(overview)) {
    return <WheelGifts overview={overview} busy={busy} error={error} copied={copied} onAct={act} onCopy={copy} />;
  }

  const nextStep = overview.ladder.find((step) => step.state === "locked");
  const buttonText = spinning
    ? "Крутится…"
    : savingDay
      ? `Крутить за ${formatDay(savingDay, true)} ❄️`
      : overview.spunToday
        ? "Следующий спин — завтра"
        : "Крутить 🎁";

  return (
    <div className="space-y-5">
      {!overview.active ? (
        <p className="rounded-2xl border border-white/10 bg-white/[0.04] p-4 text-[14px] text-white/70">
          {overview.today < overview.startsOn
            ? `Рулетка откроется ${formatDay(overview.startsOn, true)}. Заходи!`
            : "Рулетка сейчас не работает."}
        </p>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <section className={cn(TILE, "flex flex-col items-center gap-5")}>
          <Wheel rotation={rotation} spinning={spinning} />
          {result ? (
            <div className="w-full rounded-2xl border border-pink-400/30 bg-gradient-to-r from-pink-500/15 to-amber-400/10 p-4 text-center">
              <p className="text-[13px] text-white/60">Тебе выпало</p>
              <p className="mt-1 text-[22px] font-bold text-white">🎉 {result.label}</p>
              {result.code ? <CodeChip code={result.code} copied={copied === result.code} onCopy={copy} /> : null}
              {result.note ? <p className="mt-2 text-[13px] text-white/60">{result.note}</p> : null}
            </div>
          ) : null}
          <button
            type="button"
            onClick={spin}
            disabled={!canSpin}
            className="ux-button-primary inline-flex h-12 w-full max-w-[340px] items-center justify-center gap-2 rounded-full text-[16px] font-semibold text-white disabled:opacity-50"
          >
            {spinning ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {buttonText}
          </button>
          {savingDay && !spinning ? (
            <button type="button" onClick={() => setSavingDay(null)} className="-mt-3 text-[13px] text-white/50 hover:text-white">
              Отмена
            </button>
          ) : null}
          {error ? <p className="text-[13px] text-rose-300">{error}</p> : null}
        </section>

        <div className="space-y-5">
          <section className={TILE}>
            <div className="flex items-baseline justify-between gap-3">
              <h2 className="text-[16px] font-semibold text-white">Серия: {overview.streak} дн. подряд</h2>
              <span className="inline-flex items-center gap-1 text-[13px] text-cyan-200">
                <Snowflake className="h-3.5 w-3.5" /> заморозок: {overview.freezesLeft}
              </span>
            </div>
            <div className="mt-3 grid grid-cols-6 gap-2 sm:grid-cols-8">
              {overview.days.map((day) => {
                const canSave = overview.active && day.state === "missed" && overview.freezesLeft > 0 && !spinning;
                const picked = savingDay === day.day;
                return (
                  <button
                    key={day.day}
                    type="button"
                    disabled={!canSave}
                    onClick={() => setSavingDay(picked ? null : day.day)}
                    title={canSave ? "Спасти день заморозкой" : undefined}
                    className={cn(
                      "flex aspect-square flex-col items-center justify-center rounded-xl border text-[12px]",
                      day.state === "spin" && "border-white/10 bg-white/[0.05] text-emerald-200",
                      day.state === "saved" && "border-white/10 bg-white/[0.05] text-cyan-200",
                      day.state === "today" && "border-pink-400/60 bg-pink-500/20 text-white",
                      day.state === "missed" && "border-white/10 bg-white/[0.03] text-white/35",
                      day.state === "future" && "border-white/[0.06] bg-transparent text-white/30",
                      canSave && "cursor-pointer border-cyan-400/40 text-cyan-100/80 hover:bg-cyan-500/10",
                      picked && "ring-2 ring-cyan-300"
                    )}
                  >
                    <span className="font-semibold">{formatDay(day.day)}</span>
                    <span className="text-[13px] leading-none">
                      {day.state === "spin" ? "✓" : day.state === "saved" ? "❄️" : day.state === "today" ? "🎁" : day.state === "future" ? "·" : "✕"}
                    </span>
                  </button>
                );
              })}
            </div>
            {overview.days.some((day) => day.state === "missed") ? (
              <p className="mt-3 text-[12px] text-white/45">
                {overview.freezesLeft > 0
                  ? "Пропущенный день можно спасти: нажми на него и крути — серия не сгорит."
                  : "Пропущенные дни можно спасти заморозкой — их можно выиграть на колесе."}
              </p>
            ) : null}
          </section>

          <section className={TILE}>
            <h2 className="text-[16px] font-semibold text-white">Подарки за дни подряд</h2>
            {nextStep ? (
              <p className="mt-0.5 text-[13px] text-white/50">
                До «{nextStep.label}» — ещё {Math.max(0, nextStep.days - overview.streak)} дн. без пропусков.
              </p>
            ) : null}
            <ul className="mt-3 space-y-2">
              {overview.ladder.map((step) => (
                <li key={step.days} className="flex items-center gap-3 rounded-xl border border-white/[0.07] bg-white/[0.02] px-3 py-2.5">
                  <span className="w-14 shrink-0 text-[13px] font-semibold text-white/60">{step.days} дн.</span>
                  <span className="flex-1 text-[14px] text-white">{step.label}</span>
                  {step.state === "taken" ? (
                    <span className="inline-flex items-center gap-1 text-[13px] text-emerald-300">
                      <Check className="h-4 w-4" /> получено
                    </span>
                  ) : step.state === "ready" ? (
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() => act(`claim-${step.days}`, { action: "claim", days: step.days })}
                      className="inline-flex h-8 items-center gap-1 rounded-lg bg-white px-3 text-[13px] font-semibold text-[#14121f] disabled:opacity-60"
                    >
                      {busy === `claim-${step.days}` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Gift className="h-3.5 w-3.5" />}
                      Забрать
                    </button>
                  ) : (
                    <Lock className="h-4 w-4 text-white/30" />
                  )}
                </li>
              ))}
            </ul>
            {!overview.verified ? (
              <p className="mt-3 text-[12px] text-amber-200/80">
                Бесплатные релизы и месяцы подписки выдаются после подписания договора.{" "}
                <Link href="/dashboard/profile" className="underline">Пройти верификацию</Link>
              </p>
            ) : null}
          </section>
        </div>
      </div>

      <section className={TILE}>
        <h2 className="text-[16px] font-semibold text-white">Мои подарки</h2>
        {overview.gifts.filter((gift) => gift.kind !== "freeze").length === 0 ? (
          <p className="mt-2 text-[13px] text-white/50">Пока пусто — крути колесо.</p>
        ) : (
          <ul className="mt-3 divide-y divide-white/[0.06]">
            {overview.gifts
              .filter((gift) => gift.kind !== "freeze")
              .map((gift) => (
                <li key={gift.id} className="flex flex-wrap items-center gap-3 py-2.5">
                  <span className="flex-1 text-[14px] text-white">{gift.label}</span>
                  {gift.kind === "code" && gift.code ? (
                    gift.codeUsed ? (
                      <span className="text-[13px] text-white/40">код использован</span>
                    ) : (
                      <CodeChip code={gift.code} copied={copied === gift.code} onCopy={copy} />
                    )
                  ) : gift.kind === "month" ? (
                    gift.doneAt ? (
                      <span className="inline-flex items-center gap-1 text-[13px] text-emerald-300">
                        <Check className="h-4 w-4" /> включён
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={busy !== null}
                        onClick={() => act(`activate-${gift.id}`, { action: "activate", giftId: gift.id })}
                        className="inline-flex h-8 items-center gap-1 rounded-lg bg-white px-3 text-[13px] font-semibold text-[#14121f] disabled:opacity-60"
                      >
                        {busy === `activate-${gift.id}` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                        Активировать
                      </button>
                    )
                  ) : gift.kind === "tokens" ? (
                    <Link href="/dashboard/ai-studio" className="text-[13px] text-pink-300 hover:underline">в AI-студию →</Link>
                  ) : gift.kind === "manual" ? (
                    <Link href="/dashboard/support" className="text-[13px] text-pink-300 hover:underline">открыть чат в поддержке →</Link>
                  ) : null}
                </li>
              ))}
          </ul>
        )}
      </section>
    </div>
  );
}

/** The page after the campaign: no wheel, only what is left to use and what was already used. */
function WheelGifts({
  overview,
  busy,
  error,
  copied,
  onAct,
  onCopy
}: {
  overview: LuckyWheelOverview;
  busy: string | null;
  error: string | null;
  copied: string | null;
  onAct: (key: string, body: Record<string, unknown>) => Promise<void>;
  onCopy: (code: string) => void;
}) {
  const expired = overview.today > overview.prizesExpireOn;
  const isOpen = (gift: LuckyWheelGift) =>
    !expired && ((gift.kind === "code" && gift.code !== null && !gift.codeUsed) || (gift.kind === "month" && !gift.doneAt));
  const gifts = overview.gifts.filter((gift) => gift.kind !== "freeze");
  const open = gifts.filter(isOpen);
  const rest = gifts.filter((gift) => !isOpen(gift));
  const ready = expired ? [] : overview.ladder.filter((step) => step.state === "ready");
  const needsContract = !overview.verified && [...open, ...ready].some((item) => item.kind === "code" || item.kind === "month");

  const button = (key: string, label: string, body: Record<string, unknown>) => (
    <button
      type="button"
      disabled={busy !== null}
      onClick={() => void onAct(key, body)}
      className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-[14px] bg-white px-4 text-[14px] font-semibold text-[#14121f] transition-[transform,background-color] duration-150 hover:bg-white/90 active:scale-[0.97] disabled:opacity-60"
    >
      {busy === key ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
      {label}
    </button>
  );

  return (
    <div className="max-w-3xl space-y-5">
      {error ? <p role="alert" className="rounded-2xl border border-rose-400/30 bg-rose-500/10 p-4 text-[14px] text-rose-200">{error}</p> : null}

      <section className={TILE}>
        <h2 className="text-[18px] font-semibold text-white">Можно использовать</h2>
        {open.length + ready.length === 0 ? (
          <p className="mt-2 text-[14px] text-white/55">
            {expired ? `Срок подарков закончился ${formatDay(overview.prizesExpireOn, true)}.` : "Неиспользованных подарков нет."}
          </p>
        ) : (
          <>
            <p className="mt-1 text-[14px] text-white/55">До {formatDay(overview.prizesExpireOn, true)} включительно, потом подарки пропадут.</p>
            {needsContract ? (
              <p className="mt-3 text-[13px] text-amber-200/80">
                Бесплатный релиз и месяц подписки доступны после подписания договора.{" "}
                <Link href="/dashboard/profile" className="underline">Пройти верификацию</Link>
              </p>
            ) : null}
            <ul className="mt-3 divide-y divide-white/[0.06]">
              {ready.map((step) => (
                <GiftRow key={`step-${step.days}`} label={step.label} hint={`Награда за ${step.days} дн. подряд`}>
                  {button(`claim-${step.days}`, "Забрать", { action: "claim", days: step.days })}
                </GiftRow>
              ))}
              {open.map((gift) =>
                gift.kind === "month" ? (
                  <GiftRow key={gift.id} label={gift.label} hint="Месяц начнётся, когда вы его включите">
                    {button(`activate-${gift.id}`, "Активировать", { action: "activate", giftId: gift.id })}
                  </GiftRow>
                ) : (
                  <GiftRow
                    key={gift.id}
                    label={gift.label}
                    hint="Вставьте код в поле «Код партнёра» на шаге «Коды и даты релиза» и нажмите «Применить»"
                  >
                    <CodeChip code={gift.code ?? ""} copied={copied === gift.code} onCopy={onCopy} className="mt-0" />
                  </GiftRow>
                )
              )}
            </ul>
          </>
        )}
      </section>

      {rest.length > 0 ? (
        <section className={TILE}>
          <h2 className="text-[16px] font-semibold text-white">Уже получено</h2>
          <ul className="mt-2 divide-y divide-white/[0.06]">
            {rest.map((gift) => (
              <li key={gift.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5 text-[14px]">
                <span className="text-white/75">{gift.label}</span>
                {gift.kind === "tokens" ? (
                  <Link href="/dashboard/ai-studio" className="text-[13px] text-pink-300 hover:underline">на балансе AI-студии</Link>
                ) : gift.kind === "manual" ? (
                  gift.doneAt ? (
                    <span className="text-[13px] text-white/40">готово</span>
                  ) : (
                    <Link href="/dashboard/support" className="text-[13px] text-pink-300 hover:underline">открыть чат в поддержке</Link>
                  )
                ) : (
                  <span className="text-[13px] text-white/40">
                    {gift.kind === "month" ? (gift.doneAt ? "включён" : "срок истёк") : gift.codeUsed ? "код использован" : "срок истёк"}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

function GiftRow({ label, hint, children }: { label: string; hint: string; children: React.ReactNode }) {
  return (
    <li className="flex flex-col items-start gap-3 py-4 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <p className="text-[15px] font-medium text-white">{label}</p>
        <p className="mt-0.5 text-[13px] text-white/50">{hint}</p>
      </div>
      {children}
    </li>
  );
}

function CodeChip({ code, copied, onCopy, className }: { code: string; copied: boolean; onCopy: (code: string) => void; className?: string }) {
  return (
    <button
      type="button"
      onClick={() => onCopy(code)}
      className={cn("mt-2 inline-flex shrink-0 items-center gap-2 rounded-lg border border-white/15 bg-black/30 px-3 py-1.5 font-mono text-[14px] text-white", className)}
    >
      {code}
      {copied ? <Check className="h-3.5 w-3.5 text-emerald-300" /> : <Copy className="h-3.5 w-3.5 text-white/50" />}
    </button>
  );
}
