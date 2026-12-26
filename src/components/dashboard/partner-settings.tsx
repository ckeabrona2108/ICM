"use client";

import { ArrowUpRight, BadgeCheck, Check, ChevronDown, Disc3, MessagesSquare, Mic2, Music2, Palette, Store, UserRound } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";

import { ImprintSettings } from "@/components/imprint-settings";
import { PartnerConnectChannels } from "./partner-connect-channels";
import { PageSection } from "@/components/layout/dashboard-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import {
  ONBOARDING_API_OPTIONS,
  ONBOARDING_ARTIST_OPTIONS,
  ONBOARDING_RELEASE_OPTIONS,
  PARTNER_RELEASE_CHANNELS,
  PARTNER_RELEASE_MODES,
  PARTNER_STUDIO_SPECIALTY,
  type PartnerOnboarding,
  type PartnerReleaseMode,
  type PartnerSpecialty
} from "@/lib/partner-onboarding";
import { SPECIALTIES } from "@/lib/partner-showcase-schema";

const studioPath = "/dashboard/studio?tab=settings";
const skipOption = { value: "", label: "Не указано" };
const releaseVolumes = [skipOption, ...ONBOARDING_RELEASE_OPTIONS.map((value) => ({ value, label: value }))];
const artistVolumes = [skipOption, ...ONBOARDING_ARTIST_OPTIONS.map((value) => ({ value, label: value }))];
const apiOptions = [skipOption, ...ONBOARDING_API_OPTIONS.map(({ id, label }) => ({ value: id, label }))];
const releaseChannelOptions = [skipOption, ...PARTNER_RELEASE_CHANNELS.map(({ id, label }) => ({ value: id, label }))];
const labelClassName = "grid gap-2 text-sm font-medium text-white";
const optionInputClassName = "peer absolute inset-0 z-10 m-0 h-full w-full cursor-pointer opacity-0";
const optionClassName = "rounded-xl border border-white/10 bg-white/[0.03] transition group-hover:border-white/25 peer-checked:border-[#7b61ff]/60 peer-checked:bg-[#7b61ff]/[0.12] peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[#7b61ff]";

export function PartnerSettings({ brandName, setup, initialSpecialties, initialStudioAvailable, studioConfigured = false }: {
  brandName: string;
  setup: PartnerOnboarding | null;
  initialSpecialties: PartnerSpecialty[];
  initialStudioAvailable: boolean;
  /** The studio card or schedule has been saved once: the button then edits it. */
  studioConfigured?: boolean;
}) {
  const router = useRouter();
  const [specialties, setSpecialties] = useState(initialSpecialties);
  const [releaseMode, setReleaseMode] = useState<PartnerReleaseMode | null>(setup?.releaseMode ?? null);
  const [studioAvailable, setStudioAvailable] = useState(initialStudioAvailable);
  const [ready, setReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => setReady(true), []);

  function toggleSpecialty(specialty: PartnerSpecialty) {
    setSpecialties((current) => current.includes(specialty)
      ? current.filter((value) => value !== specialty)
      : [...current, specialty]);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (!specialties.length || !releaseMode) {
      setMessage({ ok: false, text: !specialties.length ? "Выберите хотя бы одно направление." : "Выберите, как вы выпускаете музыку." });
      return;
    }
    setSaving(true);
    setMessage(null);
    try {
      const response = await fetch("/api/partner/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          brandName: form.get("brandName"),
          specialties,
          releaseMode,
          releaseChannel: form.get("releaseChannel") || null,
          releasesPerMonth: form.get("releasesPerMonth") || null,
          artistsPerMonth: form.get("artistsPerMonth") || null,
          wantsApi: form.get("wantsApi") || null
        })
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || !result) throw new Error(result?.error ?? "Не удалось сохранить настройки.");
      const studioOpened = !studioAvailable && result.studioAvailable;
      setStudioAvailable(Boolean(result.studioAvailable));
      setMessage({ ok: true, text: studioOpened ? "Настройки сохранены. Теперь можно настроить студию." : "Настройки сохранены." });
      router.refresh();
    } catch (error) {
      setMessage({ ok: false, text: error instanceof Error ? error.message : "Не удалось сохранить настройки." });
    } finally {
      setSaving(false);
    }
  }

  const hasStudioSelection = specialties.includes(PARTNER_STUDIO_SPECIALTY);
  const isReleasing = releaseMode === "own" || releaseMode === "clients";
  const releasesHref = releaseMode === "planning" ? "/dashboard/releases/new" : "/dashboard/releases";
  // «What do you want to change?» — one tile per part of the cabinet, each leads to where it is edited.
  const tiles = [
    {
      href: "/dashboard/partner/showcase", icon: Store, title: "Витрина и услуги",
      text: "Описание, услуги и цены, которые видят клиенты."
    },
    studioAvailable
      ? { href: studioPath, icon: Mic2, title: "Своя студия", text: studioConfigured ? "Фото, адрес, цена и расписание записи." : "Настройте карточку и расписание записи." }
      : { href: "#account", icon: Mic2, title: "Своя студия", text: hasStudioSelection ? "Сохраните настройки — откроется карточка студии." : "Отметьте «Студия звукозаписи» в направлениях." },
    { href: "/dashboard/partner/beats", icon: Disc3, title: "Мои биты", text: "Биты с файлами и лицензиями для витрины." },
    { href: "/dashboard/partner/appearance", icon: Palette, title: "Фото и оформление", text: "Логотип, фон кабинета и цвет витрины." },
    { href: "#distribution", icon: Music2, title: "Дистрибуция", text: "Как вы выпускаете музыку и сколько релизов." },
    { href: "#connect", icon: MessagesSquare, title: "Связь с клиентами", text: "Telegram и VK для чатов с клиентами." },
    { href: "#account", icon: UserRound, title: "Аккаунт", text: "Название проекта и направления." },
    { href: "#imprint", icon: BadgeCheck, title: "Лейбл и импринт", text: "Название лейбла в релизах." }
  ];

  return (
    <div className="space-y-8">
      <section aria-labelledby="settings-map" className="space-y-3">
        <h2 id="settings-map" className="text-[15px] font-semibold text-white">Что настроить?</h2>
        <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
          {tiles.map(({ href, icon: Icon, title, text }) => {
            const internal = href.startsWith("#");
            const tileClass = "group flex min-h-[104px] flex-col rounded-2xl border border-white/10 bg-white/[0.03] p-4 transition-[transform,background-color,border-color] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] hover:border-white/20 hover:bg-white/[0.05] active:scale-[0.98]";
            const inner = (
              <>
                <span className="flex items-center justify-between">
                  <span className="grid size-9 place-items-center rounded-full bg-white/[0.06] text-white/70 transition-colors group-hover:text-white"><Icon className="size-4" aria-hidden /></span>
                  {internal ? <ChevronDown className="size-4 text-white/50" aria-hidden /> : <ArrowUpRight className="size-4 text-white/50 transition-colors group-hover:text-white/70" aria-hidden />}
                </span>
                <span className="mt-3 text-[14px] font-semibold text-white">{title}</span>
                <span className="mt-0.5 text-[12.5px] leading-5 text-white/60">{text}</span>
              </>
            );
            return internal
              ? <a key={title} href={href} className={tileClass}>{inner}</a>
              : <Link key={title} href={href} className={tileClass}>{inner}</Link>;
          })}
        </div>
      </section>

      <form id="main" className="min-w-0 space-y-8" onSubmit={save}>
        <SettingsBlock id="account" title="Аккаунт" text="Как вас видят клиенты и чем вы занимаетесь.">
          <PageSection className="space-y-5">
          <label className={labelClassName}>
            Имя или название проекта
            <Input className="ux-control" name="brandName" defaultValue={brandName} required minLength={2} maxLength={80} />
          </label>
          <fieldset className="space-y-3" disabled={!ready || saving}>
            <legend className="text-[15px] font-semibold text-white">Чем вы занимаетесь?</legend>
            <p className="text-sm text-white/65">Выберите все подходящие направления.</p>
            <div className="flex flex-wrap gap-2">
              {SPECIALTIES.map((specialty) => (
                <label key={specialty} className="group relative inline-flex max-w-full">
                  <input
                    type="checkbox"
                    className={optionInputClassName}
                    checked={specialties.includes(specialty)}
                    onChange={() => toggleSpecialty(specialty)}
                  />
                  <span className={`${optionClassName} inline-flex min-h-11 items-center gap-1.5 px-3 py-2 text-sm font-medium text-white/90`}>
                    {specialties.includes(specialty) ? <Check aria-hidden className="size-3.5 shrink-0" /> : null}
                    {specialty}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          </PageSection>
        </SettingsBlock>

        <SettingsBlock
          id="distribution"
          title="Дистрибуция"
          text="Как вы выпускаете музыку. От этого зависит, какие разделы открыты в кабинете."
          action={releaseMode && releaseMode !== "none" ? (
            <Link href={releasesHref} className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/[0.12] px-4 text-[13px] font-semibold text-white/85 transition-colors hover:bg-white/[0.05] hover:text-white">
              {releaseMode === "planning" ? "Создать черновик" : "Перейти к релизам"} <ArrowUpRight className="size-3.5" aria-hidden />
            </Link>
          ) : null}
        >
          <PageSection className="space-y-5">
          <fieldset className="space-y-3" disabled={!ready || saving}>
            <legend className="text-[15px] font-semibold text-white">Как вы выпускаете музыку?</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {PARTNER_RELEASE_MODES.map(({ id, label, description }) => (
                <label key={id} className="group relative grid">
                  <input
                    className={optionInputClassName}
                    type="radio"
                    name="releaseMode"
                    value={id}
                    checked={releaseMode === id}
                    onChange={() => setReleaseMode(id)}
                  />
                  <span className={`${optionClassName} grid gap-1 p-3.5 text-sm text-white`}>
                    <span className="font-semibold">{label}</span>
                    <span className="text-white/60">{description}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          <div className={isReleasing ? "grid gap-3 sm:grid-cols-2" : "hidden"}>
            <label className={labelClassName}>
              Где вы выпускаете музыку?
              <Select className="ux-control" name="releaseChannel" defaultValue={setup?.releaseChannel ?? ""} options={releaseChannelOptions} />
            </label>
            <label className={labelClassName}>
              Релизов в месяц
              <Select className="ux-control" name="releasesPerMonth" defaultValue={setup?.releasesPerMonth ?? ""} options={releaseVolumes} />
            </label>
            <label className={releaseMode === "clients" ? labelClassName : "hidden"}>
              Артистов в месяц
              <Select className="ux-control" name="artistsPerMonth" defaultValue={setup?.artistsPerMonth ?? ""} options={artistVolumes} />
            </label>
          </div>
          <details className="rounded-[16px] border border-white/10 px-4 py-3 text-sm text-white/80">
            <summary className="min-h-7 cursor-pointer font-medium">Интеграция для своего сайта</summary>
            <label className={`${labelClassName} mt-2`}>
              Нужен API для вашего сайта?
              <Select className="ux-control" name="wantsApi" defaultValue={setup?.wantsApi ?? ""} options={apiOptions} />
            </label>
          </details>
          </PageSection>
        </SettingsBlock>

        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" size="lg" className="ux-button-primary w-full sm:w-auto" disabled={!ready || saving}>
            {saving ? "Сохраняем…" : "Сохранить настройки"}
          </Button>
          {message ? (
            <p role={message.ok ? "status" : "alert"} className={message.ok ? "text-sm text-emerald-300" : "text-sm text-rose-300"}>{message.text}</p>
          ) : null}
        </div>
      </form>

      <SettingsBlock
        id="connect"
        title="Связь с клиентами"
        text="Подключите Telegram или VK: клиенты пишут туда, а вы отвечаете в «Чатах с клиентами». Это необязательно — без канала заявки приходят с витрины."
        action={
          <Link href="/dashboard/partner/connect" className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/[0.12] px-4 text-[13px] font-semibold text-white/85 transition-colors hover:bg-white/[0.05] hover:text-white">
            Открыть чаты <ArrowUpRight className="size-3.5" aria-hidden />
          </Link>
        }
      >
        <PartnerConnectChannels />
      </SettingsBlock>

      <SettingsBlock id="imprint" title="Лейбл и импринт" text="Название лейбла, которое уходит на площадки вместе с релизами.">
        <ImprintSettings />
      </SettingsBlock>
    </div>
  );
}

/** One titled part of the settings page; the tiles on top jump to it. */
function SettingsBlock({ id, title, text, action, children }: {
  id: string;
  title: string;
  text: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="min-w-0 scroll-mt-28 space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h2 id={`${id}-title`} className="text-[19px] font-semibold tracking-[-0.01em] text-white">{title}</h2>
          <p className="mt-1 max-w-2xl text-[13.5px] leading-6 text-white/55">{text}</p>
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}
