"use client";

import { ArrowUpRight, Check, ImageUp, Mic2, Music2, Store } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";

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
const optionClassName = "rounded-xl border border-white/10 bg-white/[0.03] transition group-hover:border-white/25 peer-checked:border-[var(--ux-accent)] peer-checked:bg-[var(--ux-accent)]/15 peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--ux-accent)]";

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
  return (
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.8fr)_minmax(17rem,1fr)]">
      <nav aria-label="Разделы настроек" className="-mx-1 flex min-w-0 gap-2 overflow-x-auto px-1 pb-1 xl:col-span-2">
        {[
          ["#main", "Основное"],
          ["#connect", "Связь с клиентами"],
          ["#imprint", "Импринт"],
          ["/dashboard/partner/appearance", "Оформление"]
        ].map(([href, label]) => (
          <a key={href} href={href} className="shrink-0 whitespace-nowrap rounded-full border border-white/10 bg-white/[0.04] px-3.5 py-2 text-sm text-white/80 transition hover:border-white/25 hover:text-white">
            {label}
          </a>
        ))}
      </nav>
      <form id="main" className="min-w-0 scroll-mt-28 space-y-4" onSubmit={save}>
        <PageSection className="space-y-5">
          <label className={labelClassName}>
            Имя или название проекта
            <Input className="ux-control" name="brandName" defaultValue={brandName} required minLength={2} maxLength={80} />
          </label>
          <fieldset className="space-y-3" disabled={!ready || saving}>
            <legend className="text-[19px] font-semibold tracking-tight text-white">Чем вы занимаетесь?</legend>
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

        <PageSection className="space-y-5">
          <fieldset className="space-y-3" disabled={!ready || saving}>
            <legend className="text-[19px] font-semibold tracking-tight text-white">Как вы выпускаете музыку?</legend>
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
          <details className="rounded-xl border border-white/10 p-3 text-sm text-white/80">
            <summary className="min-h-7 cursor-pointer font-medium">Интеграция для своего сайта</summary>
            <label className={`${labelClassName} mt-2`}>
              Нужен API для вашего сайта?
              <Select className="ux-control" name="wantsApi" defaultValue={setup?.wantsApi ?? ""} options={apiOptions} />
            </label>
          </details>
        </PageSection>

        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" size="lg" className="ux-button-primary w-full sm:w-auto" disabled={!ready || saving}>
            {saving ? "Сохраняем…" : "Сохранить настройки"}
          </Button>
          {message ? (
            <p role={message.ok ? "status" : "alert"} className={message.ok ? "text-sm text-emerald-300" : "text-sm text-rose-300"}>{message.text}</p>
          ) : null}
        </div>
      </form>

      <aside className="min-w-0 space-y-4" aria-label="Разделы партнёра">
        <PageSection className="space-y-4">
          <div id="studio" className="scroll-mt-28">
            <Mic2 aria-hidden className="mb-3 size-5 text-[var(--ux-accent)]" />
            <h2 className="font-semibold text-white">Своя студия</h2>
            <p className="mt-1 text-sm leading-6 text-white/65">
              {studioAvailable
                ? "Добавьте фото и адрес, укажите цену, настройте расписание записи."
                : hasStudioSelection ? "Сохраните настройки, чтобы открыть карточку и расписание студии."
                : "Добавьте направление «Студия звукозаписи», чтобы настроить карточку и принимать запись."}
            </p>
          </div>
          {studioAvailable ? (
            <Button asChild variant="outline" className="w-full justify-between sm:w-auto">
              <Link href={studioPath}>{studioConfigured ? "Редактировать студию" : "Настроить студию"} <ArrowUpRight aria-hidden /></Link>
            </Button>
          ) : null}
        </PageSection>
        <PageSection className="space-y-4">
          <div>
            <ImageUp aria-hidden className="mb-3 size-5 text-[var(--ux-accent)]" />
            <h2 className="font-semibold text-white">Фото и обложка</h2>
            <p className="mt-1 text-sm leading-6 text-white/65">Загрузите фото с телефона для своей публичной страницы.</p>
          </div>
          <Button asChild variant="outline" className="w-full justify-between sm:w-auto">
            <Link href="/dashboard/partner/showcase#photos">Открыть фотографии <ArrowUpRight aria-hidden /></Link>
          </Button>
        </PageSection>
        {releaseMode && releaseMode !== "none" ? (
          <PageSection className="space-y-4">
            <div>
              <Music2 aria-hidden className="mb-3 size-5 text-[var(--ux-accent)]" />
              <h2 className="font-semibold text-white">Дистрибуция</h2>
              <p className="mt-1 text-sm leading-6 text-white/65">
                {releaseMode === "planning" ? "Начните с черновика и добавьте трек, обложку и данные артиста." : "Готовьте релизы, следите за модерацией и управляйте своим каталогом."}
              </p>
            </div>
            <Button asChild variant="outline" className="w-full justify-between sm:w-auto">
              <Link href={releaseMode === "planning" ? "/dashboard/releases/new" : "/dashboard/releases"}>
                {releaseMode === "planning" ? "Создать черновик" : "Перейти к релизам"} <ArrowUpRight aria-hidden />
              </Link>
            </Button>
          </PageSection>
        ) : releaseMode === "none" ? (
          <PageSection className="space-y-4">
            <div>
              <Store aria-hidden className="mb-3 size-5 text-[var(--ux-accent)]" />
              <h2 className="font-semibold text-white">Мои услуги</h2>
              <p className="mt-1 text-sm leading-6 text-white/65">Добавьте услугу, чтобы клиенты видели цену, сроки и могли оставить заявку.</p>
            </div>
            <Button asChild variant="outline" className="w-full justify-between sm:w-auto">
              <Link href="/dashboard/partner/showcase/services">Добавить услугу <ArrowUpRight aria-hidden /></Link>
            </Button>
          </PageSection>
        ) : null}
      </aside>
      <section id="connect" className="min-w-0 scroll-mt-28 space-y-4 xl:col-span-2">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-xl font-semibold text-white">Связь с клиентами</h2>
            <p className="mt-1 max-w-2xl text-sm leading-6 text-white/65">
              Подключите Telegram или VK: клиенты пишут туда, а вы отвечаете в разделе «Чаты с клиентами». Это необязательно — без канала заявки приходят с витрины.
            </p>
          </div>
          <Link className="inline-flex items-center gap-1 text-sm text-violet-300 hover:underline" href="/dashboard/partner/connect">
            Открыть чаты <ArrowUpRight aria-hidden className="size-4" />
          </Link>
        </div>
        <PartnerConnectChannels />
      </section>
      <div id="imprint" className="min-w-0 scroll-mt-28 xl:col-span-2"><ImprintSettings /></div>
    </div>
  );
}
