"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { Calendar, ChevronLeft, ChevronRight, X } from "lucide-react";

import { cn } from "@/lib/utils";

const MONTHS = ["Январь", "Февраль", "Март", "Апрель", "Май", "Июнь", "Июль", "Август", "Сентябрь", "Октябрь", "Ноябрь", "Декабрь"];
const WEEKDAYS = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];
const POPOVER_WIDTH = 304;

function toIso(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function parseIso(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/u.exec(value.trim());
  return match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : null;
}

function formatRu(value: string): string {
  const date = parseIso(value);
  if (!date) return "";
  return `${String(date.getDate()).padStart(2, "0")}.${String(date.getMonth() + 1).padStart(2, "0")}.${date.getFullYear()}`;
}

/** Six full weeks from Monday, with the neighbouring months' days, so the grid never changes height. */
function monthCells(year: number, month: number): Date[] {
  const first = new Date(year, month, 1);
  const lead = (first.getDay() + 6) % 7;
  return Array.from({ length: 42 }, (_, index) => new Date(year, month, index - lead + 1));
}

/**
 * Date field with our own calendar (the browser's native one looks different in every browser and
 * Safari's is tiny). Value is YYYY-MM-DD or "" for none.
 */
export function DateField({
  value,
  onChange,
  placeholder,
  min,
  max,
  className,
  pickYear = false,
  invalid = false
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  /** First / last day that can be picked, YYYY-MM-DD. */
  min?: string;
  max?: string;
  className?: string;
  /** The calendar's title opens a list of years, then months: for dates far in the past. */
  pickYear?: boolean;
  invalid?: boolean;
}) {
  const triggerRef = React.useRef<HTMLButtonElement | null>(null);
  const popoverRef = React.useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = React.useState(false);
  const [mounted, setMounted] = React.useState(false);
  const [position, setPosition] = React.useState<{ top: number; left: number; above: boolean } | null>(null);
  const [view, setView] = React.useState<"days" | "months" | "years">("days");
  const selected = parseIso(value);
  const [anchor, setAnchor] = React.useState(() => {
    const base = selected ?? new Date();
    return new Date(base.getFullYear(), base.getMonth(), 1);
  });

  React.useEffect(() => setMounted(true), []);

  const place = React.useCallback(() => {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const height = 372;
    const above = rect.bottom + 8 + height > window.innerHeight && rect.top - 8 - height > 0;
    const left = Math.min(Math.max(8, rect.left), window.innerWidth - POPOVER_WIDTH - 8);
    setPosition({ top: above ? rect.top - 8 - height : rect.bottom + 8, left, above });
  }, []);

  const openPicker = () => {
    const base = selected ?? new Date();
    setAnchor(new Date(base.getFullYear(), base.getMonth(), 1));
    setView("days");
    place();
    setOpen(true);
  };

  React.useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Node;
      if (popoverRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    const onMove = () => place();
    document.addEventListener("pointerdown", onPointer);
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", onMove);
    window.addEventListener("scroll", onMove, true);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onMove);
      window.removeEventListener("scroll", onMove, true);
    };
  }, [open, place]);

  const pick = (iso: string) => {
    onChange(iso);
    setOpen(false);
  };

  const todayIso = toIso(new Date());
  const cells = monthCells(anchor.getFullYear(), anchor.getMonth());
  const outOfRange = (iso: string) => Boolean((min && iso < min) || (max && iso > max));
  const display = formatRu(value);
  const lastYear = (parseIso(max ?? "") ?? new Date()).getFullYear();
  const years = pickYear ? Array.from({ length: lastYear - (parseIso(min ?? "")?.getFullYear() ?? 1950) + 1 }, (_, index) => lastYear - index) : [];

  return (
    <div className={cn("relative", className)}>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => (open ? setOpen(false) : openPicker())}
        aria-haspopup="dialog"
        aria-expanded={open}
        data-invalid={invalid || undefined}
        aria-label={display ? `${placeholder}: ${display}` : placeholder}
        className={cn(
          "ux-control flex h-11 w-full items-center gap-2 rounded-[14px] px-3.5 text-left text-[14px] font-medium outline-none transition-[border-color,transform] duration-150 active:scale-[0.99]",
          invalid && "!border-rose-400/60",
          open && "border-[#7b61ff]/60"
        )}
      >
        <span className={cn("min-w-0 flex-1 truncate tabular-nums", display ? "text-white" : "text-white/40")}>
          {display || placeholder}
        </span>
        {display ? (
          <span
            role="button"
            tabIndex={0}
            aria-label="Сбросить дату"
            onClick={(event) => {
              event.stopPropagation();
              onChange("");
            }}
            onKeyDown={(event) => {
              if (event.key !== "Enter" && event.key !== " ") return;
              event.preventDefault();
              event.stopPropagation();
              onChange("");
            }}
            className="-mr-1 grid h-6 w-6 shrink-0 place-items-center rounded-full text-white/45 transition-colors hover:bg-white/[0.08] hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </span>
        ) : (
          <Calendar className="h-3.5 w-3.5 shrink-0 text-white/40" />
        )}
      </button>

      {mounted && open && position
        ? createPortal(
            <div
              ref={popoverRef}
              role="dialog"
              aria-label={placeholder}
              style={{ top: position.top, left: position.left, width: POPOVER_WIDTH, transformOrigin: position.above ? "bottom left" : "top left" }}
              className="icm-date-popover fixed z-[300] rounded-[20px] border border-white/[0.08] bg-[#17181f] p-3 shadow-[0_24px_60px_-20px_rgba(0,0,0,0.85),inset_0_1px_0_rgba(255,255,255,0.04)]"
            >
              <div className="flex items-center justify-between px-1 pb-2">
                <button
                  type="button"
                  onClick={() => setAnchor(new Date(anchor.getFullYear(), anchor.getMonth() - 1, 1))}
                  aria-label="Предыдущий месяц"
                  className="grid h-8 w-8 place-items-center rounded-full text-white/60 transition-[background-color,color,transform] duration-150 hover:bg-white/[0.07] hover:text-white active:scale-[0.94]"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                {pickYear ? (
                  <button
                    type="button"
                    onClick={() => setView(view === "days" ? "years" : "days")}
                    aria-label="Выбрать год и месяц"
                    aria-expanded={view !== "days"}
                    className="flex h-8 items-center gap-1.5 rounded-full px-3 text-[14px] font-semibold text-white transition-[background-color,transform] duration-150 hover:bg-white/[0.07] active:scale-[0.97]"
                  >
                    {MONTHS[anchor.getMonth()]} <span className="text-white/40">{anchor.getFullYear()}</span>
                    <ChevronRight className={cn("h-3.5 w-3.5 text-white/40", view === "days" ? "rotate-90" : "-rotate-90")} />
                  </button>
                ) : (
                  <p className="text-[14px] font-semibold text-white">
                    {MONTHS[anchor.getMonth()]} <span className="text-white/40">{anchor.getFullYear()}</span>
                  </p>
                )}
                <button
                  type="button"
                  onClick={() => setAnchor(new Date(anchor.getFullYear(), anchor.getMonth() + 1, 1))}
                  aria-label="Следующий месяц"
                  className="grid h-8 w-8 place-items-center rounded-full text-white/60 transition-[background-color,color,transform] duration-150 hover:bg-white/[0.07] hover:text-white active:scale-[0.94]"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>

              {view === "years" ? (
                <div className="grid h-[242px] grid-cols-4 content-start gap-1 overflow-y-auto">
                  {years.map((year) => (
                    <button
                      key={year}
                      type="button"
                      onClick={() => {
                        setAnchor(new Date(year, anchor.getMonth(), 1));
                        setView("months");
                      }}
                      className={cn("h-10 rounded-[11px] text-[13.5px] font-medium tabular-nums transition-colors duration-150", year === anchor.getFullYear() ? "bg-white/[0.1] text-white" : "text-white/75 hover:bg-white/[0.07] hover:text-white")}
                    >
                      {year}
                    </button>
                  ))}
                </div>
              ) : view === "months" ? (
                <div className="grid h-[242px] grid-cols-3 content-start gap-1">
                  {MONTHS.map((month, index) => (
                    <button
                      key={month}
                      type="button"
                      disabled={outOfRange(toIso(new Date(anchor.getFullYear(), index, 1))) && outOfRange(toIso(new Date(anchor.getFullYear(), index + 1, 0)))}
                      onClick={() => {
                        setAnchor(new Date(anchor.getFullYear(), index, 1));
                        setView("days");
                      }}
                      className="h-14 rounded-[11px] text-[13.5px] font-medium text-white/75 transition-colors duration-150 hover:bg-white/[0.07] hover:text-white disabled:pointer-events-none disabled:text-white/20"
                    >
                      {month}
                    </button>
                  ))}
                </div>
              ) : (
              <div className="grid grid-cols-7 text-center">
                {WEEKDAYS.map((day, index) => (
                  <span key={day} className={cn("pb-1.5 text-[11px] font-medium uppercase tracking-[0.04em]", index > 4 ? "text-white/30" : "text-white/40")}>
                    {day}
                  </span>
                ))}
                {cells.map((day) => {
                  const iso = toIso(day);
                  const inMonth = day.getMonth() === anchor.getMonth();
                  const isSelected = iso === value;
                  const isToday = iso === todayIso;
                  const disabled = outOfRange(iso);
                  return (
                    <button
                      key={iso}
                      type="button"
                      disabled={disabled}
                      onClick={() => pick(iso)}
                      aria-pressed={isSelected}
                      aria-label={formatRu(iso)}
                      className={cn(
                        "mx-auto grid h-9 w-9 place-items-center rounded-[11px] text-[13.5px] font-medium tabular-nums transition-[background-color,color,transform] duration-150 active:scale-[0.94]",
                        isSelected
                          ? "bg-[#7b61ff] font-semibold text-white shadow-[0_6px_18px_-8px_rgba(123,97,255,0.9)]"
                          : disabled
                            ? "cursor-not-allowed text-white/15"
                            : inMonth
                              ? "text-white/85 hover:bg-white/[0.07] hover:text-white"
                              : "text-white/25 hover:bg-white/[0.05]",
                        isToday && !isSelected && "text-[#a99bff] ring-1 ring-inset ring-[#7b61ff]/45"
                      )}
                    >
                      {day.getDate()}
                    </button>
                  );
                })}
              </div>
              )}

              <div className="mt-2 flex items-center justify-between border-t border-white/[0.06] px-1 pt-2.5">
                <button
                  type="button"
                  disabled={outOfRange(todayIso)}
                  onClick={() => pick(todayIso)}
                  className="rounded-full px-3 py-1.5 text-[13px] font-semibold text-[#a99bff] transition-colors hover:bg-[#7b61ff]/[0.12] disabled:opacity-30"
                >
                  Сегодня
                </button>
                {value ? (
                  <button
                    type="button"
                    onClick={() => pick("")}
                    className="rounded-full px-3 py-1.5 text-[13px] font-medium text-white/55 transition-colors hover:bg-white/[0.06] hover:text-white"
                  >
                    Сбросить
                  </button>
                ) : null}
              </div>
            </div>,
            document.body
          )
        : null}
    </div>
  );
}
