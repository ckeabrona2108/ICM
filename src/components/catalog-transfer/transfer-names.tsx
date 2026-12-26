"use client";

import * as React from "react";
import { flushSync } from "react-dom";
import { Plus, X } from "lucide-react";

import { cn } from "@/lib/utils";

import { FieldError, INPUT, LINK, Reveal } from "./transfer-ui";

export const NO_LYRICS = "Без слов";
const MAX_NAMES = 20;

/** «Иванов Иван, Петров Пётр» → separate names: the sheet keeps several people in one cell. */
export function splitNames(value: string): string[] {
  return value.split(",").map((name) => name.trim()).filter(Boolean);
}

const join = (rows: string[]) => rows.flatMap(splitNames).join(", ");

interface NamesQuestionProps {
  label: string;
  hint?: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  placeholder: string;
  /** «Добавить автора» */
  addLabel: string;
  /** Names already typed elsewhere: one press instead of typing again. */
  known?: string[];
  /** Offers «Без слов» in place of a name. */
  allowNone?: boolean;
}

/** A question with one or several people: a line per name. */
export function NamesQuestion({ label, hint, value, onChange, error, placeholder, addLabel, known = [], allowNone }: NamesQuestionProps) {
  const id = React.useId();
  const box = React.useRef<HTMLDivElement>(null);
  const [typed, setTyped] = React.useState<string[]>(() => splitNames(value));
  // The value changed outside (copied from another track): show that one.
  const current = join(typed) === value ? typed : splitNames(value);
  const rows = current.length > 0 ? current : [""];
  const none = value === NO_LYRICS;

  const apply = (next: string[]) => {
    setTyped(next);
    onChange(join(next));
  };
  const add = () => {
    const blank = rows.findIndex((row) => !row.trim());
    // At once, not after a timer: whatever is typed next must land in the new line.
    if (blank < 0) flushSync(() => setTyped([...rows, ""]));
    box.current?.querySelectorAll("input")[blank < 0 ? rows.length : blank]?.focus();
  };
  const pick = (name: string) => {
    if (none || name === NO_LYRICS) return apply([name]);
    const free = rows.findIndex((row) => !row.trim());
    apply(free >= 0 ? rows.map((row, index) => (index === free ? name : row)) : [...rows, name]);
  };
  const chosen = splitNames(value);
  // Only for a line that waits for a name (or to take «Без слов» back).
  const offers = none || rows.some((row) => !row.trim()) ? [...(allowNone && chosen.length === 0 ? [NO_LYRICS] : []), ...known.filter((name) => !chosen.includes(name)).slice(0, 3)] : [];

  return (
    <div>
      <label htmlFor={id} className="block text-[15px] font-semibold text-white">
        {label}
      </label>
      {hint ? (
        <p id={`${id}-hint`} className="mt-0.5 text-[13.5px] leading-[1.5] text-white/45">
          {hint}
        </p>
      ) : null}
      <div ref={box}>
        {rows.map((name, index) => {
          const line = (
            <div className="relative pt-2">
              <input
                id={index === 0 ? id : undefined}
                aria-label={index === 0 ? undefined : `${label} ${index + 1}`}
                aria-describedby={hint ? `${id}-hint` : undefined}
                aria-invalid={error && index === 0 ? true : undefined}
                value={name}
                onChange={(event) => apply(rows.map((row, i) => (i === index ? event.target.value : row)))}
                autoComplete="off"
                spellCheck={false}
                placeholder={index === 0 ? `напр. ${placeholder}` : "Ещё один"}
                className={cn(INPUT, rows.length > 1 && "pr-12", error && index === 0 && "border-rose-400/60 bg-rose-400/[0.06]")}
              />
              {rows.length > 1 ? (
                <button type="button" onClick={() => apply(rows.filter((_, i) => i !== index))} aria-label={`Убрать: ${name || `строка ${index + 1}`}`} className="absolute bottom-1.5 right-1.5 grid h-9 w-9 place-items-center rounded-full text-white/50 transition-[background-color,color,transform] duration-150 active:scale-[0.94] [@media(hover:hover)]:hover:bg-white/[0.07] [@media(hover:hover)]:hover:text-white">
                  <X className="h-4 w-4" />
                </button>
              ) : null}
            </div>
          );
          return (
            <div key={index}>
              {index === 0 ? line : <Reveal>{line}</Reveal>}
            </div>
          );
        })}
      </div>
      <FieldError message={error} />
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">
        {none || rows.length >= MAX_NAMES ? null : (
          <button type="button" onClick={add} className={cn(LINK, "min-h-8 text-[13.5px]")}>
            <Plus className="h-3.5 w-3.5" /> {addLabel}
          </button>
        )}
        {offers.map((name) => (
          <button key={name} type="button" onClick={() => pick(name)} className="min-h-8 text-left text-[13.5px] text-white/45 transition-[color,transform] duration-150 active:scale-[0.97] [@media(hover:hover)]:hover:text-white">
            {name}
          </button>
        ))}
      </div>
    </div>
  );
}
