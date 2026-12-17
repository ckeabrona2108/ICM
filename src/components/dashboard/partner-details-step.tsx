"use client";

import { CheckCircle2, ChevronDown, Link2, Plus, Trash2 } from "lucide-react";

import { StudioCard } from "@/components/studio/studio-card";
import { portfolioSource } from "@/lib/partner-embed";
import type { PartnerDetails, Portfolio } from "@/lib/partner-showcase-schema";
import { EMPTY_STUDIO_SETTINGS } from "@/lib/partner-studio";
import { defaultWeek, weekdays } from "@/lib/partner-week";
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

function Week({ value, onChange, services, onTurnaround }: Props) {
  const week = value.schedule ?? defaultWeek();
  const patch = (change: Partial<typeof week>) => onChange({ ...value, schedule: { ...week, ...change } });
  const zones = [...new Set([week.timezone, "UTC", ...(Intl.supportedValuesOf?.("timeZone") ?? ["Europe/Moscow", "Europe/Madrid", "Asia/Almaty"])])];
  return <div className="space-y-4">
    <p className="text-sm font-semibold">Дни и часы работы</p>
    <label className={label}>Часовой пояс<select className={control} value={week.timezone} onChange={(e) => patch({ timezone: e.target.value })}>
      {zones.map((zone) => <option key={zone}>{zone}</option>)}
    </select></label>
    <div className="divide-y divide-white/10">{week.days.map((day, i) => {
      const set = (next: typeof day) => patch({ days: week.days.map((d, j) => i === j ? next : d) });
      return <div key={i} className="grid grid-cols-[auto_1fr_1fr] items-center gap-2 py-1.5">
        <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={!!day} onChange={(e) => set(e.target.checked ? { start: "10:00", end: "19:00" } : null)} />{weekdays[i]}</label>
        {day ? (["start", "end"] as const).map((field) => <input key={field} type="time" aria-label={weekdays[i] + (field === "start" ? " начало" : " окончание")} className={control + " !mt-0 !px-1"} value={day[field]} onChange={(e) => set({ ...day, [field]: e.target.value })} />)
          : <span className="col-span-2 text-center text-sm text-white/55">Выходной</span>}
      </div>;
    })}</div>
    {!value.schedule && <button className={button} type="button" onClick={() => patch({})}>Подходит, сохранить такой график</button>}
    <p className="pt-2 text-sm font-semibold">Сроки для клиентов</p>
    <div className={grid}>
      <label className={label}><input type="checkbox" checked={week.appointment} onChange={(e) => patch({ appointment: e.target.checked })} /> По предварительной договорённости</label>
      <label className={label}><input type="checkbox" checked={week.urgent} onChange={(e) => patch({ urgent: e.target.checked })} /> Принимаю срочные заказы</label>
      <Text title="Обычно отвечаю за" value={week.response} hint="2 часа" limit={80} change={(response) => patch({ response })} />
      <Text title="Средний срок выполнения" value={week.turnaround} hint="3 рабочих дня" limit={120} change={(turnaround) => patch({ turnaround })} />
      {services.map((s) => onTurnaround
        ? <Text key={s.id} title={s.title} value={s.turnaround} limit={120} change={(v) => onTurnaround(s.id, v)} />
        : <p key={s.id} className={label}>{s.title} · {s.turnaround || "По договорённости"}</p>)}
    </div>
    <p className={label}>График только показывает, когда ты на связи. Свободные окна для записи в студию настраиваются отдельно, в разделе «Студия».</p>
  </div>;
}

export function PartnerDetailsStep(props: Props) {
  if (props.step === "studio") return <Studio {...props} />;
  if (props.step === "portfolio") return <Works {...props} />;
  return <Week {...props} />;
}
