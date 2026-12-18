"use client";

import * as React from "react";
import { CheckCircle2, ChevronDown, Link2, Plus, Trash2 } from "lucide-react";

import { StudioCard } from "@/components/studio/studio-card";
import { portfolioSource } from "@/lib/partner-embed";
import type { PartnerDetails, Portfolio } from "@/lib/partner-showcase-schema";
import { EMPTY_STUDIO_SETTINGS } from "@/lib/partner-studio";
import { COMMON_ZONES, defaultWeek, type PartnerSchedule, weekdays, weekSummary, zoneLabel } from "@/lib/partner-week";
import { PartnerShowcasePhotoField } from "./partner-showcase-photo-field";

type Props = {
  step: "studio" | "portfolio" | "schedule";
  value: PartnerDetails;
  onChange: (value: PartnerDetails) => void;
  brandName: string;
  city: string;
  services: ReadonlyArray<{ id: string; title: string; turnaround: string }>;
  existingServices?: ReadonlyArray<{ slug: string; title: string }>;
  onTurnaround?: (id: string, value: string) => void;
};

const grid = "grid min-w-0 gap-4 sm:grid-cols-2";
// Same look as the other wizard fields (.field in partner-setup.module.css).
const control = "mt-2 block min-h-[52px] w-full min-w-0 rounded-xl border border-[#414250] bg-[#1e1f2a] px-4 text-base font-normal text-white [color-scheme:dark] placeholder:text-[#999bad] focus:outline focus:outline-2 focus:outline-offset-2 focus:outline-[#b5a5ff]";
const button = "rounded-xl border border-white/20 px-4 py-2.5 text-sm font-semibold hover:bg-white/10 disabled:opacity-50";
const label = "block min-w-0 text-sm text-white/75";

function Text({ title, value, limit, change, hint }: {
  title: string; value?: string; limit: number; change: (value: string) => void; hint?: string;
}) {
  const props = { value: value ?? "", maxLength: limit, placeholder: hint };
  return <label className={label}>{title}
    {limit > 240
      ? <textarea {...props} className={control + " py-2"} rows={3} onChange={(e) => change(e.target.value)} />
      : <input {...props} className={control} onChange={(e) => change(e.target.value)} />}
  </label>;
}

function Studio({ value, onChange, brandName, city }: Props) {
  const data = value.studio ?? {};
  const patch = (change: PartnerDetails["studio"]) => onChange({ ...value, studio: { ...data, ...change } });
  const fields = [
    ["title", "Название студии", 80, brandName], ["format", "Формат записи", 120, "Вокал, живая группа"],
    ["country", "Страна", 80], ["city", "Город", 80, city],
    ["address", "Адрес для публикации (по желанию)", 160], ["phone", "Телефон для клиентов", 40],
    ["description", "Описание", 1500], ["features", "Особенности помещения", 500],
    ["equipment", "Оборудование", 1000], ["instruments", "Музыкальные инструменты", 500],
    ["services", "Услуги через запятую", 800]
  ] as const;
  return <div className="space-y-5">
    <StudioCard brandName={brandName} logoUrl={null} accent="#957aff" settings={{
      ...EMPTY_STUDIO_SETTINGS, title: data.title || brandName, tagline: data.format || "",
      address: [data.city ?? city, data.address].filter(Boolean).join(", "),
      photos: data.photos ?? [], pricePerHour: data.pricePerHour ?? 0
    }} />
    <PartnerShowcasePhotoField name="studioPhotos" label="Фотографии студии" values={data.photos} limit={8} onImages={(photos) => patch({ photos })} />
    <div className={grid}>
      {fields.map(([name, title, limit, hint]) => <Text key={name} title={title} limit={limit} value={data[name]} hint={hint} change={(v) => patch({ [name]: v })} />)}
      <label className={label}>Количество помещений<input className={control} type="number" min={1} max={1000} value={data.rooms ?? ""} onChange={(e) => patch({ rooms: Number(e.target.value) || undefined })} /></label>
      <label className={label}>Стоимость, ₽ за час<input className={control} type="number" min={0} max={1000000} value={data.pricePerHour ?? ""} onChange={(e) => patch({ pricePerHour: e.target.value ? Number(e.target.value) : undefined })} /></label>
    </div>
    <p className={label}>Рабочие часы можно указать на шаге графика. Эти данные обновят карточку вашей студии. Если студия уже открыта, изменения будут видны сразу после сохранения.</p>
  </div>;
}

const emptyWork: Portfolio = {
  title: "", client: "", genre: "", url: "", coverUrl: "", year: null, role: "",
  description: "", kind: "platform", featured: false, rightsConfirmed: false
};

function Works({ value, onChange, services, existingServices = [] }: Props) {
  const links = [...services, ...existingServices.map(({ slug, title }) => ({ id: slug, title }))];
  const works = value.portfolio ?? [];
  const count = works.filter((item) => item.featured).length;
  const save = (portfolio: Portfolio[]) => onChange({ ...value, portfolio });
  return <div className="space-y-4">
    <p className={label}>Покажи клиентам 2–3 лучшие работы. Вставь ссылку на трек или видео: с YouTube, Spotify, SoundCloud, Яндекс Музыки и Apple Music он будет играть прямо на витрине, остальные ссылки станут кнопкой «Послушать». Можно пропустить и добавить работы позже.</p>
    {works.map((work, index) => {
      const patch = (change: Partial<Portfolio>) => save(works.map((v, i) => i === index ? { ...v, ...change } : v));
      const source = work.url ? portfolioSource(work.url) : null;
      return <section key={index} className="min-w-0 space-y-4 rounded-2xl border border-white/10 bg-white/[0.03] p-4 sm:p-5">
        <div className="flex items-center justify-between gap-3">
          <h3 className="min-w-0 break-words font-semibold">{work.title || `Работа ${index + 1}`}</h3>
          <button type="button" aria-label={`Удалить «${work.title || `Работа ${index + 1}`}»`} onClick={() => save(works.filter((_, i) => i !== index))}
            className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl border border-red-400/30 px-3 text-sm font-semibold text-red-300 hover:bg-red-500/10">
            <Trash2 aria-hidden className="size-4" /> Удалить
          </button>
        </div>
        <label className={label}>Ссылка на трек или видео
          <span className="relative block">
            <Link2 aria-hidden className="pointer-events-none absolute left-4 top-1/2 mt-1 size-4 -translate-y-1/2 text-white/40" />
            <input className={control + " pl-11"} value={work.url} maxLength={500} placeholder="https://music.yandex.ru/album/…"
              onChange={(e) => {
                const found = portfolioSource(e.target.value.trim());
                patch({ url: e.target.value.trim(), ...(found ? { kind: found.kind } : {}) });
              }} />
          </span>
          {source && <span className={`mt-2 flex items-center gap-1.5 text-sm ${source.plays ? "text-emerald-300" : "text-white/60"}`}>
            {source.plays ? <CheckCircle2 aria-hidden className="size-4" /> : <Link2 aria-hidden className="size-4" />}
            {source.plays ? `${source.name}: будет играть прямо на витрине` : `${source.name}: на витрине будет кнопка «Послушать»`}
          </span>}
          {source?.name === "VK" && <span className="mt-1 block text-sm text-white/60">
            VK не разрешает проигрывать свои треки на других сайтах. Чтобы трек играл прямо на витрине, вставьте ссылку на него в Яндекс Музыке, SoundCloud, Spotify или Apple Music.
          </span>}
        </label>
        <div className={grid}>
          <Text title="Название" value={work.title} limit={120} change={(title) => patch({ title })} />
          <Text title="Артист" hint="Для кого делали" value={work.client} limit={120} change={(client) => patch({ client })} />
        </div>
        <label className="flex items-start gap-3 text-sm text-white/85">
          <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-[#b5a5ff]" checked={work.rightsConfirmed} onChange={(e) => patch({ rightsConfirmed: e.target.checked })} />
          <span>Это моя работа, и её можно показывать клиентам <span className="text-white/50">· обязательно</span></span>
        </label>
        <details className="group rounded-xl border border-white/10">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between px-4 text-sm font-semibold text-white/80">
            Подробнее · необязательно <ChevronDown aria-hidden className="size-4 transition-transform group-open:rotate-180" />
          </summary>
          <div className={grid + " p-4 pt-1"}>
            <Text title="Моя роль" hint="Сведение и мастеринг" value={work.role} limit={200} change={(role) => patch({ role })} />
            <Text title="Жанр" value={work.genre} limit={60} change={(genre) => patch({ genre })} />
            <label className={label}>Год<input type="number" min={1900} max={new Date().getFullYear() + 1} className={control} value={work.year ?? ""} onChange={(e) => patch({ year: Number(e.target.value) || null })} /></label>
            <label className={label}>BPM<input type="number" min={1} max={999} className={control} value={work.bpm ?? ""} onChange={(e) => patch({ bpm: Number(e.target.value) || undefined })} /></label>
            <Text title="Тональность" value={work.musicalKey} limit={24} change={(musicalKey) => patch({ musicalKey })} />
            {links.length > 0 && <label className={label}>Связать с услугой<select className={control} value={work.serviceSlug ?? ""} onChange={(e) => patch({ serviceSlug: e.target.value || undefined })}>
              <option value="">Без привязки</option>{links.map((service) => <option key={service.id} value={service.id}>{service.title}</option>)}
            </select></label>}
            <div className="sm:col-span-2"><Text title="Пара слов о работе" value={work.description} limit={2000} change={(description) => patch({ description })} /></div>
            <PartnerShowcasePhotoField key={work.coverUrl || "empty"} name={`work-${index}`} label="Обложка" shape="square" value={work.coverUrl} onImages={([coverUrl = ""]) => patch({ coverUrl })} />
            <label className="flex items-start gap-3 self-start text-sm text-white/85">
              <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-[#b5a5ff]" checked={work.featured} disabled={!work.featured && count >= 10} onChange={(e) => patch({ featured: e.target.checked })} />
              <span>Показать в начале витрины <span className="block text-white/50">Лучшие работы, до 10 штук · выбрано {count}</span></span>
            </label>
          </div>
        </details>
      </section>;
    })}
    <button type="button" className={button + " inline-flex items-center gap-2"} disabled={works.length >= 60} onClick={() => save([...works, { ...emptyWork }])}>
      <Plus aria-hidden className="size-4" /> {works.length ? "Добавить ещё работу" : "Добавить работу"}
    </button>
  </div>;
}

const HALF_HOURS = Array.from({ length: 48 }, (_, i) => String(Math.floor(i / 2)).padStart(2, "0") + (i % 2 ? ":30" : ":00"));
const PRESETS: ReadonlyArray<{ title: string; days: PartnerSchedule["days"] }> = [
  { title: "Будни 10–19", days: weekdays.map((_, d) => d < 5 ? { start: "10:00", end: "19:00" } : null) },
  { title: "Каждый день 10–22", days: weekdays.map(() => ({ start: "10:00", end: "22:00" })) },
  { title: "Круглосуточно", days: weekdays.map(() => ({ start: "00:00", end: "23:59" })) }
];
const REPLIES = ["В течение часа", "За 2–3 часа", "В тот же день", "В течение суток"];
const chip = "min-h-10 rounded-full border px-4 text-sm font-medium transition-colors";
const chipOn = " border-[#a491ff] bg-[#30294c] text-white";
const dayOn = " !border-[#b5a5ff] !bg-[#b5a5ff] !text-[#15131f]";
const chipOff = " !border-[#414250] !bg-[#1e1f2a] text-white/85 hover:!border-white/40";
const panel = "space-y-5 rounded-2xl border border-[#343541] bg-[#16171f] p-4 sm:p-6";

function Clock({ value, end, label, onChange }: { value: string; end?: boolean; label: string; onChange: (value: string) => void }) {
  const options = end ? [...HALF_HOURS.slice(1), "23:59"] : HALF_HOURS;
  const list = options.includes(value) ? options : [...options, value].sort();
  return <select aria-label={label} className={control + " !mt-0 !w-[96px] !px-3 tabular-nums sm:!w-[112px]"} value={value} onChange={(e) => onChange(e.target.value)}>
    {list.map((time) => <option key={time} value={time}>{time === "23:59" ? "24:00" : time}</option>)}
  </select>;
}

function Switch({ checked, title, hint, onChange }: { checked: boolean; title: string; hint: string; onChange: (value: boolean) => void }) {
  return <label className="flex min-w-0 cursor-pointer items-start justify-between gap-4 rounded-xl border border-[#343541] bg-[#1e1f2a] p-4">
    <span className="min-w-0"><span className="block text-sm font-semibold text-white">{title}</span><span className="mt-1 block text-sm text-white/60">{hint}</span></span>
    <input type="checkbox" className="peer sr-only" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    <span aria-hidden className="relative mt-0.5 h-6 w-11 shrink-0 rounded-full bg-[#414250] transition-colors after:absolute after:left-0.5 after:top-0.5 after:size-5 after:rounded-full after:bg-white after:transition-transform peer-checked:bg-[#b5a5ff] peer-checked:after:translate-x-5 peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[#b5a5ff]" />
  </label>;
}

function Week({ value, onChange, services, onTurnaround }: Props) {
  const week = value.schedule ?? defaultWeek();
  const patch = (change: Partial<PartnerSchedule>) => onChange({ ...value, schedule: { ...week, ...change } });
  // The step opens with a ready schedule: «Дальше» keeps it, «Пропустить» removes it.
  React.useEffect(() => { if (!value.schedule) onChange({ ...value, schedule: defaultWeek() }); });
  const open = week.days.filter(Boolean) as Array<{ start: string; end: string }>;
  const same = open.every((d) => d.start === open[0].start && d.end === open[0].end);
  const [perDay, setPerDay] = React.useState(!same);
  const shared = open[0] ?? { start: "10:00", end: "19:00" };
  const preset = PRESETS.findIndex((p) => JSON.stringify(p.days) === JSON.stringify(week.days));
  const setDays = (days: PartnerSchedule["days"]) => patch({ days });
  const fix = (d: { start: string; end: string }) => d.start < d.end ? d : { start: d.start, end: HALF_HOURS.find((t) => t > d.start) ?? "23:59" };
  const zones = [...new Set([week.timezone, ...COMMON_ZONES.map(([zone]) => zone)])];
  const others = (Intl.supportedValuesOf?.("timeZone") ?? []).filter((zone) => !zones.includes(zone));
  const customReply = !!week.response && !REPLIES.includes(week.response);
  const [otherReply, setOtherReply] = React.useState(customReply);

  return <div className="space-y-6">
    <section className={panel}>
      <div>
        <h3 className="text-base font-semibold">Когда ты на связи</h3>
        <p className="mt-1 text-sm text-white/60">Выбери готовый вариант или отметь дни сам.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {PRESETS.map((p, i) => <button key={p.title} type="button" aria-pressed={preset === i} className={chip + (preset === i ? chipOn : chipOff)}
          onClick={() => { setPerDay(false); setDays(p.days); }}>{p.title}</button>)}
      </div>
      <div>
        <p className="text-sm text-white/75">Рабочие дни</p>
        <div className="mt-2 grid grid-cols-7 gap-1.5 sm:max-w-md">
          {weekdays.map((name, i) => {
            const on = !!week.days[i];
            return <button key={name} type="button" aria-pressed={on} aria-label={name + (on ? ", рабочий" : ", выходной")}
              className={"min-h-11 rounded-xl border text-sm font-semibold transition-colors" + (on ? dayOn : chipOff + (i > 4 ? " text-white/50" : ""))}
              onClick={() => setDays(week.days.map((d, j) => j !== i ? d : d ? null : { ...shared }))}>{name}</button>;
          })}
        </div>
      </div>
      {open.length > 0 && (!perDay ? <div className="flex flex-wrap items-center gap-3">
        <span className="text-sm text-white/75">Часы</span>
        <Clock label="Начало работы" value={shared.start} onChange={(start) => setDays(week.days.map((d) => d && fix({ ...shared, start })))} />
        <span className="text-white/40">—</span>
        <Clock end label="Конец работы" value={shared.end} onChange={(end) => setDays(week.days.map((d) => d && fix({ ...shared, end })))} />
        <button type="button" className="ml-auto text-sm text-[#cfc6ff] underline-offset-4 hover:underline" onClick={() => setPerDay(true)}>Разные часы по дням</button>
      </div> : <div className="space-y-2">
        {week.days.map((day, i) => day && <div key={i} className="flex items-center gap-2 sm:gap-3">
          <span className="w-8 text-sm font-semibold">{weekdays[i]}</span>
          <Clock label={weekdays[i] + ", начало"} value={day.start} onChange={(start) => setDays(week.days.map((d, j) => j === i && d ? fix({ ...d, start }) : d))} />
          <span className="text-white/40">—</span>
          <Clock end label={weekdays[i] + ", конец"} value={day.end} onChange={(end) => setDays(week.days.map((d, j) => j === i && d ? fix({ ...d, end }) : d))} />
        </div>)}
        {same && <button type="button" className="text-sm text-[#cfc6ff] underline-offset-4 hover:underline" onClick={() => setPerDay(false)}>Одинаковые часы для всех дней</button>}
      </div>)}
      <label className={label}>Часовой пояс
        <select className={control} value={week.timezone} onChange={(e) => patch({ timezone: e.target.value })}>
          {zones.map((zone) => <option key={zone} value={zone}>{zoneLabel(zone)}</option>)}
          {others.length > 0 && <optgroup label="Другие">{others.map((zone) => <option key={zone} value={zone}>{zoneLabel(zone)}</option>)}</optgroup>}
        </select>
      </label>
      <p className="rounded-xl bg-[#b5a5ff]/10 px-4 py-3 text-sm text-[#e6e0ff]">
        <span className="text-white/60">Клиенты увидят: </span>{weekSummary(week.days)} · {zoneLabel(week.timezone)}
      </p>
    </section>

    <section className={panel}>
      <div>
        <h3 className="text-base font-semibold">Ответ и сроки</h3>
        <p className="mt-1 text-sm text-white/60">Можно не заполнять. Чем точнее, тем спокойнее клиенту.</p>
      </div>
      <div>
        <p className="text-sm text-white/75">Обычно отвечаю</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {REPLIES.map((reply) => <button key={reply} type="button" aria-pressed={!otherReply && week.response === reply} className={chip + (!otherReply && week.response === reply ? chipOn : chipOff)}
            onClick={() => { setOtherReply(false); patch({ response: week.response === reply ? "" : reply }); }}>{reply}</button>)}
          <button type="button" aria-pressed={otherReply} className={chip + (otherReply ? chipOn : chipOff)}
            onClick={() => { setOtherReply(!otherReply); if (!otherReply) patch({ response: "" }); }}>Другое</button>
        </div>
        {otherReply && <input className={control} maxLength={80} autoFocus placeholder="Например, по вечерам" value={week.response} onChange={(e) => patch({ response: e.target.value })} />}
      </div>
      <Text title="Средний срок выполнения работы" value={week.turnaround} hint="Например, 3 рабочих дня" limit={120} change={(turnaround) => patch({ turnaround })} />
      {services.length > 0 && <div className="space-y-3">
        <p className="text-sm text-white/75">Сроки по услугам</p>
        <div className={grid}>{services.map((s) => onTurnaround
          ? <Text key={s.id} title={s.title} value={s.turnaround} hint="По договорённости" limit={120} change={(v) => onTurnaround(s.id, v)} />
          : <p key={s.id} className={label}>{s.title} · {s.turnaround || "По договорённости"}</p>)}</div>
      </div>}
      <div className={grid}>
        <Switch checked={week.urgent} title="Беру срочные заказы" hint="Клиент увидит, что можно сделать быстрее." onChange={(urgent) => patch({ urgent })} />
        <Switch checked={week.appointment} title="Только по записи" hint="Сначала договариваемся о времени, потом работаем." onChange={(appointment) => patch({ appointment })} />
      </div>
    </section>
    <p className="text-sm text-white/55">График показывает, когда ты на связи. Если клиент напишет в нерабочее время, бот ответит, когда ты вернёшься. Свободные окна для записи в студию настраиваются отдельно, в разделе «Студия».</p>
  </div>;
}

export function PartnerDetailsStep(props: Props) {
  if (props.step === "studio") return <Studio {...props} />;
  if (props.step === "portfolio") return <Works {...props} />;
  return <Week {...props} />;
}
