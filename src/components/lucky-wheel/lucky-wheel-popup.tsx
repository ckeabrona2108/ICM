"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Loader2, X } from "lucide-react";

import { CodeChipLink, SPIN_MS, Wheel, landingRotation, post } from "@/components/lucky-wheel/lucky-wheel-client";
import type { LuckyWheelOverview, LuckyWheelSpinResult } from "@/lib/lucky-wheel-shared";

const shownKey = (day: string) => `lucky-wheel-shown:${day}`;

/** Opens the wheel window from anywhere in the cabinet (the banner on the overview). */
export const LUCKY_WHEEL_OPEN_EVENT = "lucky-wheel:open";

// Opens by itself once a day (Moscow day), on the first visit to the cabinet, if today's spin is
// not done. After that only by hand: the banner on the overview sends LUCKY_WHEEL_OPEN_EVENT.
export function LuckyWheelPopup() {
  const pathname = usePathname();
  const [overview, setOverview] = React.useState<LuckyWheelOverview | null>(null);
  const [open, setOpen] = React.useState(false);
  const [rotation, setRotation] = React.useState(0);
  const [spinning, setSpinning] = React.useState(false);
  const [result, setResult] = React.useState<LuckyWheelSpinResult | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    let cancelled = false;
    // ?skip=1 only matters in the local demo: it skips a day to try a freeze.
    const skip = new URLSearchParams(window.location.search).get("skip") === "1" ? "&skip=1" : "";
    fetch(`/api/lucky-wheel?entry=1${skip}`, { cache: "no-store" })
      .then((response) => (response.ok ? (response.json() as Promise<LuckyWheelOverview>) : null))
      .then((data) => {
        if (cancelled || !data?.active || data.spunToday) return;
        if (window.localStorage.getItem(shownKey(data.today))) return;
        window.localStorage.setItem(shownKey(data.today), "1");
        setOverview(data);
        setOpen(true);
      })
      .catch(() => undefined);

    const openByHand = () => {
      fetch("/api/lucky-wheel", { cache: "no-store" })
        .then((response) => (response.ok ? (response.json() as Promise<LuckyWheelOverview>) : null))
        .then((data) => {
          if (!data) return;
          setOverview(data);
          setResult(null);
          setError(null);
          setOpen(true);
        })
        .catch(() => undefined);
    };
    window.addEventListener(LUCKY_WHEEL_OPEN_EVENT, openByHand);
    return () => {
      cancelled = true;
      window.removeEventListener(LUCKY_WHEEL_OPEN_EVENT, openByHand);
    };
  }, []);

  if (!open || !overview || pathname?.startsWith("/dashboard/lucky-wheel")) return null;

  const close = () => setOpen(false);

  const spin = async () => {
    if (spinning || result) return;
    setError(null);
    setSpinning(true);
    try {
      const { result: won } = await post<{ result: LuckyWheelSpinResult }>({ action: "spin" });
      setRotation((current) => landingRotation(current, won.prize));
      window.setTimeout(() => {
        setSpinning(false);
        setResult(won);
      }, SPIN_MS + 150);
    } catch (spinError) {
      setSpinning(false);
      setError(spinError instanceof Error ? spinError.message : "Не получилось.");
    }
  };

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm" role="dialog" aria-modal="true">
      <div className="relative max-h-[calc(100dvh-2rem)] w-full max-w-[420px] overflow-y-auto rounded-[28px] border border-white/10 bg-gradient-to-b from-[#1b1430] to-[#0f121c] p-6 text-center shadow-2xl">
        <button
          type="button"
          onClick={close}
          disabled={spinning}
          aria-label="Закрыть"
          className="absolute right-4 top-4 rounded-full p-1.5 text-white/50 hover:bg-white/10 hover:text-white"
        >
          <X className="h-5 w-5" />
        </button>
        <p className="text-[13px] font-medium uppercase tracking-[0.14em] text-pink-300">до {formatDay(overview.endsOn)}</p>
        <h2 className="mt-1 text-[24px] font-bold text-white">🎄 Новогодняя рулетка</h2>
        <p className="mt-1 text-[14px] text-white/60">
          {result ? "Подарок твой!" : overview.spunToday ? "Сегодня ты уже крутил — возвращайся завтра." : "Один бесплатный спин каждый день — крути!"}
        </p>

        <div className="mt-5 px-4">
          <Wheel rotation={rotation} spinning={spinning} />
        </div>

        {result ? (
          <div className="mt-5 rounded-2xl border border-pink-400/30 bg-gradient-to-r from-pink-500/15 to-amber-400/10 p-4">
            <p className="text-[20px] font-bold text-white">🎉 {result.label}</p>
            {result.code ? <CodeChipLink code={result.code} /> : null}
            {result.note ? <p className="mt-2 text-[13px] text-white/60">{result.note}</p> : null}
          </div>
        ) : null}
        {error ? <p className="mt-3 text-[13px] text-rose-300">{error}</p> : null}

        <div className="mt-5 flex flex-col gap-2">
          {result ? (
            <>
              <Link
                href="/dashboard/lucky-wheel"
                onClick={() => setOpen(false)}
                className="ux-button-primary inline-flex h-12 items-center justify-center rounded-[18px] text-[15px] font-semibold text-white"
              >
                Мои подарки и прогресс
              </Link>
              <button type="button" onClick={() => setOpen(false)} className="h-10 text-[14px] text-white/55 hover:text-white">
                Закрыть
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={spin}
                disabled={spinning || overview.spunToday}
                className="ux-button-primary inline-flex h-12 items-center justify-center gap-2 rounded-[18px] text-[16px] font-semibold text-white disabled:opacity-60"
              >
                {spinning ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                {spinning ? "Крутится…" : overview.spunToday ? "Следующий спин — завтра" : "Крутить 🎁"}
              </button>
              <Link
                href="/dashboard/lucky-wheel"
                onClick={() => setOpen(false)}
                className="h-9 text-[14px] leading-9 text-white/60 hover:text-white"
              >
                Мои подарки и прогресс →
              </Link>
              <p className="text-[12px] text-white/40">
                Серия: {overview.streak} дн. подряд · за 3, 5, 7, 10 и 12 дней — гарантированные подарки
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function formatDay(day: string) {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString("ru-RU", { day: "numeric", month: "long" });
}
