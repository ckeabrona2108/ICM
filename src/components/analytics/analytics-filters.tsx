"use client";

import * as React from "react";
import { ChevronDown, Loader2, Search, X } from "lucide-react";

import { PlatformIcon, formatCountryName } from "@/components/analytics/analytics-ui";
import { cn } from "@/lib/utils";
import type { AnalyticsReleaseListItemResponse } from "@/lib/api/contracts";
import { normalizeAnalyticsPeriodDays } from "@/lib/analytics-period";

export interface AnalyticsFilterState {
  releaseId: string;
  country: string;
  upc: string;
  platform: string;
  days: number;
}

interface AnalyticsFiltersProps {
  value: AnalyticsFilterState;
  releases: AnalyticsReleaseListItemResponse[];
  /** Platform names for the tab row; empty hides the row. */
  platforms?: string[];
  /** Countries of the period, the largest first. */
  countries?: string[];
  selectedRelease?: AnalyticsReleaseListItemResponse | null;
  refreshing?: boolean;
  onChange: (next: AnalyticsFilterState) => void;
}

export const ANALYTICS_FILTER_PERIODS = [
  { days: 7, label: "Последние 7 дней" },
  { days: 30, label: "Последние 30 дней" },
  { days: 180, label: "Последние 6 месяцев" },
  { days: 365, label: "Последний год" }
] as const;

const fieldClass =
  "h-11 w-full rounded-[14px] border border-white/10 bg-white/[0.03] px-3.5 text-[13.5px] font-medium text-white outline-none transition-colors duration-150 placeholder:text-white/50 hover:border-white/20 focus:border-[#7b61ff]/60";

export const DEFAULT_ANALYTICS_FILTERS: AnalyticsFilterState = {
  releaseId: "",
  country: "",
  upc: "",
  platform: "",
  days: 30
};

export function AnalyticsFilters({ value, releases, platforms = [], countries = [], selectedRelease, refreshing, onChange }: AnalyticsFiltersProps) {
  const isDefault =
    !value.releaseId && !value.country && !value.upc && !value.platform && value.days === DEFAULT_ANALYTICS_FILTERS.days;
  const tabs = ["", ...platforms];

  return (
    <div className="space-y-4">
      {platforms.length ? (
        <div>
          <p className="text-[15px] font-semibold text-white">Площадки</p>
          {/* Text tabs: the picked platform is white with a violet line under it. */}
          <div role="tablist" aria-label="Площадка" className="-mx-1 mt-2 flex gap-1 overflow-x-auto pb-1 [scrollbar-width:none]">
            {tabs.map((platform) => {
              const active = value.platform === platform;
              return (
                <button
                  key={platform || "all"}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => onChange({ ...value, platform })}
                  className={cn(
                    "relative inline-flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-[15px] font-medium transition-colors duration-150",
                    active ? "text-white" : "text-white/60 [@media(hover:hover)]:hover:text-white/85"
                  )}
                >
                  {platform ? <PlatformIcon platform={platform} /> : null}
                  {platform || "Все"}
                  <span
                    aria-hidden
                    className={cn(
                      "absolute inset-x-3 -bottom-0.5 h-[2px] origin-left rounded-full bg-[#7b61ff] transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)]",
                      active ? "scale-x-100" : "scale-x-0"
                    )}
                  />
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 sm:p-5">
        <div className="flex items-center justify-between gap-3">
          <p className="flex items-center gap-2 text-[15px] font-semibold text-white">
            Фильтры
            {refreshing ? <Loader2 className="h-3.5 w-3.5 animate-spin text-white/60" aria-label="Обновляем" /> : null}
          </p>
          {!isDefault ? (
            <button
              type="button"
              onClick={() => onChange(DEFAULT_ANALYTICS_FILTERS)}
              className="inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium text-white/55 transition-colors hover:bg-white/[0.05] hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
              Сбросить
            </button>
          ) : null}
        </div>

        <div className="mt-3 grid gap-2.5 sm:grid-cols-2 xl:grid-cols-[220px_minmax(0,1fr)_minmax(0,1.2fr)_200px]">
          <SelectField
            label="Период"
            value={String(value.days)}
            onChange={(next) => onChange({ ...value, days: normalizeAnalyticsPeriodDays(Number(next)) })}
          >
            {ANALYTICS_FILTER_PERIODS.map((period) => (
              <option key={period.days} value={period.days}>{period.label}</option>
            ))}
          </SelectField>

          <SelectField label="Релиз" value={value.releaseId} onChange={(next) => onChange({ ...value, releaseId: next })}>
            <option value="">Все релизы</option>
            {releases.map((release) => (
              <option key={release.release_id} value={release.release_id}>{release.title}</option>
            ))}
          </SelectField>

          <label className="relative block">
            <span className="sr-only">Поиск по UPC</span>
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-white/50" />
            <input
              className={cn(fieldClass, "pl-10")}
              placeholder="Поиск по UPC"
              inputMode="numeric"
              value={value.upc}
              onChange={(event) => onChange({ ...value, upc: event.target.value })}
            />
          </label>

          <SelectField label="Страна" value={value.country} onChange={(next) => onChange({ ...value, country: next })}>
            <option value="">Все страны</option>
            {(value.country && !countries.includes(value.country) ? [value.country, ...countries] : countries).map((country) => (
              <option key={country} value={country}>{formatCountryName(country)}</option>
            ))}
          </SelectField>
        </div>

        {selectedRelease ? (
          <div key={selectedRelease.release_id} className="icm-menu-pop mt-3 flex items-center gap-2 rounded-full border border-[#7b61ff]/30 bg-[#7b61ff]/[0.08] py-1.5 pl-3.5 pr-1.5 text-[13px] text-white/80">
            <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-[#a78bfa]" />
            <span className="min-w-0 flex-1 truncate">
              Показан релиз <span className="font-semibold text-white">«{selectedRelease.title}»</span>
            </span>
            <button
              type="button"
              onClick={() => onChange({ ...value, releaseId: "" })}
              className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full px-2.5 text-[12.5px] font-medium text-white/60 transition-colors hover:bg-white/[0.06] hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
              Все релизы
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function SelectField({
  label,
  value,
  onChange,
  children
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  children: React.ReactNode;
}) {
  return (
    <label className="relative block">
      <span className="sr-only">{label}</span>
      <select
        aria-label={label}
        className={cn(fieldClass, "appearance-none pr-10 font-semibold")}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        {children}
      </select>
      <ChevronDown className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-white/60" />
    </label>
  );
}
