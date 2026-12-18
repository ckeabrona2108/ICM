"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { parseShowcasePhotoPath } from "@/lib/partner-showcase-photo";
import { weekdays } from "@/lib/partner-week";
import type { AdminShowcaseRow } from "@/lib/partner-showcase";

const endpoint = "/api/admin/partner-showcases";

const statusNames: Record<string, string> = {
  empty: "Не заполнено",
  pending: "На проверке",
  changes_requested: "Требуются изменения",
  approved: "Подтверждена",
  rejected: "Отклонена",
  suspended: "Приостановлена"
};

const decisions = {
  approve: { name: "Подтвердить витрину", completed: "Витрина подтверждена." },
  request_changes: { name: "Запросить изменения", completed: "Партнёр получит запрос на изменения." },
  reject: { name: "Отклонить витрину", completed: "Витрина отклонена." },
  suspend: { name: "Приостановить витрину", completed: "Витрина приостановлена." },
  hide_service: { name: "Скрыть услугу", completed: "Услуга скрыта." },
  restore_service: { name: "Восстановить видимость услуги", completed: "Ограничение видимости услуги снято." }
};

const historyNames: Record<string, string> = {
  submit: "Отправлена на проверку",
  submitted: "Отправлена на проверку",
  approve: "Подтверждена",
  request_changes: "Запрошены изменения",
  reject: "Отклонена",
  suspend: "Приостановлена",
  hide_service: "Услуга скрыта",
  restore_service: "Ограничение видимости услуги снято",
  publish: "Опубликована",
  unpublish: "Снята с публикации"
};

const priceNames: Record<string, string> = {
  fixed: "Фиксированная цена",
  from: "От",
  hourly: "За час",
  quote: "По договорённости",
  free: "Бесплатно"
};

const modeNames: Record<string, string> = {
  online: "Онлайн",
  offline: "Офлайн",
  hybrid: "Онлайн и офлайн"
};

const portfolioKinds: Record<string, string> = {
  audio: "Аудиозапись",
  release: "Релиз",
  image: "Изображение",
  video: "Видео",
  platform: "Музыкальная площадка",
  icm: "Релиз ICECREAMMUSIC"
};

type Decision = keyof typeof decisions;
type Selection = { action: Decision; service?: { id: string; title: string } };
type ReviewPage = { rows: AdminShowcaseRow[]; nextCursor: string | null };

async function fetchShowcaseData<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, { ...init, cache: "no-store" });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(typeof body?.error === "string" ? body.error : "Не удалось связаться с сервером.");
  }
  return response.json();
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Не удалось связаться с сервером.";
}

function ReviewLink({ url, label }: { url: string; label?: string }) {
  // Review material is opened on demand so the dashboard does not contact external servers.
  if (parseShowcasePhotoPath(url)) {
    return <a className="text-violet-300 underline underline-offset-2" href={url} target="_blank" rel="noopener noreferrer">{label || "Открыть фотографию"}</a>;
  }
  try {
    const parsed = new URL(url);
    if (parsed.protocol === "https:" && !parsed.username && !parsed.password) {
      return <a className="text-violet-300 underline underline-offset-2" href={parsed.href} target="_blank" rel="noopener noreferrer">{label || url}</a>;
    }
  } catch {
    // The value remains readable for a reviewer.
  }
  return <span>{url}</span>;
}

function ReviewLinks({ urls }: { urls: string[] }) {
  return (
    <ul className="space-y-1">
      {urls.map((url, index) => <li key={`${index}-${url}`}><ReviewLink url={url} /></li>)}
    </ul>
  );
}

function ReviewFields({ entries }: { entries: [string, ReactNode][] }) {
  const populated = entries.filter(([, value]) => value !== null && value !== undefined && value !== "");
  return (
    <dl className="grid gap-x-5 gap-y-3 sm:grid-cols-2">
      {populated.map(([label, value]) => (
        <div key={label} className="min-w-0">
          <dt className="text-xs font-medium text-white/55">{label}</dt>
          <dd className="mt-1 whitespace-pre-line text-sm text-white/90 [overflow-wrap:anywhere]">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function ReviewProfile({ profile }: { profile: AdminShowcaseRow["profile"] }) {
  const { studioDetails: studio, schedule } = profile;
  return (
    <ReviewFields entries={[
      ["Адрес черновика", `/partner/${profile.slug}`],
      ["Специализации", profile.specialties.join(", ")],
      ["Краткое описание", profile.summary],
      ["О партнёре", profile.bio],
      ["Жанры", profile.genres.join(", ")],
      ["Опыт", profile.experience],
      ["Местоположение", [profile.city, profile.country].filter(Boolean).join(", ")],
      ["Формат", modeNames[profile.workMode]],
      ["Языки", profile.languages.join(", ")],
      ["Социальные сети", profile.socialLinks.length > 0 ? <ReviewLinks urls={profile.socialLinks} /> : null],
      ["Публичные контакты", profile.contacts.join("\n")],
      ["Логотип", profile.logoUrl && <ReviewLink url={profile.logoUrl} />],
      ["Студия", studio && [studio.title, studio.country, studio.city, studio.address, studio.phone, studio.description,
        studio.format, studio.rooms && `Помещений: ${studio.rooms}`, studio.pricePerHour && `${studio.pricePerHour} ₽/час`,
        studio.equipment, studio.instruments, studio.features, studio.services].filter(Boolean).join("\n")],
      ["Фото студии", studio?.photos?.length ? <ReviewLinks urls={studio.photos} /> : null],
      ["График", schedule && [schedule.timezone,
        ...schedule.days.map((d, index) => weekdays[index] + " " + (d ? d.start + "–" + d.end : "выходной")),
        schedule.appointment && "По договорённости", schedule.urgent && "Срочные заказы", schedule.response, schedule.turnaround
      ].filter(Boolean).join("\n")],
      ["Обложка", profile.coverUrl && <ReviewLink url={profile.coverUrl} />],
      ["Фотографии", profile.photos.length > 0 ? <ReviewLinks urls={profile.photos} /> : null]
    ]} />
  );
}

function ReviewService({
  service,
  busy,
  onSelect
}: {
  service: AdminShowcaseRow["services"][number];
  busy: boolean;
  onSelect: (selection: Selection) => void;
}) {
  const visibility = service.archived ? "В архиве" : service.hidden ? "Скрыта модератором" : service.visible ? "Включена в витрину" : "Скрыта партнёром";
  const price = service.amount === null ? priceNames[service.priceType] : `${priceNames[service.priceType]} · ${service.amount} ${service.currency}`;

  return (
    <div className="space-y-3 rounded-xl border border-white/10 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-medium [overflow-wrap:anywhere]">{service.title}</h3>
          <p className="mt-1 text-xs text-white/60">{visibility}</p>
        </div>
        {!service.archived && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => onSelect({
              action: service.hidden ? "restore_service" : "hide_service",
              service: { id: service.id, title: service.title }
            })}
          >
            {service.hidden ? "Снять ограничение" : "Скрыть услугу"}
          </Button>
        )}
      </div>
      <ReviewFields entries={[
        ["Адрес услуги", service.slug],
        ["Категория", service.category],
        ["Краткое описание", service.summary],
        ["Описание", service.description],
        ["Стоимость", price],
        ["Срок", service.turnaround],
        ["Правки", service.revisions],
        ["Формат", modeNames[service.workMode]],
        ["Что входит", service.included],
        ["Что предоставить клиенту", service.requirements],
        ["Дополнительные опции", service.options],
        ["Студия", service.studio ? "Да" : "Нет"],
        ["Порядок", service.position],
        ["Изображение", service.imageUrl && <ReviewLink url={service.imageUrl} />]
      ]} />
    </div>
  );
}

function ReviewPortfolio({ item }: { item: AdminShowcaseRow["portfolio"][number] }) {
  return (
    <div className="space-y-3 rounded-xl border border-white/10 p-4">
      <h3 className="font-medium [overflow-wrap:anywhere]">{item.title}</h3>
      <ReviewFields entries={[
        ["Тип", portfolioKinds[item.kind]],
        ["Клиент или исполнитель", item.client],
        ["Описание", item.description],
        ["Роль партнёра", item.role],
        ["Жанр", item.genre],
        ["Год", item.year],
        ["BPM", item.bpm],
        ["Тональность", item.musicalKey],
        ["Связанная услуга", item.serviceSlug],
        ["Разрешение на публикацию", item.rightsConfirmed ? "Подтверждено партнёром" : "Не подтверждено"],
        ["Избранная работа", item.featured ? "Да" : "Нет"],
        ["Материал", <ReviewLink key="material" url={item.url} />],
        ["Обложка", item.coverUrl && <ReviewLink url={item.coverUrl} />]
      ]} />
    </div>
  );
}

function ReviewCard({
  row,
  busy,
  onDecision
}: {
  row: AdminShowcaseRow;
  busy: boolean;
  onDecision: (row: AdminShowcaseRow, selection: Selection, reason: string) => Promise<void>;
}) {
  const [selection, setSelection] = useState<Selection | null>(null);
  const [reason, setReason] = useState("");
  const [decisionError, setDecisionError] = useState("");
  const inputRef = useRef<HTMLTextAreaElement>(null);

  function choose(selected: Selection) {
    setReason("");
    setDecisionError("");
    setSelection(selected);
  }

  useEffect(() => {
    if (selection) inputRef.current?.focus();
  }, [selection]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selection || busy) return;
    if (selection.action !== "approve" && !reason.trim()) return;
    setDecisionError("");
    try {
      await onDecision(row, selection, reason);
      setSelection(null);
    } catch (error) {
      setDecisionError(errorMessage(error));
    }
  }

  return (
    <article className="space-y-4 rounded-2xl border border-white/10 bg-white/[0.03] p-4 sm:p-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h2 className="text-lg font-semibold [overflow-wrap:anywhere]">{row.profile.brandName}</h2>
          <p className="text-sm text-white/60 [overflow-wrap:anywhere]">{row.accountSlug ? row.accountSlug + ".icecreammusic.net" : row.profile.slug} · Редакция {row.revision}</p>
          {row.publishedSlug && row.reviewStatus !== "suspended" && (
            <Link
              href={`/partner/${encodeURIComponent(row.publishedSlug)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-block text-sm text-violet-300 underline underline-offset-2"
            >
              Открыть опубликованную витрину
            </Link>
          )}
        </div>
        <span className="rounded-full bg-white/10 px-3 py-1 text-xs font-medium text-white">
          {statusNames[row.reviewStatus] ?? row.reviewStatus}
        </span>
      </header>

      {row.profile.requestedAddress && row.profile.requestedAddress !== row.accountSlug && (
        <div className="rounded-xl border border-amber-300/30 bg-amber-300/10 px-3 py-2.5 text-sm text-amber-50">
          <p className="font-semibold">Партнёр просит новый адрес</p>
          <p className="mt-1 [overflow-wrap:anywhere]">
            <b>{row.profile.requestedAddress}.icecreammusic.net</b>
            <span className="text-amber-100/75"> · сейчас {row.accountSlug}.icecreammusic.net</span>
          </p>
          <p className="mt-1 text-amber-100/75">
            «Подтвердить» сразу сменит адрес. Старые ссылки и вход по старому адресу перестанут работать, код лейбла у релизов останется прежним.
            Если адрес не подходит, нажмите «Запросить изменения» и напишите, какой выбрать.
          </p>
        </div>
      )}

      {row.reason && (
        <p className="whitespace-pre-line rounded-lg bg-white/5 px-3 py-2 text-sm text-white/75 [overflow-wrap:anywhere]">{row.reason}</p>
      )}

      <details className="rounded-xl border border-white/10 p-3 sm:p-4">
        <summary className="cursor-pointer font-medium">Данные витрины</summary>
        <div className="mt-4"><ReviewProfile profile={row.profile} /></div>
      </details>

      <details className="rounded-xl border border-white/10 p-3 sm:p-4">
        <summary className="cursor-pointer font-medium">Услуги ({row.services.length})</summary>
        <div className="mt-4 grid gap-3">
          {row.services.length === 0 && <p className="text-sm text-white/65">Услуг пока нет.</p>}
          {row.services.map((service) => <ReviewService key={service.id} service={service} busy={busy} onSelect={choose} />)}
        </div>
      </details>

      <details className="rounded-xl border border-white/10 p-3 sm:p-4">
        <summary className="cursor-pointer font-medium">Портфолио ({row.portfolio.length})</summary>
        <div className="mt-4 grid gap-3">
          {row.portfolio.length === 0 && <p className="text-sm text-white/65">Работ пока нет.</p>}
          {row.portfolio.map((item) => <ReviewPortfolio key={item.id} item={item} />)}
        </div>
      </details>

      <details className="rounded-xl border border-white/10 p-3 sm:p-4">
        <summary className="cursor-pointer font-medium">История модерации</summary>
        {row.history.length === 0 ? <p className="mt-3 text-sm text-white/65">Решений пока нет.</p> : (
          <ol className="mt-3 space-y-3">
            {row.history.map((entry, index) => {
              const service = entry.serviceId && row.services.find((item) => item.id === entry.serviceId);
              return (
                <li key={`${entry.createdAt}-${index}`} className="text-sm text-white/75">
                  <div className="flex flex-wrap gap-x-2 text-xs text-white/55">
                    <time dateTime={entry.createdAt}>{new Date(entry.createdAt).toLocaleString("ru-RU")}</time>
                    <span>Редакция {entry.revision}</span>
                  </div>
                  <span>{historyNames[entry.action] ?? entry.action}</span>
                  {entry.serviceId && <span className="ml-1 [overflow-wrap:anywhere]">· {service ? service.title : entry.serviceId}</span>}
                  {entry.reason && <p className="whitespace-pre-line [overflow-wrap:anywhere]">{entry.reason}</p>}
                  <p className="mt-1 text-xs text-white/55 [overflow-wrap:anywhere]">Автор решения {entry.actorId}</p>
                </li>
              );
            })}
          </ol>
        )}
      </details>

      <div className="flex flex-wrap gap-2">
        {row.reviewStatus === "pending" && (
          <>
            <Button type="button" disabled={busy} onClick={() => choose({ action: "approve" })}>Подтвердить</Button>
            <Button type="button" variant="outline" disabled={busy} onClick={() => choose({ action: "request_changes" })}>Запросить изменения</Button>
            <Button type="button" variant="outline" disabled={busy} onClick={() => choose({ action: "reject" })}>Отклонить</Button>
          </>
        )}
        {row.reviewStatus !== "suspended" && (
          <Button type="button" variant="outline" disabled={busy} onClick={() => choose({ action: "suspend" })}>Приостановить</Button>
        )}
      </div>

      {selection && (
        <form onSubmit={submit} className="space-y-3 rounded-xl border border-white/15 p-3 sm:p-4">
          <h3 className="font-medium [overflow-wrap:anywhere]">
            {decisions[selection.action].name}{selection.service && ` «${selection.service.title}»`}
          </h3>
          <label className="block space-y-1">
            <span className="text-sm text-white/75">{selection.action === "approve" ? "Комментарий (необязательно)" : "Причина решения"}</span>
            <Textarea
              ref={inputRef}
              value={reason}
              maxLength={1000}
              required={selection.action !== "approve"}
              disabled={busy}
              onChange={(event) => setReason(event.target.value)}
            />
          </label>
          {decisionError && <p role="alert" className="text-sm text-red-200">{decisionError}</p>}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={busy || (selection.action !== "approve" && !reason.trim())}>
              {busy ? "Сохраняем…" : "Сохранить решение"}
            </Button>
            <Button type="button" variant="ghost" disabled={busy} onClick={() => setSelection(null)}>Отмена</Button>
          </div>
        </form>
      )}
    </article>
  );
}

export function AdminPartnerShowcases() {
  const [page, setPage] = useState<ReviewPage | null>(null);
  const [pending, setPending] = useState<"page" | "decision" | null>("page");
  const [refresh, setRefresh] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    fetchShowcaseData<ReviewPage>(endpoint, { signal: controller.signal })
      .then((result) => {
        if (!controller.signal.aborted) setPage(result);
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setError(errorMessage(error));
      })
      .finally(() => {
        if (!controller.signal.aborted) setPending(null);
      });
    return () => controller.abort();
  }, [refresh]);

  function reload() {
    setError("");
    setPending("page");
    setRefresh((round) => round + 1);
  }

  async function loadMore() {
    if (!page?.nextCursor || pending) return;
    setError("");
    setPending("page");
    try {
      const result = await fetchShowcaseData<ReviewPage>(`${endpoint}?cursor=${encodeURIComponent(page.nextCursor)}`);
      setPage({ rows: [...page.rows, ...result.rows], nextCursor: result.nextCursor });
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setPending(null);
    }
  }

  async function decide(row: AdminShowcaseRow, selection: Selection, reason: string) {
    if (pending) return;
    setError("");
    setNotice("");
    setPending("decision");
    try {
      await fetchShowcaseData<{ ok: boolean }>(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          partnerId: row.partnerId,
          revision: row.revision,
          action: selection.action,
          reason,
          serviceId: selection.service?.id
        })
      });
      setNotice(decisions[selection.action].completed);
      reload();
    } catch (error) {
      setPending(null);
      throw error;
    }
  }

  return (
    <section className="space-y-4" aria-label="Очередь проверки витрин" aria-busy={pending !== null}>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-base font-semibold">Витрины партнёров</h2>
        <Button type="button" variant="outline" size="sm" onClick={reload} disabled={pending !== null}>Обновить</Button>
      </div>

      {notice && <p role="status" className="rounded-lg bg-emerald-500/10 px-3 py-2 text-sm text-emerald-200">{notice}</p>}
      {error && <p role="alert" className="rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-200">{error}</p>}
      {!page && pending === "page" && (
        <>
          <p role="status" className="text-sm text-white/65">Загружаем витрины…</p>
          <div className="h-28 animate-pulse rounded-2xl bg-white/5 motion-reduce:animate-none" aria-hidden="true" />
        </>
      )}
      {page?.rows.length === 0 && <p className="rounded-xl border border-white/10 p-4 text-sm text-white/65">Витрин для проверки пока нет.</p>}
      {page?.rows.map((row) => (
        <ReviewCard key={`${row.partnerId}-${row.revision}`} row={row} busy={pending !== null} onDecision={decide} />
      ))}
      {page?.nextCursor && (
        <Button type="button" variant="outline" onClick={loadMore} disabled={pending !== null}>
          {pending === "page" ? "Загружаем…" : "Показать ещё"}
        </Button>
      )}
    </section>
  );
}
