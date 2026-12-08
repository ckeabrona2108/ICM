"use client";

import * as React from "react";
import { CalendarPlus, ChevronLeft, ChevronRight, Loader2, Minus, Plus, Repeat, Trash2, Wand2 } from "lucide-react";

import { repeatDates, type StudioSlot, windowStartTimes } from "@/lib/partner-studio";
import { cn } from "@/lib/utils";

import {
  dateTitle,
  formatDuration,
  groupByDay,
  monthGrid,
  monthTitle,
  moscowToday,
  sendJson,
  shiftMonth,
  slotMinutes,
  slotTimeRange,
  WEEKDAYS,
  weekdayOf
} from "./studio-ui";

const panelClass = "rounded-[24px] border border-white/[0.07] bg-white/[0.03] p-4 sm:p-5";
const fieldClass =
  "h-11 w-full rounded-xl border border-white/[0.12] bg-black/25 px-3 text-[14px] text-white outline-none focus:border-white/30";
const labelClass = "mb-1 block text-[12px] text-white/55";

const DURATIONS = [60, 90, 120, 180, 240, 300, 360, 480];
const GAPS = [0, 15, 30, 60];
const PRESETS = [
  { label: "Утро", start: "10:00", count: 2 },
  { label: "День", start: "12:00", count: 3 },
  { label: "Вечер", start: "18:00", count: 2 },
  { label: "Ночь", start: "22:00", count: 1 },
  { label: "Весь день", start: "10:00", count: 6 }
];

const STATUS_STYLE: Record<StudioSlot["status"], string> = {
  free: "border-white/[0.1] bg-black/20 text-white/85",
  booked: "border-amber-300/30 bg-amber-400/10 text-amber-100",
  confirmed: "border-emerald-300/30 bg-emerald-400/10 text-emerald-100",
  done: "border-sky-300/25 bg-sky-400/10 text-sky-100",
  no_show: "border-rose-300/25 bg-rose-400/10 text-rose-100"
};

const STATUS_LABEL: Record<StudioSlot["status"], string> = {
  free: "Свободно",
  booked: "Ждёт ответа",
  confirmed: "Подтверждена",
  done: "Прошла",
  no_show: "Не пришли"
};

/**
 * The partner's calendar: a month with free and booked windows per day; picking a day shows its
 * windows and opens new ones — several in a row with a break, on this day or repeated by weekday.
 */
export function StudioCalendar({
  slots,
  defaultMinutes,
  accent,
  onSlots,
  onMessage,
  onOpenBooking
}: {
  slots: StudioSlot[];
  defaultMinutes: number;
  accent: string;
  onSlots: (slots: StudioSlot[]) => void;
  onMessage: (message: { ok: boolean; text: string } | null) => void;
  onOpenBooking: (slot: StudioSlot) => void;
}) {
  const today = moscowToday();
  const [month, setMonth] = React.useState(today.slice(0, 7));
  const [selected, setSelected] = React.useState(today);
  const [start, setStart] = React.useState("12:00");
  const [count, setCount] = React.useState(3);
  const [minutes, setMinutes] = React.useState(defaultMinutes);
  const [gap, setGap] = React.useState(30);
  const [repeat, setRepeat] = React.useState(false);
  const [weekdays, setWeekdays] = React.useState<number[]>([weekdayOf(today)]);
  const [weeks, setWeeks] = React.useState(4);
  const [busy, setBusy] = React.useState<string | null>(null);

  const byDay = React.useMemo(() => groupByDay(slots), [slots]);
  const daySlots = byDay.get(selected) ?? [];
  const times = windowStartTimes({ start, count, minutes, gapMinutes: gap });
  const dates = (repeat ? repeatDates({ from: selected, weekdays, weeks }) : [selected]).filter((date) => date >= today);
  const total = times.length * dates.length;

  const pick = (date: string) => {
    setSelected(date);
    if (!repeat) setWeekdays([weekdayOf(date)]);
  };

  const open = async () => {
    if (total === 0) return;
    setBusy("open");
    onMessage(null);
    try {
      const payload = await sendJson<{ added: number; slots: StudioSlot[] }>("/api/partner/studio/slots", "POST", {
        dates,
        times: times.join(", "),
        minutes
      });
      onSlots(payload.slots);
      onMessage({ ok: true, text: `Открыто окон: ${payload.added}.` });
    } catch (error) {
      onMessage({ ok: false, text: error instanceof Error ? error.message : "Не удалось открыть окна." });
    } finally {
      setBusy(null);
    }
  };

  const remove = async (slot: StudioSlot) => {
    setBusy(slot.id);
    onMessage(null);
    try {
      const payload = await sendJson<{ slots: StudioSlot[] }>(`/api/partner/studio/slots/${slot.id}`, "PATCH", { action: "remove" });
      onSlots(payload.slots);
    } catch (error) {
      onMessage({ ok: false, text: error instanceof Error ? error.message : "Не удалось убрать окно." });
    } finally {
      setBusy(null);
    }
  };

  const closeDay = async () => {
    if (!window.confirm(`Убрать все свободные окна ${dateTitle(selected)}? Записи останутся.`)) return;
    setBusy("day");
    onMessage(null);
    try {
      const payload = await sendJson<{ removed: number; slots: StudioSlot[] }>(`/api/partner/studio/slots?date=${selected}`, "DELETE");
      onSlots(payload.slots);
      onMessage({ ok: true, text: `Убрано окон: ${payload.removed}.` });
    } catch (error) {
      onMessage({ ok: false, text: error instanceof Error ? error.message : "Не удалось закрыть день." });
    } finally {
      setBusy(null);
    }
  };

  const freeOnDay = daySlots.filter((slot) => slot.status === "free").length;

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1.25fr)_minmax(340px,1fr)]">
      <section className={panelClass}>
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-[18px] font-semibold capitalize text-white">{monthTitle(month)}</h3>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setMonth(today.slice(0, 7));
                pick(today);
              }}
              className="h-9 rounded-xl border border-white/[0.1] px-3 text-[12.5px] font-semibold text-white/70 hover:text-white"
            >
              Сегодня
            </button>
            <button
              type="button"
              aria-label="Предыдущий месяц"
              onClick={() => setMonth((value) => shiftMonth(value, -1))}
              className="grid h-9 w-9 place-items-center rounded-xl border border-white/[0.1] text-white/70 hover:text-white"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              aria-label="Следующий месяц"
              onClick={() => setMonth((value) => shiftMonth(value, 1))}
              className="grid h-9 w-9 place-items-center rounded-xl border border-white/[0.1] text-white/70 hover:text-white"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-7 gap-1.5 text-center text-[11.5px] font-semibold uppercase tracking-wide text-white/40">
          {WEEKDAYS.map((day) => (
            <span key={day}>{day}</span>
          ))}
        </div>
        <div className="mt-1.5 space-y-1.5">
          {monthGrid(month).map((week, index) => (
            <div key={index} className="grid grid-cols-7 gap-1.5">
              {week.map((date, cell) => {
                if (!date) return <span key={cell} />;
                const list = byDay.get(date) ?? [];
                const free = list.filter((slot) => slot.status === "free").length;
                const waiting = list.filter((slot) => slot.status === "booked").length;
                const booked = list.length - free - waiting;
                const past = date < today;
                const active = date === selected;
                return (
                  <button
                    key={date}
                    type="button"
                    onClick={() => pick(date)}
                    className={cn(
                      "relative flex min-h-[64px] flex-col items-start justify-between rounded-2xl border p-2 text-left transition sm:min-h-[76px]",
                      active ? "border-transparent text-white" : "border-white/[0.06] bg-black/15 text-white/85 hover:border-white/20",
                      past && !active && "opacity-45",
                      repeat && !active && !past && weekdays.includes(weekdayOf(date)) && "border-dashed border-white/25"
                    )}
                    style={active ? { background: `${accent}33`, boxShadow: `inset 0 0 0 1.5px ${accent}` } : undefined}
                  >
                    <span className={cn("text-[14px] font-semibold tabular-nums", date === today && "rounded-md px-1.5 text-white")} style={date === today ? { background: accent } : undefined}>
                      {Number(date.slice(8))}
                    </span>
                    <span className="flex flex-wrap gap-1">
                      {free > 0 ? <Dot tone="free" value={free} accent={accent} /> : null}
                      {waiting > 0 ? <Dot tone="waiting" value={waiting} accent={accent} /> : null}
                      {booked > 0 ? <Dot tone="booked" value={booked} accent={accent} /> : null}
                    </span>
                  </button>
                );
              })}
            </div>
          ))}
        </div>
        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-white/50">
          <Legend color={accent} label="свободные окна" />
          <Legend color="#fbbf24" label="ждут ответа" />
          <Legend color="#34d399" label="записи" />
        </div>
      </section>

      <div className="space-y-4">
        <section className={panelClass}>
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[12px] font-semibold uppercase tracking-[0.12em] text-white/45">Выбран день</p>
              <h3 className="mt-0.5 text-[17px] font-semibold capitalize text-white">{dateTitle(selected)}</h3>
            </div>
            {freeOnDay > 0 ? (
              <button
                type="button"
                disabled={busy === "day"}
                onClick={() => void closeDay()}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.1] px-2.5 text-[12px] font-semibold text-white/60 hover:text-rose-200 disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Закрыть день
              </button>
            ) : null}
          </div>
          {daySlots.length === 0 ? (
            <p className="mt-3 text-[13px] text-white/45">{selected < today ? "В этот день окон не было." : "Окон пока нет — откройте ниже."}</p>
          ) : (
            <div className="mt-3 space-y-1.5">
              {daySlots.map((slot) => (
                <div key={slot.id} className={cn("flex items-center gap-2 rounded-xl border px-3 py-2", STATUS_STYLE[slot.status])}>
                  <span className="text-[13.5px] font-semibold tabular-nums">{slotTimeRange(slot)}</span>
                  <span className="text-[11.5px] opacity-60">{formatDuration(slotMinutes(slot))}</span>
                  <span className="min-w-0 flex-1 truncate text-right text-[12.5px]">
                    {slot.status === "free" ? (
                      <span className="opacity-60">свободно</span>
                    ) : (
                      <button type="button" onClick={() => onOpenBooking(slot)} className="font-semibold underline-offset-2 hover:underline">
                        {slot.artistName || slot.clientName} · {STATUS_LABEL[slot.status].toLowerCase()}
                      </button>
                    )}
                  </span>
                  {slot.status === "free" && slot.startsAt > new Date().toISOString() ? (
                    <button
                      type="button"
                      aria-label="Убрать окно"
                      disabled={busy === slot.id}
                      onClick={() => void remove(slot)}
                      className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-white/40 hover:bg-white/[0.06] hover:text-rose-300"
                    >
                      {busy === slot.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                    </button>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </section>

        <section className={panelClass}>
          <h3 className="flex items-center gap-2 text-[16px] font-semibold text-white">
            <CalendarPlus className="h-4.5 w-4.5" style={{ color: accent }} />
            Открыть окна
          </h3>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => {
                  setStart(preset.start);
                  setCount(preset.count);
                }}
                className={cn(
                  "inline-flex h-8 items-center gap-1 rounded-full border px-3 text-[12.5px] font-semibold transition",
                  start === preset.start && count === preset.count ? "border-transparent text-white" : "border-white/[0.1] text-white/65 hover:text-white"
                )}
                style={start === preset.start && count === preset.count ? { background: accent } : undefined}
              >
                <Wand2 className="h-3 w-3" />
                {preset.label}
              </button>
            ))}
          </div>

          <div className="mt-3 grid grid-cols-2 gap-3">
            <label className="block">
              <span className={labelClass}>Первое окно с</span>
              <input type="time" step={900} value={start} onChange={(event) => setStart(event.target.value)} className={fieldClass} />
            </label>
            <div>
              <span className={labelClass}>Сколько окон</span>
              <div className="flex h-11 items-center justify-between rounded-xl border border-white/[0.12] bg-black/25 px-1.5">
                <button type="button" aria-label="Меньше" onClick={() => setCount((value) => Math.max(1, value - 1))} className="grid h-8 w-8 place-items-center rounded-lg text-white/70 hover:bg-white/[0.06]">
                  <Minus className="h-4 w-4" />
                </button>
                <span className="text-[16px] font-semibold tabular-nums text-white">{count}</span>
                <button type="button" aria-label="Больше" onClick={() => setCount((value) => Math.min(12, value + 1))} className="grid h-8 w-8 place-items-center rounded-lg text-white/70 hover:bg-white/[0.06]">
                  <Plus className="h-4 w-4" />
                </button>
              </div>
            </div>
            <label className="block">
              <span className={labelClass}>Длина окна</span>
              <select value={minutes} onChange={(event) => setMinutes(Number(event.target.value))} className={fieldClass}>
                {DURATIONS.map((value) => (
                  <option key={value} value={value}>
                    {formatDuration(value)}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className={labelClass}>Перерыв между</span>
              <select value={gap} onChange={(event) => setGap(Number(event.target.value))} className={fieldClass}>
                {GAPS.map((value) => (
                  <option key={value} value={value}>
                    {value === 0 ? "без перерыва" : formatDuration(value)}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="mt-3 flex flex-wrap gap-1.5">
            {times.map((time, index) => {
              const [hours, mins] = time.split(":").map(Number);
              const end = hours * 60 + mins + minutes;
              return (
                <span key={time + index} className="rounded-lg border border-white/[0.1] bg-black/25 px-2.5 py-1 text-[12.5px] font-semibold tabular-nums text-white/85">
                  {time}–{String(Math.floor(end / 60) % 24).padStart(2, "0")}:{String(end % 60).padStart(2, "0")}
                </span>
              );
            })}
            {times.length < count ? <span className="text-[12px] text-amber-200/80">остальные не помещаются до полуночи</span> : null}
          </div>

          <div className="mt-4 rounded-2xl border border-white/[0.07] bg-black/20 p-3">
            <label className="flex cursor-pointer items-center gap-2 text-[13.5px] font-semibold text-white/85">
              <input
                type="checkbox"
                checked={repeat}
                onChange={(event) => {
                  setRepeat(event.target.checked);
                  if (event.target.checked && weekdays.length === 0) setWeekdays([weekdayOf(selected)]);
                }}
                className="h-4 w-4 accent-current"
              />
              <Repeat className="h-4 w-4 text-white/50" />
              Повторять по дням недели
            </label>
            {repeat ? (
              <div className="mt-3 space-y-3">
                <div className="flex flex-wrap gap-1.5">
                  {WEEKDAYS.map((label, index) => {
                    const weekday = index + 1;
                    const on = weekdays.includes(weekday);
                    return (
                      <button
                        key={label}
                        type="button"
                        onClick={() => setWeekdays((current) => (on ? current.filter((item) => item !== weekday) : [...current, weekday]))}
                        className={cn("h-9 w-10 rounded-xl border text-[12.5px] font-semibold transition", on ? "border-transparent text-white" : "border-white/[0.1] text-white/55")}
                        style={on ? { background: accent } : undefined}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
                <label className="flex items-center gap-2 text-[13px] text-white/65">
                  на
                  <select value={weeks} onChange={(event) => setWeeks(Number(event.target.value))} className={cn(fieldClass, "h-9 w-auto")}>
                    {[1, 2, 3, 4, 6, 8].map((value) => (
                      <option key={value} value={value}>
                        {value} {value === 1 ? "неделю" : value < 5 ? "недели" : "недель"}
                      </option>
                    ))}
                  </select>
                  с выбранного дня
                </label>
              </div>
            ) : null}
          </div>

          <button
            type="button"
            disabled={busy === "open" || total === 0}
            onClick={() => void open()}
            className="mt-4 inline-flex h-12 w-full items-center justify-center gap-2 rounded-2xl text-[14.5px] font-semibold text-white transition hover:opacity-90 disabled:opacity-50"
            style={{ background: accent }}
          >
            {busy === "open" ? <Loader2 className="h-4 w-4 animate-spin" /> : <CalendarPlus className="h-4 w-4" />}
            {total === 0
              ? selected < today
                ? "Этот день уже прошёл"
                : "Выберите дни"
              : dates.length > 1
                ? `Открыть ${total} окон · ${dates.length} дн.`
                : `Открыть ${total} ${total === 1 ? "окно" : total < 5 ? "окна" : "окон"}`}
          </button>
        </section>
      </div>
    </div>
  );
}

function Dot({ tone, value, accent }: { tone: "free" | "waiting" | "booked"; value: number; accent: string }) {
  const color = tone === "free" ? accent : tone === "waiting" ? "#fbbf24" : "#34d399";
  return (
    <span className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1 text-[10.5px] font-bold tabular-nums" style={{ background: color, color: tone === "free" ? "#fff" : "rgba(0,0,0,0.8)" }}>
      {value}
    </span>
  );
}

function Legend({ color, label }: { color: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="h-2.5 w-2.5 rounded-full" style={{ background: color }} />
      {label}
    </span>
  );
}
