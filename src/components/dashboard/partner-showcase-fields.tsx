"use client";

import { PartnerAddressField } from "./partner-address-field";
import Link from "next/link";
import { Archive, ChevronDown, Copy, ExternalLink, MoreHorizontal, Plus, Store, Trash2 } from "lucide-react";
import { useEffect, useState, type FormEvent, type InputHTMLAttributes, type MouseEvent, type ReactNode } from "react";

import { PartnerBeatFiles, type BeatFilesState } from "@/components/dashboard/partner-beat-files";
import { PartnerShowcasePhotoField } from "@/components/dashboard/partner-showcase-photo-field";
import { BEAT_SALE_RULES } from "@/lib/beat-store-shared";
import { PageSection } from "@/components/layout/dashboard-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { sanitizeArtistProfileSlugSegment } from "@/lib/artist-profile-shared";
import {
  SPECIALTIES,
  type License,
  type Portfolio,
  type Profile,
  type Service,
  type ShowcaseMutation as MutationInput
} from "@/lib/partner-showcase-schema";

type ServiceRow = Service & { id: string; archived: boolean; hidden: boolean };
type PortfolioRow = Portfolio & { id: string };

export type ShowcaseData = {
  draft: Profile | null;
  services: ServiceRow[];
  portfolio: PortfolioRow[];
  reviewStatus: string;
  reason: string | null;
  publishedSlug: string | null;
  publishedServices: Record<string, string>;
  canPublish: boolean;
};

export type ShowcaseMutation = (input: MutationInput, successMessage: string) => Promise<boolean>;

const workModes = [
  { value: "online", label: "Онлайн" },
  { value: "offline", label: "Офлайн" },
  { value: "hybrid", label: "Онлайн и офлайн" }
];
const priceTypes = [
  { value: "fixed", label: "Фиксированная цена" },
  { value: "from", label: "От указанной суммы" },
  { value: "hourly", label: "Почасовая оплата" },
  { value: "quote", label: "Индивидуальный расчёт" },
  { value: "free", label: "Бесплатно" }
];
const portfolioKinds = [
  { value: "audio", label: "Аудиозапись" },
  { value: "release", label: "Музыкальный релиз" },
  { value: "image", label: "Изображение" },
  { value: "video", label: "Видеоссылка" },
  { value: "platform", label: "Музыкальная площадка" },
  { value: "icm", label: "Релиз ICECREAMMUSIC" }
];

const formGrid = "grid min-w-0 gap-4 sm:grid-cols-2";
const fieldClass = "ux-control min-w-0 font-normal";
const read = (form: FormData, key: string) => String(form.get(key) ?? "").trim();
const readNumber = (form: FormData, key: string) => {
  const value = read(form, key);
  return value === "" ? null : Number(value);
};
const readLines = (form: FormData, key: string) =>
  [...new Set(read(form, key).split(/\r?\n/u).map((value) => value.trim()).filter(Boolean))];

function revealInvalidField(event: FormEvent<HTMLFormElement>) {
  const field = event.target;
  const group = field instanceof HTMLElement ? field.closest("details") : null;
  if (group) group.open = true;
}

function suggestAddress(title: string, suffix: string): string {
  if (!title.trim()) return "";
  const result = sanitizeArtistProfileSlugSegment(title).slice(0, 50).replace(/-+$/u, "");
  return result.length < 3 || result === "preview" ? `${result}-${suffix}` : result;
}

function formatPrice(service: Service): string {
  if (service.priceType === "free") return "Бесплатно";
  if (service.amount === null) return "Цена по запросу";

  const amount = new Intl.NumberFormat("ru-RU", {
    style: "currency",
    currency: service.currency,
    minimumFractionDigits: 0,
    maximumFractionDigits: 2
  }).format(service.amount);
  if (service.priceType === "from") return `от ${amount}`;
  if (service.priceType === "hourly") return `${amount} / час`;
  return amount;
}

function MoreFields({ label, children }: { label: string; children: ReactNode }) {
  return (
    <details className="group min-w-0 rounded-2xl border border-white/10 [&_summary::-webkit-details-marker]:hidden sm:col-span-2">
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-sm font-medium text-white hover:bg-white/[0.04] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--ux-accent)]">
        {label}<ChevronDown className="size-4 shrink-0 text-white/55 transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <div className={`${formGrid} border-t border-white/10 p-4`}>{children}</div>
    </details>
  );
}

function Field({ label, wide = false, hint, children }: { label: string; wide?: boolean; hint?: string; children: ReactNode }) {
  return (
    <label className={`block min-w-0 space-y-1.5 text-sm font-medium text-white ${wide ? "sm:col-span-2" : ""}`}>
      <span className="block">{label}</span>
      {children}
      {hint ? <span className="block text-xs font-normal leading-relaxed text-white/60">{hint}</span> : null}
    </label>
  );
}

function TextField({ label, wide, hint, ...input }: InputHTMLAttributes<HTMLInputElement> & { label: string; wide?: boolean; hint?: string }) {
  return <Field label={label} wide={wide} hint={hint}><Input className={fieldClass} {...input} /></Field>;
}

function TextAreaField({ label, name, value, maxLength, wide = false, hint }: {
  label: string; name: string; value?: string; maxLength: number; wide?: boolean; hint?: string;
}) {
  return (
    <Field label={label} wide={wide} hint={hint}>
      <Textarea name={name} defaultValue={value} maxLength={maxLength} className={fieldClass} />
    </Field>
  );
}

function CheckboxField({ name, label, checked, required }: { name: string; label: string; checked?: boolean; required?: boolean }) {
  return (
    <label className="flex items-start gap-2.5 text-sm leading-5 text-white">
      <input type="checkbox" name={name} defaultChecked={checked} required={required} className="mt-0.5 size-4 shrink-0 accent-[var(--ux-accent)]" />
      {label}
    </label>
  );
}

function WorkModeField({ value }: { value?: Profile["workMode"] }) {
  return (
    <Field label="Формат работы">
      <Select name="workMode" options={workModes} defaultValue={value ?? "online"} className={fieldClass} />
    </Field>
  );
}

function AddressField({ value, onChange, label = "Адрес страницы" }: {
  value: string; onChange: (value: string) => void; label?: string;
}) {
  return (
    <TextField
      label={label}
      name="slug"
      value={value}
      onChange={(event) => onChange(event.target.value)}
      minLength={3}
      maxLength={50}
      pattern="[A-Za-z0-9][A-Za-z0-9\x2D]{1,48}[A-Za-z0-9]"
      hint="От 3 до 50 латинских букв, цифр или дефисов."
      autoCapitalize="none"
      spellCheck={false}
    />
  );
}

export function ShowcaseProfileForm({ draft, suggestedName, suggestedSpecialties, pending, mutate, onEdit, accountSlug }: {
  draft: Profile | null; suggestedName?: string; suggestedSpecialties?: Profile["specialties"];
  /** The partner's address now (name.icecreammusic.net). */
  accountSlug?: string;
  pending: boolean; mutate: ShowcaseMutation; onEdit: () => void;
}) {
  const [specialties, setSpecialties] = useState<Profile["specialties"]>(draft?.specialties ?? suggestedSpecialties ?? []);
  const [specialtyError, setSpecialtyError] = useState(false);
  const [brandName, setBrandName] = useState(draft?.brandName ?? suggestedName ?? "");
  const [address, setAddress] = useState<string | null>(draft?.slug ?? null);
  const generatedAddress = address ?? suggestAddress(brandName, "profile");

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!specialties.length) {
      setSpecialtyError(true);
      const field = event.currentTarget.querySelector<HTMLInputElement>("input[name=specialties]");
      if (field) {
        const group = field.closest("details");
        if (group) group.open = true;
        field.focus();
      }
      return;
    }
    const form = new FormData(event.currentTarget);
    const profile: Profile = {
      accent: draft?.accent,
      licenses: draft?.licenses,
      licensor: draft?.licensor,
      beatRulesAcceptedAt: draft?.beatRulesAcceptedAt,
      team: draft?.team,
      schedule: draft?.schedule,
      studioDetails: draft?.studioDetails,
      slug: read(form, "slug") || suggestAddress(brandName, "profile"),
      brandName: read(form, "brandName"),
      logoUrl: read(form, "logoUrl"),
      coverUrl: read(form, "coverUrl"),
      backgroundUrl: read(form, "backgroundUrl"),
      // The same name as now means no change of address.
      requestedAddress: accountSlug && read(form, "requestedAddress") !== accountSlug ? read(form, "requestedAddress") : "",
      summary: read(form, "summary"),
      bio: read(form, "bio"),
      specialties,
      genres: readLines(form, "genres"),
      experience: read(form, "experience"),
      country: read(form, "country"),
      city: read(form, "city"),
      workMode: read(form, "workMode") as Profile["workMode"],
      languages: readLines(form, "languages"),
      socialLinks: readLines(form, "socialLinks"),
      contacts: readLines(form, "contacts"),
      photos: readLines(form, "photos")
    };
    void mutate({ action: "saveProfile", profile }, "Черновик витрины сохранён.");
  }

  return (
    <PageSection>
      <h2 id="showcase-profile" className="scroll-mt-24 text-xl font-semibold text-white">Что увидят клиенты</h2>
      <p className="mb-6 mt-1 text-sm leading-6 text-white/65">Добавьте имя, несколько слов о работе и фотографии, по которым вас узнают.</p>
      <form onSubmit={save} onInvalid={revealInvalidField} onChange={({ target }) => {
        if ((target instanceof HTMLInputElement && target.type !== "file" && target.name) ||
          ((target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) && target.name)) onEdit();
      }} aria-label="Профиль витрины">
        <fieldset className={formGrid} disabled={pending}>
          <div id="photos" className="min-w-0 scroll-mt-24 space-y-6 rounded-3xl border border-white/10 bg-white/[0.025] p-4 sm:col-span-2 sm:p-5">
            <div className="grid gap-5 sm:grid-cols-[auto_minmax(0,1fr)]">
              <PartnerShowcasePhotoField name="logoUrl" label="Аватар или логотип" hint="Квадрат, видно в шапке и в ссылках" shape="square" value={draft?.logoUrl} onEdit={onEdit} />
              <PartnerShowcasePhotoField name="coverUrl" label="Обложка" hint="Широкое фото студии или с сессии" value={draft?.coverUrl} onEdit={onEdit} />
            </div>
            <PartnerShowcasePhotoField name="backgroundUrl" label="Фон страницы" hint="Картинка за всей витриной. Мы затемним её, чтобы текст хорошо читался. Без фона будет фирменный тёмный." value={draft?.backgroundUrl} onEdit={onEdit} />
            <PartnerShowcasePhotoField name="photos" label="Фотографии" hint="Студия, оборудование, вы за работой — до 12 штук" values={draft?.photos} limit={12} onEdit={onEdit} />
          </div>
          <TextField label="Имя или название бренда" name="brandName" value={brandName} onChange={(event) => setBrandName(event.target.value)} required maxLength={100} wide placeholder="Например, Northline Studio" />
          {accountSlug ? <PartnerAddressField current={accountSlug} value={draft?.requestedAddress || accountSlug} pendingAddress={draft?.requestedAddress} /> : null}
          <TextField label="Чем вы помогаете артистам?" name="summary" defaultValue={draft?.summary} required maxLength={200} wide placeholder="Например, свожу вокал для независимых артистов" />
          <div id="about" className="min-w-0 scroll-mt-24 space-y-4 rounded-3xl border border-white/10 bg-white/[0.025] p-4 sm:col-span-2 sm:p-5">
            <div>
              <h3 className="font-semibold text-white">Блок «О нас»</h3>
              <p className="mt-1 text-sm leading-6 text-white/60">Его видят клиенты справа на витрине: пара абзацев о вас, опыт и жанры. Пустые поля на витрине не показываются.</p>
            </div>
            <TextAreaField label="Текст о вас" name="bio" value={draft?.bio} maxLength={4000} hint="Кто вы, как работаете, чем отличаетесь. Можно разбить на абзацы." />
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField label="Опыт" name="experience" defaultValue={draft?.experience} maxLength={220} placeholder="Например, 8 лет, 300+ треков" />
              <TextAreaField label="Жанры" name="genres" value={draft?.genres.join("\n")} maxLength={500} hint="Один жанр на строку, до 12." />
            </div>
          </div>
          <fieldset className="min-w-0 space-y-2.5 sm:col-span-2" aria-describedby={specialtyError ? "showcase-specialties-error" : undefined}>
            <legend className="text-sm font-medium text-white">Что вы делаете?</legend>
            <p className="text-sm text-white/60">Выберите направления, которые видят клиенты. Рабочие возможности меняются в <Link href="/dashboard/partner/settings" className="text-white underline underline-offset-2">настройках партнёра</Link>.</p>
            <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
              {SPECIALTIES.map((specialty) => (
                <label key={specialty} className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-xl border border-white/10 bg-white/[0.025] px-3 py-2 text-sm leading-5 text-white has-[:checked]:border-[var(--ux-accent)] has-[:checked]:bg-white/[0.07]">
                  <input
                    type="checkbox"
                    name="specialties"
                    checked={specialties.includes(specialty)}
                    aria-invalid={specialtyError || undefined}
                    onChange={(event) => {
                      const checked = event.target.checked;
                      setSpecialties((current) => checked ? [...current, specialty] : current.filter((value) => value !== specialty));
                      setSpecialtyError(false);
                    }}
                    className="size-4 shrink-0 accent-[var(--ux-accent)]"
                  />
                  {specialty}
                </label>
              ))}
            </div>
            {specialtyError ? <p id="showcase-specialties-error" role="alert" className="text-sm text-rose-300">Выберите хотя бы одну специализацию.</p> : null}
          </fieldset>
          <WorkModeField value={draft?.workMode} />
          <TextField label="Город" name="city" defaultValue={draft?.city} maxLength={80} />
          <MoreFields label="Адрес, контакты и дополнительные сведения">
            {/* The showcase's inner name: the public address is the partner's own, above. */}
            {accountSlug ? <input type="hidden" name="slug" value={generatedAddress} /> : <AddressField value={generatedAddress} onChange={setAddress} />}
            <TextField label="Страна" name="country" defaultValue={draft?.country} maxLength={80} />
            <TextAreaField label="Языки общения" name="languages" value={draft?.languages.join("\n")} maxLength={500} hint="Один язык на строку, до 12." />
            <TextAreaField label="Социальные сети" name="socialLinks" value={draft?.socialLinks.join("\n")} maxLength={5010} hint="Одна ссылка HTTPS на строку, до 10." />
            <TextAreaField label="Публичные контакты" name="contacts" value={draft?.contacts.join("\n")} maxLength={5010} hint="Телефон, email или HTTPS-ссылка. Контакты будут видны на витрине." />
          </MoreFields>
          <div className="sm:col-span-2">
            <Button type="submit" className="ux-button-primary min-h-11 w-full sm:w-auto">Сохранить черновик</Button>
          </div>
        </fieldset>
      </form>
    </PageSection>
  );
}

function ServiceForm({ service, pending, onCancel, onSave }: {
  service?: Service;
  pending: boolean;
  onCancel: () => void;
  onSave: (service: Service) => void;
}) {
  const [priceType, setPriceType] = useState<Service["priceType"]>(service?.priceType ?? "quote");
  const [title, setTitle] = useState(service?.title ?? "");
  const [address, setAddress] = useState<string | null>(service?.slug ?? null);
  const needsAmount = priceType !== "free" && priceType !== "quote";

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    onSave({
      slug: read(form, "slug") || suggestAddress(title, "service"),
      title: read(form, "title"),
      category: read(form, "category"),
      summary: read(form, "summary"),
      description: read(form, "description"),
      imageUrl: read(form, "imageUrl"),
      amount: needsAmount ? readNumber(form, "amount") : null,
      currency: read(form, "currency") as Service["currency"],
      priceType,
      turnaround: read(form, "turnaround"),
      revisions: readNumber(form, "revisions"),
      workMode: read(form, "workMode") as Service["workMode"],
      included: read(form, "included"),
      requirements: read(form, "requirements"),
      options: read(form, "options"),
      visible: form.has("visible"),
      position: readNumber(form, "position") ?? 0,
      studio: form.has("studio")
    });
  }

  return (
    <form onSubmit={save} onInvalid={revealInvalidField} aria-label="Параметры услуги">
      <fieldset className={formGrid} disabled={pending}>
        <TextField label="Название услуги" name="title" value={title} onChange={(event) => setTitle(event.target.value)} required maxLength={120} wide placeholder="Например, сведение вокала" />
        <TextField label="Что получает клиент?" name="summary" defaultValue={service?.summary} maxLength={240} wide placeholder="Например, готовый микс вокала и инструментала" />
        <Field label="Как вы берёте оплату?" wide>
          <Select name="priceType" options={priceTypes} value={priceType} onChange={(event) => setPriceType(event.target.value as Service["priceType"])} className={fieldClass} />
        </Field>
        {needsAmount ? <TextField label="Стоимость" name="amount" type="number" step="0.01" min="0.01" max="100000000" defaultValue={service?.amount ?? ""} required /> : null}
        <Field label="Валюта" wide={!needsAmount}>
          <Select name="currency" defaultValue={service?.currency ?? "RUB"} options={["RUB", "EUR", "USD"].map((value) => ({ value, label: value }))} className={fieldClass} />
        </Field>
        <TextField label="Срок выполнения" name="turnaround" defaultValue={service?.turnaround} maxLength={120} placeholder="Например, 5 рабочих дней" />
        <WorkModeField value={service?.workMode} />
        <MoreFields label="Фото, описание и условия">
          <div className="min-w-0 sm:col-span-2"><PartnerShowcasePhotoField name="imageUrl" label="Фото услуги" value={service?.imageUrl} /></div>
          <TextAreaField label="Описание услуги" name="description" value={service?.description} maxLength={4000} wide />
          <TextField label="Категория" name="category" defaultValue={service?.category} maxLength={100} placeholder="Например, сведение" />
          <TextField label="Количество включённых правок" name="revisions" type="number" min={0} max={500} defaultValue={service?.revisions ?? ""} />
          <TextAreaField label="Что входит в стоимость" name="included" value={service?.included} maxLength={2000} />
          <TextAreaField label="Что предоставить клиенту" name="requirements" value={service?.requirements} maxLength={2000} />
          <TextAreaField label="Дополнительные опции" name="options" value={service?.options} maxLength={2000} />
          <TextField label="Порядок показа" name="position" type="number" min={0} max={10000} defaultValue={service?.position ?? 0} hint="Меньшее число поднимает услугу выше." />
          <AddressField value={address ?? suggestAddress(title, "service")} onChange={setAddress} label="Адрес услуги" />
          <div className="sm:col-span-2"><CheckboxField name="studio" label="Связать услугу с моей студией" checked={service?.studio} /></div>
        </MoreFields>
        <div className="sm:col-span-2">
          <CheckboxField name="visible" label="Показывать на витрине после публикации" checked={service?.visible ?? true} />
        </div>
        <div className="flex flex-wrap gap-2 sm:col-span-2">
          <Button type="submit" className="ux-button-primary min-h-11">Сохранить услугу</Button>
          <Button type="button" variant="outline" className="min-h-11" onClick={onCancel}>Отмена</Button>
        </div>
      </fieldset>
    </form>
  );
}

const menuItem = "flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm text-white hover:bg-white/[0.07] disabled:opacity-40";

export function ShowcaseServicesEditor({ services, pending, mutate, publicUrl, publishedServices }: {
  services: ServiceRow[]; pending: boolean; mutate: ShowcaseMutation; publicUrl: string | null; publishedServices: Record<string, string>;
}) {
  const [editing, setEditing] = useState<{ id?: string; value?: Service } | null>(null);
  const [draftKey, setDraftKey] = useState(0);
  const [includeArchived, setIncludeArchived] = useState(false);
  const activeServices = services.filter((service) => !service.archived);
  const archivedCount = services.length - activeServices.length;
  const visibleServices = includeArchived ? services : activeServices;

  function openEditor(next: { id?: string; value?: Service }) {
    setEditing(next);
    setDraftKey((current) => current + 1);
  }

  function duplicate(service: ServiceRow) {
    const suffix = services.length + 1;
    const prefix = service.slug.slice(0, 40);
    let version = suffix;
    while (services.some((entry) => entry.slug === `${prefix}-${version}`)) version += 1;
    openEditor({
      value: {
        ...service,
        title: `${service.title.slice(0, 110)} (копия)`,
        slug: `${prefix}-${version}`,
        visible: false
      }
    });
  }

  async function save(service: Service) {
    if (await mutate({ action: "saveService", id: editing?.id, service }, "Услуга сохранена.")) setEditing(null);
  }

  return (
    <PageSection className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-white">Ваши предложения</h2>
          <p className="mt-1 text-sm leading-6 text-white/65">У каждой опубликованной услуги будет своя ссылка для клиентов.</p>
        </div>
        <Button type="button" disabled={pending || Boolean(editing)} className="ux-button-primary min-h-11 w-full sm:w-auto" onClick={() => openEditor({})}>
          <Plus aria-hidden /> Добавить услугу
        </Button>
      </div>
      {editing ? (
        <div className="ux-surface-soft space-y-4 rounded-2xl p-4 sm:p-5">
          <h3 className="text-base font-semibold text-white">{editing.id ? "Редактирование услуги" : "Новая услуга"}</h3>
          <ServiceForm key={draftKey} service={editing.value} pending={pending} onCancel={() => setEditing(null)} onSave={(service) => void save(service)} />
        </div>
      ) : null}
      {!visibleServices.length && !editing ? (
        <div className="rounded-2xl border border-dashed border-white/15 p-5 text-sm text-white/65">
          <Store aria-hidden className="mb-3 size-5 text-[var(--ux-accent)]" />
          Добавьте первую услугу. Например, запись вокала, создание бита или разбор демо.
        </div>
      ) : null}
      {visibleServices.length ? (
        <ul className="divide-y divide-white/[0.06] overflow-hidden rounded-2xl border border-white/[0.07]">
          {visibleServices.map((service) => {
            const publishedSlug = publishedServices[service.id];
            const url = publicUrl && publishedSlug ? `${publicUrl.replace(/\/$/u, "")}/services/${publishedSlug}` : null;
            const [status, dot] = service.archived ? ["В архиве", "bg-white/30"]
              : service.hidden ? ["Скрыта модерацией", "bg-rose-400"]
              : url ? ["На витрине", "bg-emerald-400"]
              : service.visible ? ["Появится после публикации", "bg-sky-400"]
              : ["Скрыта", "bg-white/30"];
            const closeMenu = (event: MouseEvent) => (event.currentTarget.closest("details") as HTMLDetailsElement | null)?.removeAttribute("open");
            return (
              <li key={service.id} className={`flex min-w-0 items-center gap-3 bg-white/[0.02] px-4 py-3.5 sm:gap-4 ${service.archived ? "opacity-60" : ""}`}>
                <div className="min-w-0 flex-1">
                  <h3 className="truncate text-[15px] font-semibold text-white">{service.title}</h3>
                  <p className="mt-0.5 flex min-w-0 items-center gap-1.5 text-xs text-white/50">
                    <span className={`size-1.5 shrink-0 rounded-full ${dot}`} aria-hidden />
                    <span className="shrink-0">{status}</span>
                    {service.summary ? <span className="hidden truncate sm:inline">· {service.summary}</span> : null}
                  </p>
                </div>
                <div className="hidden shrink-0 text-right sm:block">
                  <p className="text-sm font-semibold tabular-nums text-white">{formatPrice(service)}</p>
                  {service.turnaround ? <p className="text-xs text-white/45">{service.turnaround}</p> : null}
                </div>
                {!service.archived ? (
                  <button type="button" disabled={pending || Boolean(editing)} onClick={() => openEditor({ id: service.id, value: service })} className="inline-flex min-h-9 shrink-0 items-center rounded-lg bg-white/[0.07] px-3 text-sm font-medium text-white hover:bg-white/[0.12] disabled:opacity-40">
                    Изменить
                  </button>
                ) : null}
                <details className="relative shrink-0">
                  <summary className="grid size-9 cursor-pointer list-none place-items-center rounded-lg text-white/55 hover:bg-white/[0.08] hover:text-white" aria-label={`Действия с услугой «${service.title}»`}>
                    <MoreHorizontal className="size-4" aria-hidden />
                  </summary>
                  <div className="absolute right-0 z-20 mt-1 w-56 rounded-2xl border border-white/10 bg-[#1a1b24] p-1.5 shadow-2xl">
                    {url ? (
                      <button type="button" className={menuItem} onClick={(event) => { void navigator.clipboard?.writeText(url); closeMenu(event); }}>
                        <Copy className="size-4" aria-hidden /> Скопировать ссылку
                      </button>
                    ) : null}
                    {!service.archived && !service.hidden && service.visible ? (
                      <Link href={`/dashboard/partner/showcase/preview?service=${encodeURIComponent(service.slug)}`} target="_blank" rel="noopener" className={menuItem}>
                        <ExternalLink className="size-4" aria-hidden /> Предпросмотр
                      </Link>
                    ) : null}
                    <button type="button" className={menuItem} disabled={pending || Boolean(editing)} onClick={(event) => { closeMenu(event); duplicate(service); }}>
                      <Copy className="size-4" aria-hidden /> Дублировать
                    </button>
                    {!service.archived ? (
                      <button type="button" className={`${menuItem} text-rose-300`} disabled={pending || Boolean(editing)} onClick={(event) => {
                        closeMenu(event);
                        if (window.confirm(`Архивировать услугу «${service.title}»? Её публичная страница станет недоступна.`)) {
                          void mutate({ action: "archiveService", id: service.id }, "Услуга перемещена в архив.");
                        }
                      }}>
                        <Archive className="size-4" aria-hidden /> В архив
                      </button>
                    ) : null}
                  </div>
                </details>
              </li>
            );
          })}
        </ul>
      ) : null}
      {archivedCount ? (
        <Button type="button" variant="ghost" aria-pressed={includeArchived} onClick={() => setIncludeArchived((current) => !current)}>
          <Archive aria-hidden /> {includeArchived ? "Скрыть архив" : `Показать архив (${archivedCount})`}
        </Button>
      ) : null}
    </PageSection>
  );
}

function PortfolioForm({ item, team, pending, onCancel, onSave }: {
  item?: PortfolioRow;
  team: string[];
  pending: boolean;
  onCancel: () => void;
  onSave: (item: Portfolio) => void;
}) {
  const [kind, setKind] = useState<Portfolio["kind"]>(item?.kind ?? "audio");
  const [sale, setSale] = useState(Boolean(item?.forSale));
  const beat = sale && kind !== "image";
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    onSave({
      title: read(form, "title"),
      client: read(form, "client"),
      coverUrl: read(form, "coverUrl"),
      description: read(form, "description"),
      role: read(form, "role"),
      url: read(form, "url"),
      genre: read(form, "genre"),
      year: readNumber(form, "year"),
      kind: read(form, "kind") as Portfolio["kind"],
      bpm: readNumber(form, "bpm") ?? undefined,
      musicalKey: read(form, "musicalKey"),
      serviceSlug: item?.serviceSlug,
      forSale: (kind !== "image" && form.has("forSale")) || undefined,
      beforeUrl: (!beat && read(form, "beforeUrl")) || undefined,
      member: read(form, "member") || undefined,
      author: (beat && read(form, "author")) || undefined,
      featured: form.has("featured"),
      rightsConfirmed: form.has("rightsConfirmed")
    });
  }

  return (
    <form onSubmit={save} aria-label="Данные работы">
      <fieldset className={formGrid} disabled={pending}>
        <TextField label="Название работы" name="title" maxLength={120} defaultValue={item?.title} required />
        <TextField label="Исполнитель или клиент" name="client" maxLength={120} defaultValue={item?.client} />
        <Field label="Тип материала"><Select name="kind" options={portfolioKinds} value={kind} onChange={(event) => setKind(event.target.value as Portfolio["kind"])} className={fieldClass} /></Field>
        {kind !== "image" ? (
          <label className="flex items-start gap-2.5 self-end pb-2 text-sm leading-5 text-white">
            <input type="checkbox" name="forSale" checked={sale} onChange={(event) => setSale(event.target.checked)} className="mt-0.5 size-4 shrink-0 accent-[var(--ux-accent)]" />
            Бит на продажу: кнопки «Арендовать» и «Купить» с вашими лицензиями
          </label>
        ) : null}
        {beat ? (
          <TextField label="ФИО автора — для договора" name="author" required maxLength={160} defaultValue={item?.author} wide
            placeholder="Например, Северов Олег Игоревич"
            hint="Так автор и лицензиар будут указаны в PDF-договоре, который получит покупатель. Для самозанятого или ИП — как в документах." />
        ) : null}
        {/* A beat is chosen by its cover first: it stands at the top, beside the list and in the player. */}
        <div className={beat ? "sm:col-span-2" : ""}>
          <PartnerShowcasePhotoField name="coverUrl" label={beat ? "Обложка бита" : "Обложка работы"} value={item?.coverUrl} shape={beat ? "square" : "wide"}
            hint={beat ? "Квадратная картинка: видна в списке битов и в плеере. Без обложки покажем ваш логотип." : undefined} />
        </div>
        {kind === "image" ? (
          <PartnerShowcasePhotoField name="url" label="Изображение работы" value={item?.kind === "image" ? item.url : undefined} />
        ) : (
          <TextField label={beat ? "Ссылка на бит · необязательно" : "Ссылка на материал"} name="url" type="url" required={!beat} maxLength={500}
            defaultValue={item?.kind === "image" ? undefined : item?.url} placeholder="https://"
            hint={beat ? "SoundCloud, YouTube или прямой MP3. Можно оставить пустой и после сохранения загрузить превью с тегом — оно будет играть на витрине." : undefined} />
        )}
        <TextField label="Ваша роль" name="role" maxLength={200} defaultValue={item?.role} />
        <TextField label="Жанр" name="genre" maxLength={60} defaultValue={item?.genre} />
        <TextField label="BPM" name="bpm" type="number" min={1} max={999} defaultValue={item?.bpm ?? ""} />
        <TextField label="Тональность" name="musicalKey" maxLength={24} defaultValue={item?.musicalKey} />
        <TextField label="Год создания" name="year" type="number" min={1900} max={new Date().getFullYear() + 1} defaultValue={item?.year ?? ""} />
        <TextAreaField label="Описание работы" name="description" maxLength={2000} value={item?.description} wide />
        {kind !== "image" && !beat ? (
          <TextField label="Версия «до» сведения" name="beforeUrl" type="url" maxLength={500} defaultValue={item?.beforeUrl} placeholder="https://" wide
            hint="Ссылка на исходник: на витрине появится переключатель «До / После». Ссылки на SoundCloud, Яндекс Музыку или прямые файлы MP3/WAV." />
        ) : null}
        {team.length ? (
          <Field label="Чья работа">
            <Select name="member" defaultValue={item?.member ?? ""} className={fieldClass}
              options={[{ value: "", label: "Студии целиком" }, ...team.map((name) => ({ value: name, label: name }))]} />
          </Field>
        ) : null}
        <div className="space-y-3 sm:col-span-2">
          <CheckboxField name="featured" label="Отметить работу как избранную" checked={item?.featured} />
          <CheckboxField name="rightsConfirmed" label="Подтверждаю, что у меня есть право разместить этот материал на публичной странице" checked={item?.rightsConfirmed} required />
        </div>
        <div className="flex flex-wrap gap-2 sm:col-span-2">
          <Button type="submit" className="ux-button-primary">Сохранить работу</Button>
          <Button type="button" variant="outline" onClick={onCancel}>Отмена</Button>
        </div>
      </fieldset>
    </form>
  );
}

export function ShowcasePortfolioEditor({ items, team = [], pending, mutate }: { items: PortfolioRow[]; team?: string[]; pending: boolean; mutate: ShowcaseMutation }) {
  const [editing, setEditing] = useState<PortfolioRow | "new" | null>(null);
  const [beatFiles, setBeatFiles] = useState<Record<string, BeatFilesState>>({});
  const saleIds = items.filter((item) => item.forSale).map((item) => item.id).join(",");

  useEffect(() => {
    if (!saleIds) return;
    let current = true;
    void fetch(`/api/partner/beats/files?ids=${saleIds}`, { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((result: { beats?: Record<string, BeatFilesState> } | null) => { if (current && result?.beats) setBeatFiles(result.beats); })
      .catch(() => undefined);
    return () => { current = false; };
  }, [saleIds]);

  async function save(item: Portfolio) {
    const id = typeof editing === "object" ? editing?.id : undefined;
    if (await mutate({ action: "savePortfolio", id, item }, "Работа сохранена в портфолио.")) setEditing(null);
  }

  return (
    <PageSection className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="showcase-portfolio" className="scroll-mt-24 text-xl font-semibold text-white">Примеры работ</h2>
          <p className="mt-1 text-sm text-white/65">Готовые треки, биты, примеры сведения, релизы или обложки. Музыка остаётся на SoundCloud, Яндекс Музыке или YouTube — на витрине играет их плеер.</p>
        </div>
        <Button type="button" variant="outline" disabled={pending || Boolean(editing)} onClick={() => setEditing("new")}>
          <Plus aria-hidden /> Добавить работу
        </Button>
      </div>
      {editing ? (
        <div className="ux-surface-soft rounded-2xl p-4 sm:p-5">
          <PortfolioForm item={editing === "new" ? undefined : editing} team={team} pending={pending} onCancel={() => setEditing(null)} onSave={(item) => void save(item)} />
        </div>
      ) : null}
      {!items.length && !editing ? <p className="text-sm text-white/65">Добавьте работы, которые можно показать клиентам.</p> : null}
      {items.length ? (
        <ul className="divide-y divide-white/10">
          {items.map((item) => (
            <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              {item.coverUrl && item.forSale ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={item.coverUrl} alt="" className="size-11 shrink-0 rounded-lg object-cover" />
              ) : null}
              <div className="min-w-0 flex-1">
                <h3 className="break-words font-medium text-white">{item.title}</h3>
                <p className="text-sm text-white/65">
                  {portfolioKinds.find(({ value }) => value === item.kind)?.label}
                  {item.forSale ? beatFiles[item.id]?.soldOut ? " · Бит продан" : " · Бит на продажу" : ""}
                  {item.beforeUrl ? " · До и после" : ""}
                  {item.member ? ` · ${item.member}` : ""}
                  {item.featured ? " · Избранная работа" : ""}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button type="button" size="sm" variant="outline" disabled={pending || Boolean(editing)} onClick={() => setEditing(item)}>Изменить</Button>
                <Button type="button" size="sm" variant="outline" disabled={pending || Boolean(editing)} onClick={() => {
                  if (window.confirm(`Удалить работу «${item.title}» из витрины?`)) {
                    void mutate({ action: "deletePortfolio", id: item.id }, "Работа удалена из портфолио.");
                  }
                }}>
                  <Trash2 aria-hidden /> Удалить
                </Button>
              </div>
              {item.forSale ? (
                <PartnerBeatFiles beatId={item.id} state={beatFiles[item.id]}
                  onChange={(state) => setBeatFiles((current) => ({ ...current, [item.id]: state }))} />
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </PageSection>
  );
}

const licenseTemplate: License[] = [
  {
    title: "MP3 лицензия", note: "MP3 без тегов, до 10 000 прослушиваний", amount: 1000, rent: true, files: ["mp3"],
    terms: { songs: 1, copies: 10_000, years: 1, credit: true, sync: false, performance: true }
  },
  {
    title: "WAV лицензия", note: "WAV и MP3, до 50 000 прослушиваний", amount: 1500, rent: true, files: ["mp3", "wav"],
    terms: { songs: 1, copies: 50_000, years: 2, credit: true, sync: true, performance: true }
  },
  {
    title: "Unlimited лицензия", note: "WAV и трек-аут, без ограничений по прослушиваниям", amount: 2000, rent: false, files: ["mp3", "wav", "trackout"],
    terms: { songs: 1, copies: 0, years: 0, credit: true, sync: true, performance: true }
  },
  {
    title: "Полные права (эксклюзив)", note: "Бит снимается с продажи и становится только вашим", amount: 12000, rent: false,
    files: ["mp3", "wav", "trackout"], exclusive: true,
    terms: { songs: 1, copies: 0, years: 0, credit: false, sync: true, performance: true }
  }
];

const deliveryKinds = [
  { value: "mp3", label: "MP3" },
  { value: "wav", label: "WAV" },
  { value: "trackout", label: "Трек-аут" }
] as const;

let rowKey = 0;
const withKeys = <T,>(rows: T[]) => rows.map((row) => ({ key: ++rowKey, row }));

/** Licences a client picks from on «Купить» and «Арендовать» beside every beat marked for sale. */
export function ShowcaseLicensesEditor({ draft, pending, mutate }: { draft: Profile; pending: boolean; mutate: ShowcaseMutation }) {
  const [rows, setRows] = useState(() => withKeys(draft.licenses ?? []));

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const count = (name: string) => Math.max(0, Math.round(Number(read(form, name) || 0)));
    const licenses: License[] = rows.map(({ key }) => {
      const exclusive = form.has(`license-exclusive-${key}`);
      const files = deliveryKinds.filter(({ value }) => form.has(`license-file-${value}-${key}`)).map(({ value }) => value);
      return {
        title: read(form, `license-title-${key}`),
        note: read(form, `license-note-${key}`),
        amount: Number(read(form, `license-amount-${key}`) || 0),
        rent: form.has(`license-rent-${key}`),
        files: files.length ? files : undefined,
        exclusive: exclusive || undefined,
        terms: {
          songs: Math.max(1, count(`license-songs-${key}`)),
          copies: count(`license-copies-${key}`),
          years: count(`license-years-${key}`),
          credit: form.has(`license-credit-${key}`),
          sync: form.has(`license-sync-${key}`),
          performance: form.has(`license-performance-${key}`)
        }
      };
    });
    void mutate({ action: "saveProfile", profile: {
      ...draft, licensor: read(form, "licensor"), licenses,
      beatRulesAcceptedAt: form.has("beatRules") ? draft.beatRulesAcceptedAt || "accepted" : undefined
    } }, "Лицензии сохранены.");
  }

  return (
    <PageSection>
      <h2 id="showcase-licenses" className="scroll-mt-24 text-xl font-semibold text-white">Лицензии на биты</h2>
      <p className="mb-5 mt-1 text-sm leading-6 text-white/65">
        Отметьте в «Примерах работ» биты на продажу и загрузите их файлы. Клиент выберет лицензию и оставит контакт,
        заявка придёт вам в Telegram. Оплату вы принимаете сами, а после неё нажимаете «Оплачено — выдать файлы»:
        покупатель получит файлы своей лицензии и PDF-договор с условиями ниже.
      </p>
      <form onSubmit={save} onInvalid={revealInvalidField} aria-label="Лицензии на биты">
        <fieldset disabled={pending} className="space-y-3">
          <TextField label="Лицензиар по умолчанию" name="licensor" defaultValue={draft.licensor} maxLength={160}
            placeholder="ФИО, самозанятый или ИП" hint="ФИО автора указывается у каждого бита. Это поле — запасное, для битов, где автор ещё не указан." />
          {rows.map(({ key, row }, index) => {
            const files = row.files ?? (row.exclusive ? ["mp3", "wav", "trackout"] : ["mp3", "wav"]);
            const terms = { songs: 1, copies: 0, years: 0, credit: false, sync: true, performance: true, ...row.terms };
            return (
              <div key={key} className="grid gap-3 rounded-2xl border border-white/10 bg-white/[0.025] p-4 sm:grid-cols-[minmax(0,1fr)_140px]">
                <TextField label={`Лицензия ${index + 1}`} name={`license-title-${key}`} defaultValue={row.title} required maxLength={60} placeholder="Например, WAV лицензия" />
                <TextField label="Цена, ₽" name={`license-amount-${key}`} type="number" min={0} max={10000000} step={1} defaultValue={row.amount} required />
                <TextField label="Что входит" name={`license-note-${key}`} defaultValue={row.note} maxLength={160} wide placeholder="Например, WAV и MP3, до 50 000 прослушиваний" />
                <fieldset className="sm:col-span-2">
                  <legend className="mb-2 text-sm font-medium text-white">Файлы покупателю</legend>
                  <div className="flex flex-wrap gap-x-5 gap-y-2">
                    {deliveryKinds.map(({ value, label }) => (
                      <CheckboxField key={value} name={`license-file-${value}-${key}`} label={label} checked={(files as string[]).includes(value)} />
                    ))}
                  </div>
                </fieldset>
                <details className="rounded-xl border border-white/[0.08] p-3 sm:col-span-2">
                  <summary className="cursor-pointer text-sm font-medium text-white">Условия в PDF-договоре</summary>
                  <div className="mt-3 grid gap-3 sm:grid-cols-3">
                    <TextField label="Песен на бите" name={`license-songs-${key}`} type="number" min={1} max={1000} defaultValue={terms.songs} />
                    <TextField label="Прослушиваний и копий" name={`license-copies-${key}`} type="number" min={0} max={1000000000} defaultValue={terms.copies} hint="0 — без ограничений" />
                    <TextField label="Срок, лет" name={`license-years-${key}`} type="number" min={0} max={99} defaultValue={terms.years} hint="0 — бессрочно" />
                    <div className="space-y-2 sm:col-span-3">
                      <CheckboxField name={`license-credit-${key}`} label="Указывать автора бита («prod. by …»)" checked={terms.credit} />
                      <CheckboxField name={`license-sync-${key}`} label="Клипы, реклама, кино, игры и ТВ" checked={terms.sync} />
                      <CheckboxField name={`license-performance-${key}`} label="Концерты и радио" checked={terms.performance} />
                    </div>
                  </div>
                </details>
                <div className="flex flex-wrap items-center justify-between gap-3 sm:col-span-2">
                  <div className="flex flex-wrap gap-x-5 gap-y-2">
                    <CheckboxField name={`license-rent-${key}`} label="Это аренда (кнопка «Арендовать»)" checked={row.rent} />
                    <CheckboxField name={`license-exclusive-${key}`} label="Полные права: после выдачи бит снимается с продажи" checked={row.exclusive} />
                  </div>
                  <Button type="button" size="sm" variant="outline" onClick={() => setRows((current) => current.filter((item) => item.key !== key))}>
                    <Trash2 aria-hidden /> Убрать
                  </Button>
                </div>
              </div>
            );
          })}
          <div className="rounded-2xl border border-white/10 bg-white/[0.025] p-4">
            <h3 className="text-sm font-semibold text-white">Правила продажи битов</h3>
            <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-sm leading-relaxed text-white/70">
              {BEAT_SALE_RULES.map((rule) => <li key={rule}>{rule}</li>)}
            </ol>
            <div className="mt-3">
              <CheckboxField name="beatRules" required label="Принимаю правила продажи битов" checked={Boolean(draft.beatRulesAcceptedAt)} />
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {rows.length < 6 ? (
              <Button type="button" variant="outline" onClick={() => setRows((current) => [...current, ...withKeys<License>([{ title: "", note: "", amount: 0, rent: false }])])}>
                <Plus aria-hidden /> Добавить лицензию
              </Button>
            ) : null}
            {!rows.length ? (
              <Button type="button" variant="outline" onClick={() => setRows(withKeys(licenseTemplate))}>Взять стандартный набор</Button>
            ) : null}
            <Button type="submit" className="ux-button-primary">Сохранить лицензии</Button>
          </div>
        </fieldset>
      </form>
    </PageSection>
  );
}

/** People of the studio or label: photo, role and experience, with their works under them on the showcase. */
export function ShowcaseTeamEditor({ draft, pending, mutate, label }: { draft: Profile; pending: boolean; mutate: ShowcaseMutation; label: boolean }) {
  const [rows, setRows] = useState(() => withKeys(draft.team ?? []));

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const team = rows.map(({ key }) => ({
      name: read(form, `member-name-${key}`),
      role: read(form, `member-role-${key}`),
      experience: read(form, `member-experience-${key}`),
      photoUrl: read(form, `member-photo-${key}`)
    }));
    if (new Set(team.map((member) => member.name.toLowerCase())).size !== team.length) {
      window.alert("У каждого человека должно быть своё имя: по нему к нему привязываются работы.");
      return;
    }
    void mutate({ action: "saveProfile", profile: { ...draft, team } }, label ? "Артисты сохранены." : "Команда сохранена.");
  }

  return (
    <PageSection>
      <h2 id="showcase-team" className="scroll-mt-24 text-xl font-semibold text-white">{label ? "Артисты лейбла" : "Команда"}</h2>
      <p className="mb-5 mt-1 text-sm leading-6 text-white/65">
        {label
          ? "Артисты, которых видят на странице лейбла. Их релизы можно привязать в «Примерах работ»."
          : "Кто работает у вас: фото, роль и стаж. В «Примерах работ» выберите, чья это работа, и она появится под человеком."}
      </p>
      <form onSubmit={save} onInvalid={revealInvalidField} aria-label={label ? "Артисты" : "Команда"}>
        <fieldset disabled={pending} className="space-y-3">
          {rows.map(({ key, row }) => (
            <div key={key} className="grid gap-4 rounded-2xl border border-white/10 bg-white/[0.025] p-4 sm:grid-cols-[auto_minmax(0,1fr)]">
              <PartnerShowcasePhotoField name={`member-photo-${key}`} label="Фото" shape="square" value={row.photoUrl} />
              <div className={formGrid}>
                <TextField label="Имя" name={`member-name-${key}`} defaultValue={row.name} required maxLength={80} placeholder="Например, Олег Северов" />
                <TextField label={label ? "Жанр или подпись" : "Роль"} name={`member-role-${key}`} defaultValue={row.role} maxLength={80} placeholder={label ? "Например, рэп" : "Например, звукоинженер"} />
                <TextField label={label ? "С лейблом" : "Стаж"} name={`member-experience-${key}`} defaultValue={row.experience} maxLength={60} placeholder={label ? "Например, с 2024 года" : "Например, стаж 3 года"} />
                <div className="flex items-end">
                  <Button type="button" size="sm" variant="outline" onClick={() => setRows((current) => current.filter((item) => item.key !== key))}>
                    <Trash2 aria-hidden /> Убрать
                  </Button>
                </div>
              </div>
            </div>
          ))}
          <div className="flex flex-wrap gap-2">
            {rows.length < 12 ? (
              <Button type="button" variant="outline" onClick={() => setRows((current) => [...current, ...withKeys([{ name: "", role: "", experience: "", photoUrl: "" }])])}>
                <Plus aria-hidden /> {label ? "Добавить артиста" : "Добавить человека"}
              </Button>
            ) : null}
            <Button type="submit" className="ux-button-primary">Сохранить</Button>
          </div>
        </fieldset>
      </form>
    </PageSection>
  );
}
