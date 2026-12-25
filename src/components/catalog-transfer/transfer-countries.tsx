"use client";

import * as React from "react";
import { Check, X } from "lucide-react";

import { CIS_COUNTRIES, parseTerritories, territoriesText, type TerritoryMode } from "@/lib/catalog-transfer-territories";
import { COUNTRIES } from "@/lib/countries";
import { cn } from "@/lib/utils";

import { Choice, FieldError, INPUT, LINK, Reveal } from "./transfer-ui";

const MODES: Array<[TerritoryMode, string]> = [
  ["all", "Все страны"],
  ["only", "Только некоторые"],
  ["except", "Все, кроме некоторых"]
];
/** Russia and its neighbours are picked most often: they go first, the rest by the alphabet. */
const NAMES = [...CIS_COUNTRIES, ...COUNTRIES.map((item) => item.name).filter((name) => !CIS_COUNTRIES.includes(name)).sort((a, b) => a.localeCompare(b, "ru"))];

/** Where the release is available: everywhere, only in the picked countries, or everywhere but them. */
export function CountriesQuestion({ value, onChange, error }: { value: string; onChange: (value: string) => void; error?: string }) {
  const [query, setQuery] = React.useState("");
  const { mode, countries } = parseTerritories(value);
  const search = query.trim().toLowerCase().replace(/ё/gu, "е");
  const found = search ? NAMES.filter((name) => name.toLowerCase().replace(/ё/gu, "е").includes(search)) : NAMES;
  const set = (list: string[]) => onChange(territoriesText(mode, list));
  const toggle = (name: string) => set(countries.includes(name) ? countries.filter((item) => item !== name) : [...countries, name]);

  return (
    <div>
      <p className="text-[15px] font-semibold text-white">В каких странах доступен?</p>
      <p className="mt-0.5 text-[13.5px] leading-[1.5] text-white/45">Так же, как сейчас у прежнего дистрибьютора</p>
      <div className="mt-3 flex flex-wrap gap-2" role="radiogroup" aria-label="В каких странах доступен?">
        {MODES.map(([item, label]) => (
          // The list starts empty: «только» and «кроме» mean the opposite.
          <Choice key={item} active={mode === item} onClick={() => (mode === item ? undefined : onChange(territoriesText(item, [])))}>
            {label}
          </Choice>
        ))}
      </div>
      {mode === "all" ? null : (
        <Reveal key={mode}>
          <div className="pt-4">
            {countries.length > 0 ? (
              <ul aria-label="Выбранные страны" className="mb-3 flex max-h-36 flex-wrap gap-1.5 overflow-y-auto">
                {countries.map((name) => (
                  <li key={name}>
                    <button type="button" onClick={() => toggle(name)} aria-label={`Убрать: ${name}`} className="inline-flex h-8 items-center gap-1.5 rounded-full bg-white/[0.08] pl-3 pr-2 text-[13px] text-white transition-[background-color,transform] duration-150 active:scale-[0.97] [@media(hover:hover)]:hover:bg-white/[0.13]">
                      {name} <X className="h-3.5 w-3.5 text-white/45" />
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== "Enter") return;
                // Picks the only match instead of leaving the screen.
                event.preventDefault();
                if (search && found.length > 0) {
                  if (!countries.includes(found[0])) toggle(found[0]);
                  setQuery("");
                }
              }}
              aria-label="Найти страну"
              aria-invalid={error ? true : undefined}
              placeholder={mode === "only" ? "Найдите страну, где релиз доступен" : "Найдите страну, где релиза нет"}
              autoComplete="off"
              spellCheck={false}
              className={cn(INPUT, error && "border-rose-400/60 bg-rose-400/[0.06]")}
            />
            <div role="group" aria-label="Страны" className="mt-2 max-h-[228px] overflow-y-auto rounded-[14px] border border-white/[0.08] p-1.5">
              {found.map((name) => {
                const picked = countries.includes(name);
                return (
                  <button key={name} type="button" role="checkbox" aria-checked={picked} onClick={() => toggle(name)} className="flex h-9 w-full items-center gap-2.5 rounded-[10px] px-2.5 text-left text-[13.5px] text-white/80 [@media(hover:hover)]:hover:bg-white/[0.07]">
                    <span className={cn("grid h-[18px] w-[18px] shrink-0 place-items-center rounded-[6px] border transition-colors duration-150", picked ? "border-[#7b61ff] bg-[#7b61ff] text-white" : "border-white/20")}>{picked ? <Check className="h-3 w-3" /> : null}</span>
                    {name}
                  </button>
                );
              })}
              {found.length === 0 ? <p className="px-2.5 py-2 text-[13.5px] text-white/45">Такой страны нет в списке</p> : null}
            </div>
            <div className="mt-2 flex gap-4">
              <button type="button" onClick={() => set([...new Set([...countries, ...CIS_COUNTRIES])])} className={cn(LINK, "min-h-8 text-[13.5px]")}>
                Добавить все страны СНГ
              </button>
              {countries.length > 0 ? (
                <button type="button" onClick={() => set([])} className="min-h-8 text-[13.5px] text-white/45 transition-colors duration-150 [@media(hover:hover)]:hover:text-white">
                  Очистить
                </button>
              ) : null}
            </div>
          </div>
        </Reveal>
      )}
      <FieldError message={error} />
    </div>
  );
}
