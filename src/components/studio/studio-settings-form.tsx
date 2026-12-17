"use client";

import * as React from "react";
import { BadgePercent, ImagePlus, Loader2, Plus, Sparkles, Trash2, X } from "lucide-react";

import { PARTNER_PHOTO_ACCEPT, preparePartnerPhoto } from "@/lib/partner-photo-client";
import { formatRubles, type PartnerStudioSettings, STUDIO_MAX_PHOTOS, type StudioContacts, studioContactLinks, studioSlotPrice } from "@/lib/partner-studio";
import { cn } from "@/lib/utils";

import { StudioCard } from "./studio-card";
import { StudioContactIcon } from "./studio-contact-icons";
import { formatDuration } from "./studio-ui";

const cardClass = "rounded-[24px] border border-white/[0.07] bg-white/[0.03] p-5 sm:p-6";
const fieldClass =
  "h-11 w-full rounded-xl border border-white/[0.12] bg-black/25 px-3 text-[14px] text-white outline-none placeholder:text-white/30 focus:border-white/30";
const labelClass = "mb-1 block text-[12px] text-white/55";

const DISCOUNT_PRESETS = [
  { title: "От 3 часов", percent: 10, minHours: 3 },
  { title: "Смена от 6 часов", percent: 20, minHours: 6 },
  { title: "Первая запись", percent: 15, minHours: 0 },
  { title: "Ночная сессия", percent: 20, minHours: 0 }
];
const SERVICE_PRESETS = [
  { title: "Запись вокала", price: "" },
  { title: "Сведение", price: "от 3000 ₽" },
  { title: "Мастеринг", price: "от 1500 ₽" },
  { title: "Бит под ключ", price: "от 5000 ₽" },
  { title: "Аранжировка", price: "" },
  { title: "Обложка", price: "" }
];
const CONTACT_FIELDS: Array<{ key: keyof StudioContacts; label: string; placeholder: string }> = [
  { key: "telegram", label: "Telegram", placeholder: "@studio" },
  { key: "vk", label: "ВКонтакте", placeholder: "vk.com/studio" },
  { key: "whatsapp", label: "WhatsApp", placeholder: "+7 900 000-00-00" },
  { key: "instagram", label: "Instagram", placeholder: "@studio" },
  { key: "phone", label: "Телефон", placeholder: "+7 900 000-00-00" },
  { key: "email", label: "Почта", placeholder: "studio@mail.ru" },
  { key: "website", label: "Сайт", placeholder: "studio.ru" }
];

// Readable on a darkened photo; the partner can still pick any colour by hand.
const BRAND_COLORS = ["#ffffff", "#e5e7eb", "#fde68a", "#fbbf24", "#f9a8d4", "#f472b6", "#c4b5fd", "#a78bfa", "#93c5fd", "#67e8f9", "#86efac", "#fca5a5"];

const newId = () => Math.random().toString(36).slice(2, 10);

/** Everything about the studio the artist sees: card, price, discounts, services, gear and contacts. */
export function StudioSettingsForm({
  settings,
  onChange,
  onSave,
  saving,
  dirty,
  brandName,
  logoUrl,
  accent,
  fallbackCover
}: {
  settings: PartnerStudioSettings;
  onChange: React.Dispatch<React.SetStateAction<PartnerStudioSettings>>;
  onSave: () => void;
  saving: boolean;
  dirty: boolean;
  brandName: string;
  logoUrl: string | null;
  accent: string;
  fallbackCover: string | null;
}) {
  const [uploading, setUploading] = React.useState(false);
  const [uploadError, setUploadError] = React.useState<string | null>(null);
  const [gear, setGear] = React.useState("");

  const set = <K extends keyof PartnerStudioSettings>(key: K, value: PartnerStudioSettings[K]) =>
    onChange((current) => ({ ...current, [key]: value }));
  const setContact = (key: keyof StudioContacts, value: string) =>
    onChange((current) => ({ ...current, contacts: { ...current.contacts, [key]: value } }));

  const [photoUploading, setPhotoUploading] = React.useState(false);
  const [photoError, setPhotoError] = React.useState<string | null>(null);

  const sendPhoto = async (file: File): Promise<string> => {
    const photo = await preparePartnerPhoto(file);
    const extension = photo.type === "image/webp" ? "webp" : photo.type === "image/png" ? "png" : "jpg";
    const body = new FormData();
    body.append("file", photo, `studio.${extension}`);
    const response = await fetch("/api/partner/studio/cover", { method: "POST", body });
    const payload = (await response.json().catch(() => null)) as { url?: string; error?: string } | null;
    if (!response.ok || !payload?.url) throw new Error(payload?.error ?? "Не удалось загрузить фото.");
    return payload.url;
  };

  const upload = async (file: File) => {
    setUploading(true);
    setUploadError(null);
    try {
      set("coverUrl", await sendPhoto(file));
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : "Не удалось загрузить фон.");
    } finally {
      setUploading(false);
    }
  };

  const uploadPhotos = async (files: File[]) => {
    const room = STUDIO_MAX_PHOTOS - settings.photos.length;
    if (room <= 0) return;
    setPhotoUploading(true);
    setPhotoError(null);
    const added: string[] = [];
    try {
      for (const file of files.slice(0, room)) added.push(await sendPhoto(file));
    } catch (error) {
      setPhotoError(error instanceof Error ? error.message : "Не удалось загрузить фото.");
    } finally {
      if (added.length > 0) {
        onChange((current) => ({ ...current, photos: [...current.photos, ...added].slice(0, STUDIO_MAX_PHOTOS) }));
      }
      setPhotoUploading(false);
    }
  };

  const addGear = () => {
    const items = gear
      .split(/[,\n]/u)
      .map((item) => item.trim())
      .filter(Boolean);
    if (items.length === 0) return;
    set("equipment", [...new Set([...settings.equipment, ...items])].slice(0, 30));
    setGear("");
  };

  const example = studioSlotPrice(settings, settings.slotMinutes);
  const contacts = studioContactLinks(settings.contacts);

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_380px]">
      <div className="space-y-5">
        <section className={cardClass}>
          <SectionTitle title="Карточка студии" hint="Название, фон и пара слов — это первое, что видит артист." />
          <div className="mt-4 grid gap-3 md:grid-cols-2">
            <label className="block">
              <span className={labelClass}>Название *</span>
              <input value={settings.title} maxLength={80} onChange={(event) => set("title", event.target.value)} placeholder="Студия CKEABRONA" className={fieldClass} />
            </label>
            <label className="block">
              <span className={labelClass}>Слоган</span>
              <input value={settings.tagline} maxLength={120} onChange={(event) => set("tagline", event.target.value)} placeholder="Пишем хиты с 2019 года" className={fieldClass} />
            </label>
          </div>

          <div className="mt-4">
            <span className={labelClass}>Фон карточки</span>
            <div className="flex flex-wrap items-center gap-3">
              <div
                className="relative h-[84px] w-[150px] overflow-hidden rounded-2xl border border-white/[0.12] bg-black/30 bg-cover bg-center"
                style={settings.coverUrl || fallbackCover ? { backgroundImage: `url("${settings.coverUrl || fallbackCover}")` } : { background: `linear-gradient(135deg, ${accent}66, #0b0e19)` }}
              >
                {!settings.coverUrl ? (
                  <span className="absolute bottom-1.5 left-2 rounded-md bg-black/55 px-1.5 py-0.5 text-[10.5px] text-white/70">
                    {fallbackCover ? "фон кабинета" : "без фото"}
                  </span>
                ) : null}
              </div>
              <label
                className={cn(
                  "inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl border border-white/[0.12] bg-white/[0.05] px-4 text-[13.5px] font-semibold text-white/85 hover:text-white",
                  uploading && "pointer-events-none opacity-60"
                )}
              >
                {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImagePlus className="h-4 w-4" />}
                {settings.coverUrl ? "Заменить фото" : "Загрузить фото студии"}
                <input
                  type="file"
                  accept={PARTNER_PHOTO_ACCEPT}
                  disabled={uploading}
                  className="hidden"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) void upload(file);
                    event.target.value = "";
                  }}
                />
              </label>
              {settings.coverUrl ? (
                <button type="button" disabled={uploading} onClick={() => set("coverUrl", "")} className="text-[13px] text-white/50 hover:text-white">
                  Убрать
                </button>
              ) : null}
            </div>
            <p className="mt-1.5 text-[12px] text-white/40">Выберите горизонтальное фото комнаты или пульта. Подойдут JPEG, PNG, WebP и фото HEIC из Safari на iPhone.</p>
            {uploadError ? <p className="mt-1 text-[12.5px] text-rose-300">{uploadError}</p> : null}
          </div>

          <div className="mt-4">
            <span className={labelClass}>Ещё фото на фоне</span>
            <div className="flex flex-wrap items-center gap-2.5">
              {settings.photos.map((photo, index) => (
                <div key={photo} className="group relative h-[64px] w-[96px] overflow-hidden rounded-xl border border-white/[0.12] bg-black/30">
                  {/* eslint-disable-next-line @next/next/no-img-element -- studio photo preview */}
                  <img src={photo} alt="" className="h-full w-full object-cover" />
                  <button
                    type="button"
                    aria-label="Убрать фото"
                    onClick={() => set("photos", settings.photos.filter((_, item) => item !== index))}
                    className="absolute right-1 top-1 grid h-6 w-6 place-items-center rounded-full bg-black/70 text-white/85 hover:text-white"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
              {settings.photos.length < STUDIO_MAX_PHOTOS ? (
                <label
                  className={cn(
                    "grid h-[64px] w-[96px] cursor-pointer place-items-center rounded-xl border border-dashed border-white/20 text-white/55 hover:border-white/40 hover:text-white",
                    photoUploading && "pointer-events-none opacity-60"
                  )}
                >
                  {photoUploading ? <Loader2 className="h-5 w-5 animate-spin" /> : <ImagePlus className="h-5 w-5" />}
                  <input
                    type="file"
                    multiple
                    accept={PARTNER_PHOTO_ACCEPT}
                    disabled={photoUploading}
                    className="hidden"
                    onChange={(event) => {
                      const files = Array.from(event.target.files ?? []);
                      if (files.length > 0) void uploadPhotos(files);
                      event.target.value = "";
                    }}
                  />
                </label>
              ) : null}
            </div>
            <p className="mt-1.5 text-[12px] text-white/40">До {STUDIO_MAX_PHOTOS} фото: комната, пульт, вокальная. На карточке они плавно сменяют друг друга вместе с основным фоном, каждые 5 секунд.</p>
            {photoError ? <p className="mt-1 text-[12.5px] text-rose-300">{photoError}</p> : null}
          </div>

          <div className="mt-4">
            <span className={labelClass}>Цвет названия «{brandName}» на карточке</span>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => set("brandColor", "")}
                className={cn(
                  "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[12.5px] font-semibold transition",
                  !settings.brandColor ? "border-white/50 bg-white/[0.1] text-white" : "border-white/[0.12] text-white/60 hover:text-white"
                )}
              >
                <span className="h-3.5 w-3.5 rounded-full" style={{ background: accent }} />
                Как в кабинете
              </button>
              {BRAND_COLORS.map((color) => (
                <button
                  key={color}
                  type="button"
                  aria-label={`Цвет ${color}`}
                  onClick={() => set("brandColor", color)}
                  className={cn(
                    "h-8 w-8 rounded-full border-2 transition",
                    settings.brandColor === color ? "border-white scale-110" : "border-transparent hover:scale-105"
                  )}
                  style={{ background: color, boxShadow: "inset 0 0 0 1px rgba(0,0,0,0.25)" }}
                />
              ))}
              <label
                className="relative grid h-8 w-8 cursor-pointer place-items-center overflow-hidden rounded-full border border-dashed border-white/30 text-[11px] font-bold text-white/70"
                title="Свой цвет"
                style={settings.brandColor && !BRAND_COLORS.includes(settings.brandColor) ? { background: settings.brandColor, borderStyle: "solid", borderColor: "#fff" } : undefined}
              >
                {settings.brandColor && !BRAND_COLORS.includes(settings.brandColor) ? null : "+"}
                <input
                  type="color"
                  value={settings.brandColor || accent}
                  onChange={(event) => set("brandColor", event.target.value)}
                  className="absolute inset-0 cursor-pointer opacity-0"
                />
              </label>
            </div>
            <p className="mt-1.5 text-[12px] text-white/40">Подберите цвет, который хорошо читается на вашем фото — справа сразу видно, как выйдет.</p>
          </div>

          <div className="mt-4 grid gap-3 md:grid-cols-2">
            <label className="block">
              <span className={labelClass}>Адрес</span>
              <input value={settings.address} maxLength={160} onChange={(event) => set("address", event.target.value)} placeholder="Москва, ул. Пушкина, 10" className={fieldClass} />
            </label>
            <label className="block">
              <span className={labelClass}>Ссылка на карту</span>
              <input value={settings.mapUrl} onChange={(event) => set("mapUrl", event.target.value)} placeholder="yandex.ru/maps/…" className={fieldClass} />
            </label>
            <label className="block md:col-span-2">
              <span className={labelClass}>Описание</span>
              <textarea
                value={settings.description}
                maxLength={1500}
                onChange={(event) => set("description", event.target.value)}
                rows={5}
                placeholder="Что за студия, кто звукорежиссёр, как добраться, что взять с собой"
                className={cn(fieldClass, "h-auto py-2.5 leading-relaxed")}
              />
            </label>
          </div>
        </section>

        <section className={cardClass}>
          <SectionTitle title="Цена и скидки" hint="Цена окна считается сама: цена часа × длительность, минус скидка за часы." />
          <div className="mt-4 grid gap-3 md:grid-cols-[180px_minmax(0,1fr)_180px]">
            <label className="block">
              <span className={labelClass}>Цена за час, ₽</span>
              <input
                type="number"
                min={0}
                step={100}
                value={settings.pricePerHour || ""}
                onChange={(event) => set("pricePerHour", Math.max(0, Math.round(Number(event.target.value) || 0)))}
                placeholder="1500"
                className={fieldClass}
              />
            </label>
            <label className="block">
              <span className={labelClass}>Уточнение к цене</span>
              <input value={settings.priceNote} maxLength={80} onChange={(event) => set("priceNote", event.target.value)} placeholder="со звукорежиссёром" className={fieldClass} />
            </label>
            <label className="block">
              <span className={labelClass}>Окно по умолчанию</span>
              <select value={settings.slotMinutes} onChange={(event) => set("slotMinutes", Number(event.target.value))} className={fieldClass}>
                {[60, 90, 120, 180, 240, 360, 480].map((value) => (
                  <option key={value} value={value}>
                    {formatDuration(value)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {example ? (
            <p className="mt-2 text-[12.5px] text-white/50">
              Окно {formatDuration(settings.slotMinutes)} стоит {formatRubles(example.total)}
              {example.discount ? ` вместо ${formatRubles(example.full)} (скидка «${example.discount.title}»)` : ""}.
            </p>
          ) : null}

          <div className="mt-5 space-y-2">
            {settings.discounts.map((discount, index) => (
              <div key={discount.id} className="flex flex-wrap gap-2">
                <input
                  value={discount.title}
                  maxLength={60}
                  onChange={(event) => set("discounts", settings.discounts.map((item, at) => (at === index ? { ...item, title: event.target.value } : item)))}
                  placeholder="Название скидки"
                  className={cn(fieldClass, "min-w-[160px] flex-1")}
                />
                <div className="relative w-[92px]">
                  <input
                    type="number"
                    min={1}
                    max={90}
                    value={discount.percent || ""}
                    onChange={(event) =>
                      set("discounts", settings.discounts.map((item, at) => (at === index ? { ...item, percent: Math.min(90, Math.max(0, Math.round(Number(event.target.value) || 0))) } : item)))
                    }
                    className={cn(fieldClass, "pr-7")}
                  />
                  <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[13px] text-white/45">%</span>
                </div>
                <select
                  value={discount.minHours}
                  onChange={(event) => set("discounts", settings.discounts.map((item, at) => (at === index ? { ...item, minHours: Number(event.target.value) } : item)))}
                  className={cn(fieldClass, "w-auto min-w-[210px] flex-1 sm:flex-none")}
                >
                  <option value={0}>по условию (не считается сам)</option>
                  {[2, 3, 4, 5, 6, 8, 10, 12].map((hours) => (
                    <option key={hours} value={hours}>
                      сама при записи от {hours} ч
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  aria-label="Убрать скидку"
                  onClick={() => set("discounts", settings.discounts.filter((_, at) => at !== index))}
                  className="grid h-11 w-11 place-items-center rounded-xl border border-white/[0.1] text-white/45 hover:text-rose-300"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
          <div className="mt-3 flex flex-wrap gap-1.5">
            <ChipButton onClick={() => set("discounts", [...settings.discounts, { id: newId(), title: "", percent: 10, minHours: 0 }].slice(0, 8))}>
              <Plus className="h-3.5 w-3.5" />
              Своя скидка
            </ChipButton>
            {DISCOUNT_PRESETS.filter((preset) => !settings.discounts.some((item) => item.title === preset.title)).map((preset) => (
              <ChipButton key={preset.title} onClick={() => set("discounts", [...settings.discounts, { id: newId(), ...preset }].slice(0, 8))}>
                <BadgePercent className="h-3.5 w-3.5" />
                {preset.title} −{preset.percent}%
              </ChipButton>
            ))}
          </div>
        </section>

        <section className={cardClass}>
          <SectionTitle title="Услуги" hint="Артист отметит нужные при записи, а вы увидите их в заявке." />
          <div className="mt-4 space-y-2">
            {settings.services.map((service, index) => (
              <div key={service.id} className="grid grid-cols-[minmax(0,1fr)_150px_auto] gap-2">
                <input
                  value={service.title}
                  maxLength={60}
                  onChange={(event) => set("services", settings.services.map((item, at) => (at === index ? { ...item, title: event.target.value } : item)))}
                  placeholder="Услуга"
                  className={fieldClass}
                />
                <input
                  value={service.price}
                  maxLength={40}
                  onChange={(event) => set("services", settings.services.map((item, at) => (at === index ? { ...item, price: event.target.value } : item)))}
                  placeholder="Цена"
                  className={fieldClass}
                />
                <button
                  type="button"
                  aria-label="Убрать услугу"
                  onClick={() => set("services", settings.services.filter((_, at) => at !== index))}
                  className="grid h-11 w-11 place-items-center rounded-xl border border-white/[0.1] text-white/45 hover:text-rose-300"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
          <div className="mt-3 flex flex-wrap gap-1.5">
            <ChipButton onClick={() => set("services", [...settings.services, { id: newId(), title: "", price: "" }].slice(0, 16))}>
              <Plus className="h-3.5 w-3.5" />
              Своя услуга
            </ChipButton>
            {SERVICE_PRESETS.filter((preset) => !settings.services.some((item) => item.title === preset.title)).map((preset) => (
              <ChipButton key={preset.title} onClick={() => set("services", [...settings.services, { id: newId(), ...preset }].slice(0, 16))}>
                <Sparkles className="h-3.5 w-3.5" />
                {preset.title}
              </ChipButton>
            ))}
          </div>
        </section>

        <section className={cardClass}>
          <SectionTitle title="Оборудование" hint="Микрофоны, звуковая карта, мониторы — артисты это любят смотреть." />
          <div className="mt-4 flex gap-2">
            <input
              value={gear}
              onChange={(event) => setGear(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  addGear();
                }
              }}
              placeholder="Neumann U87, Apollo Twin, Yamaha HS8"
              className={fieldClass}
            />
            <button type="button" onClick={addGear} className="h-11 shrink-0 rounded-xl border border-white/[0.12] bg-white/[0.05] px-4 text-[13.5px] font-semibold text-white/85 hover:text-white">
              Добавить
            </button>
          </div>
          {settings.equipment.length > 0 ? (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {settings.equipment.map((item) => (
                <span key={item} className="inline-flex items-center gap-1 rounded-full border border-white/[0.1] bg-black/25 py-1 pl-3 pr-1 text-[12.5px] text-white/85">
                  {item}
                  <button
                    type="button"
                    aria-label={`Убрать ${item}`}
                    onClick={() => set("equipment", settings.equipment.filter((value) => value !== item))}
                    className="grid h-5 w-5 place-items-center rounded-full text-white/40 hover:bg-white/[0.08] hover:text-white"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          ) : null}
        </section>

        <section className={cardClass}>
          <SectionTitle title="Связь со студией" hint="Кнопки появятся на странице записи — артист сможет написать вам напрямую." />
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {CONTACT_FIELDS.map((field) => (
              <label key={field.key} className="block">
                <span className={labelClass}>{field.label}</span>
                <input value={settings.contacts[field.key]} onChange={(event) => setContact(field.key, event.target.value)} placeholder={field.placeholder} className={fieldClass} />
              </label>
            ))}
          </div>
        </section>
      </div>

      <div className="xl:sticky xl:top-[96px] xl:h-fit">
        <p className="mb-2 text-[12px] font-semibold uppercase tracking-[0.12em] text-white/45">Так увидит артист</p>
        <StudioCard settings={settings} brandName={brandName} logoUrl={logoUrl} accent={accent} fallbackCover={fallbackCover}>
          {contacts.length > 0 ? (
            <div className="mt-4 flex flex-wrap gap-1.5">
              {contacts.map((contact) => (
                <span key={contact.kind} className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/35 px-2.5 py-1 text-[12px] text-white/85">
                  <StudioContactIcon kind={contact.kind} className="h-3.5 w-3.5" />
                  {contact.label}
                </span>
              ))}
            </div>
          ) : null}
        </StudioCard>
        <div className="mt-3 rounded-[20px] border border-white/[0.07] bg-white/[0.03] p-4">
          <button
            type="button"
            disabled={saving || uploading || photoUploading || !dirty}
            onClick={onSave}
            className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-2xl text-[14.5px] font-semibold text-white transition hover:opacity-90 disabled:opacity-50"
            style={{ background: accent }}
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {dirty ? "Сохранить изменения" : "Всё сохранено"}
          </button>
          {dirty ? <p className="mt-2 text-center text-[12px] text-amber-200/80">Есть несохранённые изменения</p> : null}
        </div>
      </div>
    </div>
  );
}

function SectionTitle({ title, hint }: { title: string; hint: string }) {
  return (
    <div>
      <h3 className="text-[17px] font-semibold text-white">{title}</h3>
      <p className="mt-0.5 text-[13px] text-white/50">{hint}</p>
    </div>
  );
}

function ChipButton({ children, onClick }: { children: React.ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex h-8 items-center gap-1.5 rounded-full border border-dashed border-white/[0.18] px-3 text-[12.5px] font-semibold text-white/65 transition hover:border-white/35 hover:text-white"
    >
      {children}
    </button>
  );
}
