"use client";

import Link from "next/link";
import { AlertCircle, CheckCircle2, ExternalLink, Eye, Globe2, Loader2, Send, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { PartnerCopyButton } from "@/components/dashboard/partner-copy-button";
import {
  ShowcasePortfolioEditor,
  ShowcaseProfileForm,
  ShowcaseTeamEditor,
  ShowcaseServicesEditor,
  type ShowcaseData,
  type ShowcaseMutation
} from "@/components/dashboard/partner-showcase-fields";
import { PageSection } from "@/components/layout/dashboard-shell";
import { Button } from "@/components/ui/button";
import type { Profile } from "@/lib/partner-showcase-schema";
import { showcaseKind } from "@/lib/partner-showcase-kind";

const endpoint = "/api/partner/showcase";
const dashboardPath = "/dashboard/partner/showcase";
const servicesPath = `${dashboardPath}/services`;

function publicationDescription(status: string, publicUrl: string | null, hasDraft: boolean, canPublish: boolean) {
  if (!hasDraft) return "Заполните и сохраните профиль, чтобы открыть предпросмотр.";
  if (status === "pending") return "Витрину смотрит модератор ICECREAMMUSIC: так клиенты видят только настоящие студии. После одобрения здесь появится кнопка «Опубликовать», и ссылка заработает.";
  if (canPublish) return "Проверка пройдена. Нажмите «Опубликовать», когда будете готовы показать страницу.";
  if (status === "rejected" || status === "changes_requested") return "Обновите черновик с учётом замечаний и отправьте его снова.";
  if (status === "suspended") return "Витрина временно скрыта. Причина указана ниже.";
  if (publicUrl && status === "empty") return "Посетители пока видят предыдущую версию. Отправьте правки на проверку.";
  if (publicUrl) return "Страница открыта. Ссылку можно отправить клиенту или добавить в соцсети.";
  return "Откройте предпросмотр. Если всё готово, отправьте витрину на проверку: модератор ICECREAMMUSIC её посмотрит, и после одобрения ссылка заработает.";
}

async function readShowcase(options?: RequestInit): Promise<ShowcaseData> {
  const response = await fetch(endpoint, { cache: "no-store", ...options });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) {
    throw new Error(result?.error ?? "Витрина временно недоступна.");
  }
  return result;
}

export function PartnerShowcaseEditor({
  mode,
  siteUrl,
  suggestedName,
  suggestedSpecialties,
  accountSlug
}: {
  mode: "profile" | "services";
  accountSlug?: string;
  /** The partner's own address, where the published showcase opens. */
  siteUrl: string;
  suggestedName?: string;
  suggestedSpecialties?: Profile["specialties"];
}) {
  const [data, setData] = useState<ShowcaseData | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const [pending, setPending] = useState(false);
  const [profileEdited, setProfileEdited] = useState(false);
  const mutationInFlight = useRef(false);
  const hasData = Boolean(data);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    void readShowcase({ signal: controller.signal }).then(
      (result) => {
        if (controller.signal.aborted) return;
        setData(result);
        setLoading(false);
      },
      (failure: unknown) => {
        if (controller.signal.aborted) return;
        setError(failure instanceof Error ? failure.message : "Не удалось загрузить витрину.");
        setLoading(false);
      }
    );
    return () => controller.abort();
  }, [attempt]);

  useEffect(() => {
    if (mode !== "profile" || loading || !hasData) return;
    const anchor = window.location.hash.slice(1);
    if (!["photos", "showcase-profile", "showcase-portfolio"].includes(anchor)) return;
    const frame = window.requestAnimationFrame(() => document.getElementById(anchor)?.scrollIntoView({ block: "start" }));
    return () => window.cancelAnimationFrame(frame);
  }, [hasData, loading, mode]);

  const mutate: ShowcaseMutation = async (input, message) => {
    if (mutationInFlight.current) return false;
    mutationInFlight.current = true;
    setPending(true);
    setError(null);
    setNotice(null);
    try {
      const result = await readShowcase({
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input)
      });
      setData(result);
      if (input.action === "saveProfile") setProfileEdited(false);
      setNotice(message);
      return true;
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Не удалось сохранить изменения.");
      return false;
    } finally {
      mutationInFlight.current = false;
      setPending(false);
    }
  };

  if (loading) {
    return (
      <PageSection className="space-y-4">
        <p role="status" className="sr-only">Загружаем витрину</p>
        <div aria-hidden className="h-6 w-40 animate-pulse rounded-lg bg-white/10 motion-reduce:animate-none" />
        <div aria-hidden className="h-28 animate-pulse rounded-2xl bg-white/[0.05] motion-reduce:animate-none" />
      </PageSection>
    );
  }

  if (!data) {
    return (
      <PageSection className="space-y-3">
        <p role="alert" className="text-sm text-rose-300">{error ?? "Витрина временно недоступна."}</p>
        <Button type="button" variant="outline" onClick={() => setAttempt((previous) => previous + 1)}>
          Повторить загрузку
        </Button>
      </PageSection>
    );
  }

  const publicUrl = data.publishedSlug ? siteUrl : null;
  const activeServices = data.services.filter((service) => !service.archived);
  const tabs = [
    { href: dashboardPath, label: "Профиль", active: mode === "profile", count: null },
    { href: servicesPath, label: "Услуги", active: mode === "services", count: activeServices.length || null }
  ];

  return (
    <>
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="font-display text-[32px] font-semibold leading-tight tracking-[-0.04em] text-white sm:text-[36px]">Витрина</h1>
          <p className="mt-1.5 text-[15px] text-white/60">Ваша страница для клиентов: кто вы, что делаете и сколько стоит.</p>
        </div>
        <nav aria-label="Разделы витрины" className="flex rounded-full bg-white/[0.05] p-1">
          {tabs.map(({ href, label, active, count }) => (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              className={`inline-flex min-h-9 items-center gap-1.5 rounded-full px-4 text-sm font-medium transition ${active ? "bg-white text-[#12131b]" : "text-white/70 hover:text-white"}`}
            >
              {label}{count ? <span className={`text-xs tabular-nums ${active ? "text-[#12131b]/55" : "text-white/45"}`}>{count}</span> : null}
            </Link>
          ))}
        </nav>
      </header>

      {error || notice || pending ? (
        <div className="fixed inset-x-4 bottom-[calc(var(--dashboard-mobile-bottom-nav-height,4rem)+env(safe-area-inset-bottom)+12px)] z-40 flex min-h-12 items-center gap-3 rounded-2xl border border-white/15 bg-[#1a1725] px-4 py-2 shadow-lg lg:inset-x-auto lg:bottom-5 lg:right-5 lg:min-w-64 lg:max-w-sm">
          {error ? <p role="alert" className="flex min-w-0 flex-1 items-center gap-2 break-words text-sm text-rose-200"><AlertCircle className="size-4 shrink-0" aria-hidden />{error}</p> : null}
          {notice ? <p role="status" className="flex min-w-0 flex-1 items-center gap-2 break-words text-sm text-emerald-200"><CheckCircle2 className="size-4 shrink-0" aria-hidden />{notice}</p> : null}
          {pending ? <p role="status" className="flex min-w-0 flex-1 items-center gap-2 text-sm text-white/75"><Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />Сохраняем изменения</p> : null}
          {!pending ? (
            <Button type="button" variant="ghost" size="icon" className="size-9 shrink-0" aria-label="Закрыть сообщение" onClick={() => { setError(null); setNotice(null); }}>
              <X aria-hidden />
            </Button>
          ) : null}
        </div>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_300px] lg:items-start">
        <aside className="lg:sticky lg:top-24 lg:order-2">
          <PublishCard data={data} publicUrl={publicUrl} pending={pending} profileEdited={profileEdited} mutate={mutate} />
        </aside>
        <div className="min-w-0 space-y-5 lg:order-1">
          {mode === "profile" ? (
            <>
              <ShowcaseProfileForm accountSlug={accountSlug} draft={data.draft} suggestedName={suggestedName} suggestedSpecialties={suggestedSpecialties} pending={pending} mutate={mutate} onEdit={() => setProfileEdited(true)} />
              {data.draft && (["beat", "studio"].includes(showcaseKind(data.draft.specialties)) || data.portfolio.some((item) => item.forSale)) ? (
                <PageSection className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="text-lg font-semibold text-white">Биты на продажу</h2>
                    <p className="mt-1 text-sm text-white/65">Биты, их файлы и лицензии — в разделе «Мои биты». Там же загрузка, и биты сразу появляются на витрине.</p>
                  </div>
                  <Button asChild className="ux-button-primary"><Link href="/dashboard/partner/beats">Мои биты</Link></Button>
                </PageSection>
              ) : null}
              {data.draft ? <ShowcasePortfolioEditor items={data.portfolio.filter((item) => !item.forSale)} team={(data.draft.team ?? []).map((member) => member.name)} pending={pending} mutate={mutate} /> : null}
              {data.draft && (["studio", "label"].includes(showcaseKind(data.draft.specialties)) || data.draft.team?.length) ? (
                <ShowcaseTeamEditor key={`team-${data.draft.team?.length ?? 0}`} draft={data.draft} label={showcaseKind(data.draft.specialties) === "label"} pending={pending} mutate={mutate} />
              ) : null}
            </>
          ) : data.draft ? (
            <ShowcaseServicesEditor services={data.services} pending={pending} mutate={mutate} publicUrl={publicUrl} publishedServices={data.publishedServices} />
          ) : (
            <PageSection className="space-y-3">
              <h2 className="text-lg font-semibold text-white">Сначала заполните витрину</h2>
              <p className="text-sm text-white/65">Сохраните профиль, чтобы добавить услуги в черновик витрины.</p>
              <Button asChild className="ux-button-primary"><Link href={dashboardPath}>Настроить витрину</Link></Button>
            </PageSection>
          )}
        </div>
      </div>
    </>
  );
}

const STATUS_TONE: Record<string, string> = {
  live: "bg-emerald-400/15 text-emerald-200",
  pending: "bg-sky-400/15 text-sky-200",
  ready: "bg-violet-400/20 text-violet-100",
  warn: "bg-amber-400/15 text-amber-200",
  muted: "bg-white/[0.08] text-white/70"
};

function brandInitials(name?: string) {
  return (name ?? "").split(/\s+/u).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("") || "?";
}

/** Mini preview of the page, its state and the one thing to do next. */
function PublishCard({ data, publicUrl, pending, profileEdited, mutate }: {
  data: ShowcaseData; publicUrl: string | null; pending: boolean; profileEdited: boolean; mutate: ShowcaseMutation;
}) {
  const draft = data.draft;
  const status = data.reviewStatus;
  const live = Boolean(publicUrl);
  const [label, tone] = data.canPublish ? ["Можно публиковать", "ready"]
    : status === "pending" ? ["На проверке", "pending"]
    : status === "suspended" ? ["Приостановлена", "warn"]
    : status === "changes_requested" ? ["Нужны правки", "warn"]
    : status === "rejected" ? ["Отклонена", "warn"]
    : live ? ["Открыта", "live"]
    : ["Черновик", "muted"];
  const canSubmit = Boolean(draft) && ["empty", "changes_requested", "rejected"].includes(status);

  return (
    <section aria-label="Публикация" className="overflow-hidden rounded-[24px] border border-white/[0.08] bg-white/[0.03]">
      <div className="relative hidden h-24 bg-[#1b1830] lg:block">
        {draft?.coverUrl ? <img src={draft.coverUrl} alt="" className="absolute inset-0 size-full object-cover opacity-80" /> : (
          <div aria-hidden className="absolute inset-0 bg-[radial-gradient(circle_at_20%_20%,rgba(123,97,255,0.55),transparent_55%),radial-gradient(circle_at_85%_30%,rgba(82,208,255,0.25),transparent_45%),linear-gradient(135deg,#1b1640,#0f1020)]" />
        )}
        <span className={`absolute right-3 top-3 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium backdrop-blur ${STATUS_TONE[tone]}`}>
          <span className="size-1.5 rounded-full bg-current" aria-hidden /> {label}
        </span>
      </div>
      <div className="relative px-5 pb-5 pt-4 lg:pt-0">
        <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium lg:hidden ${STATUS_TONE[tone]}`}>
          <span className="size-1.5 rounded-full bg-current" aria-hidden /> Витрина: {label.toLowerCase()}
        </span>
        <div className="-mt-8 hidden size-16 place-items-center overflow-hidden rounded-[20px] border-4 border-[#14151d] bg-[linear-gradient(135deg,#7b61ff,#3b2a9e)] text-lg font-semibold text-white lg:grid">
          {draft?.logoUrl ? <img src={draft.logoUrl} alt="" className="size-full object-cover" /> : brandInitials(draft?.brandName)}
        </div>
        <p className="mt-2 hidden truncate text-base font-semibold text-white lg:block">{draft?.brandName || "Название не указано"}</p>
        <p className="mt-0.5 line-clamp-2 hidden text-sm text-white/55 lg:block">{draft?.summary || "Пара слов о том, чем вы помогаете артистам."}</p>

        <p className="mt-3 text-sm leading-relaxed text-white/65 lg:mt-4">{publicationDescription(status, publicUrl, Boolean(draft), data.canPublish)}</p>
        {data.reason ? <p className="mt-2 whitespace-pre-wrap break-words rounded-xl bg-amber-400/10 px-3 py-2 text-sm text-amber-100">{data.reason}</p> : null}
        {profileEdited ? <p className="mt-2 text-sm text-amber-200">Сначала сохраните изменения.</p> : null}

        <div className="mt-4 space-y-2">
          {data.canPublish ? (
            <button type="button" disabled={pending || profileEdited} onClick={() => void mutate({ action: "publish" }, "Витрина опубликована.")} className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[var(--ux-accent)] px-4 text-sm font-semibold text-white hover:brightness-110 disabled:opacity-50">
              <Globe2 className="size-4" aria-hidden /> Опубликовать
            </button>
          ) : canSubmit ? (
            <button type="button" disabled={pending || profileEdited} onClick={() => void mutate({ action: "submit" }, "Витрина отправлена на проверку.")} className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[var(--ux-accent)] px-4 text-sm font-semibold text-white hover:brightness-110 disabled:opacity-50">
              <Send className="size-4" aria-hidden /> Отправить на проверку
            </button>
          ) : null}
          {draft ? (
            <Link href="/dashboard/partner/showcase/preview" target="_blank" rel="noopener" className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-xl bg-white/[0.07] px-4 text-sm font-semibold text-white hover:bg-white/[0.12]">
              <Eye className="size-4" aria-hidden /> Предпросмотр
            </Link>
          ) : null}
        </div>

        {publicUrl ? (
          <div className="mt-4 border-t border-white/[0.07] pt-4">
            <p className="text-xs font-medium uppercase tracking-wide text-white/40">Адрес витрины</p>
            <a href={publicUrl} target="_blank" rel="noopener" className="mt-1.5 block break-all text-sm font-semibold text-white hover:text-[#d6cbff]">
              {publicUrl.replace(/^https?:\/\//u, "").replace(/\/$/u, "")}
            </a>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <a href={publicUrl} target="_blank" rel="noopener" className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-xl bg-white/[0.07] text-xs font-semibold text-white hover:bg-white/[0.12]">
                <ExternalLink className="size-3.5" aria-hidden /> Открыть
              </a>
              <PartnerCopyButton value={publicUrl} label="Скопировать ссылку" className="w-full justify-center" />
            </div>
            <button
              type="button"
              disabled={pending}
              onClick={() => {
                if (window.confirm("Снять витрину с публикации? Посетители потеряют доступ к странице и услугам.")) {
                  void mutate({ action: "unpublish" }, "Витрина снята с публикации.");
                }
              }}
              className="mt-3 text-xs text-white/45 hover:text-rose-200"
            >
              Снять с публикации
            </button>
          </div>
        ) : null}
      </div>
    </section>
  );
}
