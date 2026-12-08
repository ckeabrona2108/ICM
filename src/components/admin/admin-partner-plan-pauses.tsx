"use client";

import * as React from "react";
import { Loader2, Snowflake } from "lucide-react";

import { cn } from "@/lib/utils";

const MONTH_NAMES = ["январь", "февраль", "март", "апрель", "май", "июнь", "июль", "август", "сентябрь", "октябрь", "ноябрь", "декабрь"];

function moscowMonth(): string {
  return new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString().slice(0, 7);
}

function shift(month: string, delta: number): string {
  const [year, value] = month.split("-").map(Number);
  return new Date(Date.UTC(year, value - 1 + delta, 1)).toISOString().slice(0, 7);
}

function label(month: string): string {
  return `${MONTH_NAMES[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;
}

/**
 * Months the partners' monthly minimum is not counted (New Year holidays, when moderation is off):
 * no warning and no switch-off for them, and partners see the pause on their page.
 */
export function AdminPartnerPlanPauses() {
  const [saved, setSaved] = React.useState<string[] | null>(null);
  const [months, setMonths] = React.useState<string[]>([]);
  const [saving, setSaving] = React.useState(false);
  const [message, setMessage] = React.useState<{ ok: boolean; text: string } | null>(null);

  React.useEffect(() => {
    void fetch("/api/admin/partners/plan-pauses")
      .then((response) => response.json())
      .then((payload: { months?: string[] }) => {
        setSaved(payload.months ?? []);
        setMonths(payload.months ?? []);
      })
      .catch(() => setMessage({ ok: false, text: "Не удалось загрузить каникулы." }));
  }, []);

  const current = moscowMonth();
  const options = Array.from({ length: 13 }, (_, index) => shift(current, index - 1));
  const dirty = saved !== null && JSON.stringify([...months].sort()) !== JSON.stringify(saved);

  const save = async () => {
    setSaving(true);
    setMessage(null);
    try {
      const response = await fetch("/api/admin/partners/plan-pauses", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ months })
      });
      const payload = (await response.json().catch(() => null)) as { months?: string[]; error?: string } | null;
      if (!response.ok || !payload?.months) throw new Error(payload?.error ?? "Не удалось сохранить.");
      setSaved(payload.months);
      setMonths(payload.months);
      setMessage({ ok: true, text: payload.months.length ? `Каникулы: ${payload.months.map(label).join(", ")}.` : "Каникул нет — план считается каждый месяц." });
    } catch (error) {
      setMessage({ ok: false, text: error instanceof Error ? error.message : "Не удалось сохранить." });
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="rounded-2xl border border-sky-300/15 bg-sky-400/[0.04] p-5">
      <h2 className="flex items-center gap-2 text-[17px] font-semibold text-white">
        <Snowflake className="h-4.5 w-4.5 text-sky-300" />
        Каникулы плана
      </h2>
      <p className="mt-1 max-w-3xl text-[13px] text-white/60">
        Отмеченные месяцы не считаются для всех партнёров: ни предупреждения, ни отключения кабинета. Загрузка остаётся
        бесплатной. Предупреждение до каникул не переходит через них: месяц после каникул может только предупредить.
      </p>
      {saved === null && !message ? (
        <p className="mt-3 inline-flex items-center gap-2 text-[13px] text-white/50">
          <Loader2 className="h-4 w-4 animate-spin" />
          Загружаю…
        </p>
      ) : (
        <div className="mt-4 flex flex-wrap gap-2">
          {options.map((month) => {
            const on = months.includes(month);
            const past = month < current;
            return (
              <button
                key={month}
                type="button"
                disabled={past && !on}
                onClick={() => setMonths((list) => (on ? list.filter((item) => item !== month) : [...list, month].sort()))}
                className={cn(
                  "h-9 rounded-xl border px-3.5 text-[13px] font-semibold capitalize transition disabled:opacity-35",
                  on ? "border-sky-300/50 bg-sky-400/20 text-sky-100" : "border-white/[0.12] text-white/65 hover:text-white",
                  month === current && !on && "border-white/30"
                )}
              >
                {on ? "❄ " : ""}
                {label(month)}
              </button>
            );
          })}
        </div>
      )}
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={!dirty || saving}
          onClick={() => void save()}
          className="inline-flex h-10 items-center gap-2 rounded-xl bg-sky-500/90 px-4 text-[13.5px] font-semibold text-white hover:bg-sky-500 disabled:opacity-40"
        >
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          Сохранить
        </button>
        {message ? <span className={cn("text-[13px]", message.ok ? "text-emerald-300" : "text-rose-300")}>{message.text}</span> : null}
      </div>
    </section>
  );
}
