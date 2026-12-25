"use client";

import * as React from "react";
import { Check, Minus, Search, X } from "lucide-react";

import { CIS_CODES, countryLabel, flagEmoji, RELEASE_COUNTRIES } from "@/lib/countries";
import { itunesSummary, plural, readReleaseDelivery, shortList } from "@/lib/release-delivery";
import {
  checkItunesSettings,
  DEFAULT_ITUNES_SETTINGS,
  ITUNES_LOW_PRICE_COUNTRIES,
  ITUNES_LOW_PRICES,
  ITUNES_TRACK_PRICES,
  maxReleasePrice,
  NO_TRACK_PRICE,
  releasePriceChoices,
  type ItunesSettings
} from "@/lib/release-itunes";
import { allReleasePlatformCodes, getReleasePlatformLabel, RELEASE_PLATFORM_GROUPS } from "@/lib/release-platforms";
import { cn } from "@/lib/utils";

import { ReleaseDatePicker } from "./release-date-picker";
import { useStepNumber } from "./step-number";
import { SaveStoreTemplate, StoreTemplateList, useStoreTemplates } from "./store-templates";
import { useWizard } from "./wizard-context";
import { FieldLabel, Select, TextInput, WizardCard } from "./wizard-ui";

const normalize = (value: string) => value.trim().toLowerCase().replace(/ё/gu, "е");
const FOCUS = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b8a8ff]";

/** The native box is grey on the dark card, so its look is drawn here; the input itself stays. */
const TICK_BOX =
  "h-5 w-5 cursor-pointer appearance-none rounded-md border border-white/25 bg-white/[0.04] transition-colors hover:border-white/45 checked:border-[#7b61ff] checked:bg-[#7b61ff] indeterminate:border-[#7b61ff] indeterminate:bg-[#7b61ff]";

export function StoresStep() {
  const templates = useStoreTemplates();
  return (
    <div className="space-y-5">
      <PlatformsSection templates={<StoreTemplateList state={templates} />} />
      <TerritoriesSection />
      <SaveStoreTemplate state={templates} />
    </div>
  );
}

function PlatformsSection({ templates }: { templates: React.ReactNode }) {
  const stepLabel = useStepNumber("stores", "Шаг 5");
  const { data, patch, set } = useWizard();
  const [query, setQuery] = React.useState("");
  const some = data.platformMode === "selected";
  const chosen = new Set(data.platforms);
  const { platforms } = readReleaseDelivery(data);
  const found = RELEASE_PLATFORM_GROUPS.map((group) => ({
    ...group,
    shown: group.codes.filter((code) => normalize(getReleasePlatformLabel(code)).includes(normalize(query)))
  })).filter((group) => group.shown.length > 0);

  const setCodes = (codes: string[], on: boolean) =>
    set("platforms", allReleasePlatformCodes.filter((code) => (codes.includes(code) ? on : chosen.has(code))));

  return (
    <section className="space-y-6" data-wizard-anchor="info-platforms">
      <div className="space-y-2">
        <p className="text-[13px] font-medium text-white/45">{stepLabel}</p>
        <h3 className="text-[30px] font-black tracking-[-0.03em] text-white">Площадки распространения</h3>
        <p className="text-[15px] text-[var(--ux-text-secondary)]">Выберите сервисы и страны доставки релиза.</p>
      </div>
      {templates}
      <WizardCard className="!p-0">
        <CardHead title="Площадки" count={`${some ? platforms.count : platforms.total} из ${platforms.total}`} />
        <div className="space-y-4 p-5 sm:p-6">
          <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Площадки">
            <Mode checked={!some} onClick={() => patch({ platformMode: "all", platforms: [] })} label="На всех площадках" />
            <Mode
              checked={some}
              // Everything is ticked first: the artist takes off the few stores they don't want.
              onClick={() => (some ? undefined : patch({ platformMode: "selected", platforms: [...allReleasePlatformCodes] }))}
              label="Только на некоторых"
            />
          </div>

          {some ? (
            <>
              <Note tone={platforms.all ? "plain" : "warn"}>
                {platforms.count === 0 ? (
                  "Выберите хотя бы одну площадку."
                ) : platforms.all ? (
                  "Сейчас отмечены все. Снимите те, на которые релиз отправлять не нужно."
                ) : (
                  <>
                    <b className="font-semibold">
                      Не отправляем на {platforms.excluded.length} {plural(platforms.excluded.length, "площадку", "площадки", "площадок")}:
                    </b>{" "}
                    {shortList(platforms.excluded, 10)}
                  </>
                )}
              </Note>
              <SearchField value={query} onChange={setQuery} placeholder="Найти площадку" />
              <div className="divide-y divide-white/[0.08]">
                {found.map((group) => {
                  const count = group.codes.filter((code) => chosen.has(code)).length;
                  return (
                    <div key={group.id} className="py-4 first:pt-0 last:pb-0">
                      <Tick
                        checked={count === group.codes.length}
                        partly={count > 0 && count < group.codes.length}
                        onChange={(on) => setCodes(group.codes, on)}
                      >
                        <span className="text-[14px] font-semibold text-white">{group.label}</span>{" "}
                        <span className="text-[12.5px] tabular-nums text-white/50">
                          {count} из {group.codes.length}
                        </span>
                      </Tick>
                      {group.hint ? <p className="pl-8 text-[12.5px] leading-5 text-white/50">{group.hint}</p> : null}
                      <div className="mt-1 grid gap-x-4 pl-8 sm:grid-cols-2 lg:grid-cols-3">
                        {group.shown.map((code) => (
                          <Tick key={code} checked={chosen.has(code)} onChange={(on) => setCodes([code], on)}>
                            <span className={cn("text-[13.5px]", chosen.has(code) ? "text-white/85" : "text-white/45 line-through")}>
                              {getReleasePlatformLabel(code)}
                            </span>
                          </Tick>
                        ))}
                      </div>
                    </div>
                  );
                })}
                {found.length === 0 ? <p className="py-3 text-[13.5px] text-white/55">Такой площадки нет в списке.</p> : null}
              </div>
            </>
          ) : null}
        </div>
      </WizardCard>
    </section>
  );
}

const TERRITORY_MODES = [
  ["all", "Во всех странах"],
  ["selected", "Только в выбранных"],
  ["exclude", "Во всех, кроме"],
  ["cis", "Только в СНГ"]
] as const;

function TerritoriesSection() {
  const { data, set, patch } = useWizard();
  const [query, setQuery] = React.useState("");
  const { territories } = readReleaseDelivery(data);
  const mode = data.territoryMode;
  const picking = mode === "selected" || mode === "exclude";
  const chosen = data.territoryCountries;
  const shown = RELEASE_COUNTRIES.filter((item) => normalize(item.name).includes(normalize(query)));

  const choose = (next: typeof mode) => {
    if (next === mode) return;
    // The list meant the opposite in the other mode, and the CIS list was never picked by hand.
    patch({ territoryMode: next, territoryCountries: next === "cis" ? [...CIS_CODES] : [] });
  };
  const toggle = (code: string) => set("territoryCountries", chosen.includes(code) ? chosen.filter((item) => item !== code) : [...chosen, code]);

  return (
    <div data-wizard-anchor="info-territories">
      <WizardCard className="!p-0">
        <CardHead title="Страны" count={territories.all ? "Все" : mode === "exclude" ? `Кроме ${chosen.length}` : String(territories.countries.length)} />
        <div className="space-y-4 p-5 sm:p-6">
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4" role="radiogroup" aria-label="Страны">
            {TERRITORY_MODES.map(([value, label]) => (
              <Mode key={value} checked={mode === value} onClick={() => choose(value)} label={label} />
            ))}
          </div>

          {mode === "cis" ? <Note tone="plain">Релиз выйдет только здесь: {territories.countries.join(", ")}.</Note> : null}
          {picking ? (
            <>
              <Note tone={mode === "exclude" || chosen.length === 0 ? "warn" : "plain"}>
                {chosen.length === 0
                  ? "Выберите хотя бы одну страну."
                  : mode === "exclude"
                    ? "В этих странах релиз не выйдет, во всех остальных выйдет:"
                    : "Релиз выйдет только в этих странах:"}
              </Note>
              {chosen.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {chosen.map((code) => (
                    <button
                      key={code}
                      type="button"
                      onClick={() => toggle(code)}
                      aria-label={`Убрать: ${countryLabel(code)}`}
                      className={cn("inline-flex min-h-9 items-center gap-2 rounded-lg bg-white/[0.08] px-3 text-[13px] text-white transition-colors hover:bg-white/[0.14]", FOCUS)}
                    >
                      {countryLabel(code)}
                      <X className="h-3.5 w-3.5 text-white/55" aria-hidden />
                    </button>
                  ))}
                </div>
              ) : null}
              <SearchField value={query} onChange={setQuery} placeholder="Найти страну" />
              <div className="max-h-[380px] overflow-y-auto overscroll-contain pr-1">
                <div className="grid gap-x-4 sm:grid-cols-2 lg:grid-cols-3">
                  {shown.map((item) => (
                    <Tick key={item.code} checked={chosen.includes(item.code)} onChange={() => toggle(item.code)}>
                      <span className="text-[13.5px] text-white/85">
                        {item.code === "AN" ? "" : `${flagEmoji(item.code)} `}
                        {item.name}
                      </span>
                    </Tick>
                  ))}
                </div>
                {shown.length === 0 ? <p className="py-3 text-[13.5px] text-white/55">Такой страны нет в списке.</p> : null}
              </div>
            </>
          ) : null}
        </div>
      </WizardCard>
    </div>
  );
}

const NO_PRICE = "none";

/** Part of «Важная информация»: by then the tracks are known, and the prices depend on their number. */
export function ItunesCard() {
  const { data, set } = useWizard();
  const delivery = readReleaseDelivery(data);
  const trackCount = data.tracks.length;
  const settings = data.itunes ?? DEFAULT_ITUNES_SETTINGS;
  const change = (next: Partial<ItunesSettings>) => set("itunes", { ...settings, ...next });
  // A price not picked yet is no mistake: «Далее» asks for it.
  const problems = data.itunes ? checkItunesSettings(data.itunes, { type: data.type, trackCount }).filter((item) => item !== NO_TRACK_PRICE) : [];
  const max = maxReleasePrice(settings.trackPrice, trackCount);
  const releasePrices = releasePriceChoices(data.type, trackCount);

  return (
    <div data-wizard-anchor="info-itunes">
      <WizardCard className="!p-0">
        <div className="border-b border-white/[0.08] p-5 sm:p-6">
          <h3 className="text-[15px] font-semibold text-white">
            Apple Music и iTunes
          </h3>
          <p className="mt-1 text-[13px] leading-5 text-white/55">
            {settings.available ? itunesSummary(delivery, trackCount) : "Отметьте, если релиз нужно продавать в iTunes. В Apple Music он выйдет и без этого."}
          </p>
        </div>
        <div className="space-y-5 p-5 sm:p-6">
          {!delivery.appleSelected ? (
            <Note tone="warn">Apple Music снят в списке площадок, поэтому в iTunes релиз тоже не выйдет.</Note>
          ) : (
            <>
              <Tick checked={settings.available} onChange={(available) => change({ available })}>
                <span className="text-[14px] text-white">Доступен в iTunes</span>
              </Tick>
              {settings.available ? (
                <>
                  <div>
                    <Tick checked={settings.blockPreview} onChange={(blockPreview) => change({ blockPreview })}>
                      <span className="text-[14px] text-white">Закрыть отрывки до выхода</span>
                    </Tick>
                    <p className="pl-8 text-[12.5px] leading-5 text-white/50">Во время предзаказа треки нельзя будет послушать бесплатно.</p>
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <FieldLabel required>Цена трека</FieldLabel>
                      <Select
                        value={settings.trackPrice}
                        onChange={(trackPrice) => change({ trackPrice })}
                        options={ITUNES_TRACK_PRICES.map((item) => ({ value: item.id, label: `${item.rub} ₽ · ${item.name}` }))}
                        placeholder="Выберите цену"
                      />
                    </div>
                    {releasePrices.length > 0 ? (
                      <div>
                        <FieldLabel>Цена релиза целиком</FieldLabel>
                        <Select
                          value={settings.releasePrice || NO_PRICE}
                          onChange={(value) => change({ releasePrice: value === NO_PRICE ? "" : value })}
                          options={[
                            { value: NO_PRICE, label: "Не указывать" },
                            ...releasePrices.map((item) => ({
                              value: item.id,
                              label: `${item.rub} ₽ · ${item.name}${max !== null && item.rub > max ? " (дороже треков)" : ""}`,
                              disabled: max !== null && item.rub > max
                            }))
                          ]}
                        />
                        {max !== null ? (
                          <p className="mt-2 text-[12.5px] leading-5 text-white/50">
                            Не выше {max} ₽: столько стоят {trackCount} {plural(trackCount, "трек", "трека", "треков")} по отдельности.
                          </p>
                        ) : null}
                      </div>
                    ) : null}
                    <div>
                      <FieldLabel>Дата старта в iTunes</FieldLabel>
                      <ReleaseDatePicker value={settings.startDate} onChange={(startDate) => change({ startDate })} promo={false} label="Дата старта в iTunes" />
                      <p className="mt-2 flex flex-wrap items-center gap-x-3 text-[12.5px] leading-5 text-white/50">
                        {settings.startDate ? (
                          <button type="button" onClick={() => change({ startDate: "" })} className={cn("min-h-8 font-medium text-[#b8a8ff] hover:text-white", FOCUS)}>
                            Вернуть общую дату старта
                          </button>
                        ) : (
                          "Не выбрана: релиз выйдет в общую дату старта."
                        )}
                      </p>
                    </div>
                  </div>
                  <div>
                    <Tick
                      checked={Boolean(settings.lowPrice)}
                      onChange={(on) => change({ lowPrice: on ? ITUNES_LOW_PRICES[0].id : "" })}
                    >
                      <span className="text-[14px] text-white">Сниженная цена трека для стран СНГ</span>
                    </Tick>
                    <p className="pl-8 text-[12.5px] leading-5 text-white/50">Там, где iTunes считает в долларах: {ITUNES_LOW_PRICE_COUNTRIES}.</p>
                    {settings.lowPrice ? (
                      <div className="mt-2 max-w-[280px] pl-8">
                        <Select
                          value={settings.lowPrice}
                          onChange={(lowPrice) => change({ lowPrice })}
                          options={ITUNES_LOW_PRICES.map((item) => ({ value: item.id, label: `${item.price} · ${item.name}` }))}
                        />
                      </div>
                    ) : null}
                  </div>
                  <div>
                    <Tick
                      checked={settings.adm !== null}
                      onChange={(on) => change({ adm: on ? { studio: "", email: "", country: "", city: "" } : null })}
                    >
                      <span className="text-[14px] text-white">Apple Digital Masters (ADM)</span>
                    </Tick>
                    <p className="pl-8 text-[12.5px] leading-5 text-white/50">Только если мастер делала студия с сертификатом Apple.</p>
                    {settings.adm ? (
                      <div className="mt-3 grid gap-3 pl-8 sm:grid-cols-2">
                        {(
                          [
                            ["studio", "Название студии"],
                            ["email", "Почта студии"],
                            ["country", "Страна"],
                            ["city", "Город"]
                          ] as const
                        ).map(([key, label]) => (
                          <TextInput
                            key={key}
                            aria-label={label}
                            placeholder={label}
                            type={key === "email" ? "email" : "text"}
                            maxLength={200}
                            value={settings.adm?.[key] ?? ""}
                            onChange={(event) => settings.adm && change({ adm: { ...settings.adm, [key]: event.target.value } })}
                          />
                        ))}
                      </div>
                    ) : null}
                  </div>
                </>
              ) : null}
              {problems.length > 0 ? (
                <Note tone="warn">
                  {problems.map((problem) => (
                    <span key={problem} className="block">
                      {problem}
                    </span>
                  ))}
                </Note>
              ) : null}
            </>
          )}
        </div>
      </WizardCard>
    </div>
  );
}

function CardHead({ title, count }: { title: string; count: string }) {
  return (
    <div className="flex items-center justify-between border-b border-white/[0.08] p-5 sm:p-6">
      <h3 className="text-[15px] font-semibold text-white">{title}</h3>
      <span className="rounded-md border border-[#7b61ff]/18 bg-[#7b61ff]/[0.10] px-2 py-1 text-[12px] tabular-nums text-white/72">{count}</span>
    </div>
  );
}

function Mode({ checked, onClick, label }: { checked: boolean; onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      onClick={onClick}
      className={cn(
        "flex min-h-12 w-full items-center gap-3 rounded-xl border px-4 py-2 text-left text-[13.5px] transition-colors",
        FOCUS,
        checked ? "border-[#7b61ff]/60 bg-[#7b61ff]/[0.14] text-white" : "border-white/[0.09] bg-white/[0.03] text-white/70 hover:border-white/[0.2] hover:text-white"
      )}
    >
      <span className={cn("grid h-[18px] w-[18px] shrink-0 place-items-center rounded-full border", checked ? "border-[var(--ux-accent)] bg-[var(--ux-accent)]" : "border-white/30")}>
        {checked ? <span className="h-2 w-2 rounded-full bg-white" /> : null}
      </span>
      {label}
    </button>
  );
}

function Tick({ checked, partly = false, onChange, children }: { checked: boolean; partly?: boolean; onChange: (on: boolean) => void; children: React.ReactNode }) {
  const Mark = partly ? Minus : Check;
  return (
    <label className="flex min-h-9 cursor-pointer items-center gap-3">
      <span className="relative grid h-5 w-5 shrink-0 place-items-center">
        <input
          type="checkbox"
          checked={checked}
          ref={(node) => {
            if (node) node.indeterminate = partly;
          }}
          onChange={(event) => onChange(event.target.checked)}
          className={cn(TICK_BOX, FOCUS)}
        />
        {partly || checked ? <Mark className="pointer-events-none absolute h-3.5 w-3.5 text-white" strokeWidth={3} aria-hidden /> : null}
      </span>
      <span className="min-w-0">{children}</span>
    </label>
  );
}

function Note({ tone, children }: { tone: "plain" | "warn"; children: React.ReactNode }) {
  return (
    <div
      role="status"
      className={cn(
        "rounded-xl border px-4 py-3 text-[13.5px] leading-6",
        tone === "warn" ? "border-amber-300/30 bg-amber-300/[0.08] text-amber-100" : "border-white/[0.09] bg-white/[0.03] text-white/75"
      )}
    >
      {children}
    </div>
  );
}

function SearchField({ value, onChange, placeholder }: { value: string; onChange: (value: string) => void; placeholder: string }) {
  return (
    <div className="relative">
      <Search className="pointer-events-none absolute left-4 top-1/2 z-[1] h-4 w-4 -translate-y-1/2 text-white/45" aria-hidden />
      <TextInput className="pl-11" value={value} placeholder={placeholder} aria-label={placeholder} onChange={(event) => onChange(event.target.value)} />
    </div>
  );
}
