"use client";

import { ArrowLeft, Calendar, Check, ChevronLeft, ChevronRight, Copy, Flag, Inbox, Loader2, Mail, MessagesSquare, Wallet, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { Textarea } from "@/components/ui/textarea";
import {
  REQUEST_STATUS_LABELS,
  REQUEST_TRANSITIONS,
  type PartnerRequestMutation,
  type RequestGroup,
  type RequestStatus
} from "@/lib/partner-request-schema";
import { cn } from "@/lib/utils";

type RequestRow = {
  id: string;
  contactId?: string;
  beatSale?: BeatSale | null;
  name: string;
  email: string;
  description: string;
  details: string;
  budget: string;
  desiredDate: string | null;
  serviceTitle: string | null;
  status: RequestStatus;
  note: string;
  spamReported: boolean;
  createdAt: string;
  history: { status: RequestStatus; createdAt: string }[];
};
type BeatSale = {
  beatTitle: string; license: string; amount: number; exclusive: boolean;
  status: "pending" | "delivered"; deliveredAt: string | null; expiresAt: string | null; complaint: boolean;
};
type Counts = Record<"all" | RequestGroup, number>;
type InboxPage = { rows: RequestRow[]; nextCursor: string | null; counts: Counts };
type Tab = "all" | RequestGroup;

const endpoint = "/api/partner/requests";
const TABS: { id: Tab; label: string }[] = [
  { id: "all", label: "Все" },
  { id: "new", label: "Новые" },
  { id: "open", label: "В работе" },
  { id: "closed", label: "Закрытые" }
];
const STATUS_TONE: Record<RequestStatus, string> = {
  new: "bg-[color-mix(in_srgb,var(--ux-accent)_28%,transparent)] text-white",
  reviewing: "bg-sky-400/15 text-sky-200",
  needs_details: "bg-amber-400/15 text-amber-200",
  negotiating: "bg-amber-400/15 text-amber-200",
  accepted: "bg-emerald-400/15 text-emerald-200",
  project: "bg-emerald-400/15 text-emerald-200",
  completed: "bg-white/[0.08] text-white/70",
  rejected: "bg-white/[0.06] text-white/50",
  cancelled: "bg-white/[0.06] text-white/50"
};
/** What each status change is called on its button. */
const ACTION_LABEL: Partial<Record<RequestStatus, string>> = {
  accepted: "Принять",
  reviewing: "Рассматриваю",
  needs_details: "Нужны детали",
  negotiating: "Обсуждаем условия",
  completed: "Завершить",
  rejected: "Отклонить",
  cancelled: "Отменить"
};
/** Shorter names for the status pills, so a long status does not crowd out the client. */
const PILL_LABEL: Partial<Record<RequestStatus, string>> = {
  project: "В проекте",
  needs_details: "Уточнение",
  negotiating: "Условия",
  reviewing: "Рассматриваю"
};
const NEGATIVE = new Set<RequestStatus>(["rejected", "cancelled"]);

const shortTime = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const longDate = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", timeZone: "UTC" });

async function readJson<T>(response: Response): Promise<T> {
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) throw new Error(result?.error ?? "Заявки временно недоступны.");
  return result;
}

function initials(name: string) {
  return name.split(/\s+/u).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("") || "?";
}

function StatusPill({ status }: { status: RequestStatus }) {
  return (
    <span className={cn("inline-flex shrink-0 items-center rounded-full px-2.5 py-1 text-[11px] font-medium", STATUS_TONE[status])}>
      {PILL_LABEL[status] ?? REQUEST_STATUS_LABELS[status]}
    </span>
  );
}

/** A beat order: after the money arrives the partner gives the files, and can send a fresh link later. */
function BeatSalePanel({ requestId, sale }: { requestId: string; sale: BeatSale }) {
  const [state, setState] = useState(sale);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  useEffect(() => { setState(sale); setMessage(""); setError(""); }, [requestId, sale]);
  const delivered = state.status === "delivered";
  const price = new Intl.NumberFormat("ru-RU").format(state.amount);

  async function deliver() {
    const confirmText = delivered
      ? "Отправить покупателю новую ссылку? Она будет действовать ещё 7 дней, счётчик скачиваний обнулится."
      : `Подтверждаете, что получили оплату ${price} ₽? Покупатель сразу получит файлы и PDF-лицензию.${state.exclusive ? " Бит снимется с продажи." : ""}`;
    if (!window.confirm(confirmText)) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/partner/beats/sales", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ requestId, action: "deliver" })
      });
      const result = await response.json().catch(() => null) as { error?: string; notified?: string } | null;
      if (!response.ok || !result) throw new Error(result?.error || "Не удалось выдать файлы.");
      const now = new Date();
      setState((current) => ({
        ...current, status: "delivered", complaint: false,
        deliveredAt: current.deliveredAt ?? now.toISOString(),
        expiresAt: new Date(now.getTime() + 7 * 24 * 60 * 60_000).toISOString()
      }));
      setMessage(result.notified === "chat" ? "Ссылка отправлена покупателю в мессенджер."
        : result.notified === "email" ? "Ссылка отправлена покупателю на почту."
          : "Файлы выданы, но отправить ссылку не удалось: напишите покупателю сами.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Не удалось выдать файлы.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={cn("rounded-2xl border p-4", state.complaint ? "border-amber-300/40 bg-amber-300/[0.06]" : "border-white/10 bg-white/[0.035]")}>
      <p className="text-[15px] font-semibold text-white">Бит «{state.beatTitle}» · {state.license} · {price} ₽</p>
      <p className="mt-1 text-sm leading-relaxed text-white/65">
        {delivered
          ? `Файлы выданы ${shortTime.format(new Date(state.deliveredAt ?? Date.now()))}. Ссылка действует до ${shortTime.format(new Date(state.expiresAt ?? Date.now()))}.`
          : "Оплата идёт вам напрямую. Когда деньги придут, выдайте файлы: покупатель получит личную ссылку и PDF-лицензию."}
      </p>
      {state.complaint ? (
        <p className="mt-2 text-sm leading-relaxed text-amber-100">
          Покупатель сообщил, что оплатил и ждёт файлы. Если не ответить в течение 3 дней, ICECREAMMUSIC выдаст их сам.
        </p>
      ) : null}
      <button type="button" disabled={busy} onClick={() => void deliver()}
        className={cn("mt-3 inline-flex min-h-10 items-center gap-2 rounded-xl px-4 text-sm font-semibold disabled:opacity-60",
          delivered ? "border border-white/15 text-white hover:bg-white/[0.06]" : "bg-[var(--ux-accent)] text-white hover:brightness-110")}>
        {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Check className="size-4" aria-hidden />}
        {delivered ? "Отправить ссылку заново" : "Оплачено — выдать файлы"}
      </button>
      {message ? <p role="status" className="mt-2 text-sm text-emerald-300">{message}</p> : null}
      {error ? <p role="alert" className="mt-2 text-sm text-red-300">{error}</p> : null}
    </div>
  );
}

function RequestDetails({ request, saving, mutate, workspaceEnabled, onClose }: {
  request: RequestRow;
  saving: boolean;
  mutate: (input: PartnerRequestMutation, success: string) => Promise<void>;
  workspaceEnabled: boolean;
  onClose: () => void;
}) {
  const [note, setNote] = useState(request.note);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    setNote(request.note);
  }, [request.id, request.note]);
  const transitions = (REQUEST_TRANSITIONS[request.status] ?? []).filter((status) => ACTION_LABEL[status]);
  const positive = transitions.filter((status) => !NEGATIVE.has(status));
  const negative = transitions.filter((status) => NEGATIVE.has(status));
  const noteChanged = note.trim() !== request.note;
  const setStatus = (status: RequestStatus) =>
    mutate({ id: request.id, action: "update", status, note: note.trim() }, `Статус: ${REQUEST_STATUS_LABELS[status].toLowerCase()}.`);

  return (
    <article className="flex h-full flex-col">
      <header className="flex items-start gap-3 border-b border-white/[0.07] p-5">
        <button type="button" onClick={onClose} className="-ml-1 mt-0.5 grid size-8 shrink-0 place-items-center rounded-full text-white/60 hover:bg-white/[0.08] hover:text-white lg:hidden" aria-label="Закрыть заявку">
          <ArrowLeft className="size-4" aria-hidden />
        </button>
        <div className="grid size-11 shrink-0 place-items-center rounded-full bg-white/[0.08] text-sm font-semibold text-white">{initials(request.name)}</div>
        <div className="min-w-0 flex-1">
          <h2 className="break-words text-lg font-semibold leading-tight text-white">{request.name}</h2>
          <p className="mt-1 break-words text-sm text-white/60">{request.serviceTitle || "Общая заявка"} · {shortTime.format(new Date(request.createdAt))}</p>
        </div>
        <StatusPill status={request.status} />
      </header>

      <div className="flex-1 space-y-5 p-5">
        <div className="flex flex-wrap gap-2">
          {/* Sent from the showcase with Telegram or VK: no email, the conversation is in the chats. */}
          {request.email ? (<>
          <a
            href={`mailto:${request.email}?subject=${encodeURIComponent(`Ваша заявка${request.serviceTitle ? `: ${request.serviceTitle}` : ""}`)}`}
            className="inline-flex min-h-9 max-w-full items-center gap-2 rounded-full bg-white px-3.5 text-sm font-semibold text-[#12131b] hover:bg-white/90"
          >
            <Mail className="size-4 shrink-0" aria-hidden /> <span className="truncate">{request.email}</span>
          </a>
          <button
            type="button"
            onClick={() => {
              void navigator.clipboard?.writeText(request.email).then(() => {
                setCopied(true);
                window.setTimeout(() => setCopied(false), 1500);
              });
            }}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-white/15 px-3 text-sm text-white/80 hover:bg-white/[0.06]"
          >
            {copied ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />} {copied ? "Скопировано" : "Копировать"}
          </button>
                  </>) : (
            <a href="/dashboard/partner/connect" className="inline-flex min-h-9 items-center gap-2 rounded-full bg-white px-3.5 text-sm font-semibold text-[#12131b] hover:bg-white/90">
              <MessagesSquare className="size-4 shrink-0" aria-hidden /> Клиент пишет в мессенджере · открыть чат
            </a>
          )}
        </div>

        {request.desiredDate || request.budget ? (
          <div className="flex flex-wrap gap-2 text-sm">
            {request.desiredDate ? (
              <span className="inline-flex items-center gap-1.5 rounded-lg bg-white/[0.05] px-2.5 py-1.5 text-white/80">
                <Calendar className="size-3.5 text-white/50" aria-hidden /> к {longDate.format(new Date(request.desiredDate))}
              </span>
            ) : null}
            {request.budget ? (
              <span className="inline-flex items-center gap-1.5 rounded-lg bg-white/[0.05] px-2.5 py-1.5 text-white/80">
                <Wallet className="size-3.5 text-white/50" aria-hidden /> {request.budget}
              </span>
            ) : null}
          </div>
        ) : null}

        {request.beatSale ? <BeatSalePanel requestId={request.id} sale={request.beatSale} /> : null}

        <div className="rounded-2xl bg-white/[0.035] p-4">
          <p className="whitespace-pre-wrap break-words text-[15px] leading-relaxed text-white/90">{request.description}</p>
          {request.details ? <p className="mt-3 whitespace-pre-wrap break-words border-t border-white/[0.07] pt-3 text-sm leading-relaxed text-white/65">{request.details}</p> : null}
        </div>

        {request.contactId ? (
          <Link
            href={`/dashboard/partner/connect?contactId=${encodeURIComponent(request.contactId)}`}
            className="inline-flex min-h-10 items-center rounded-xl bg-[var(--ux-accent)] px-4 text-sm font-semibold text-white hover:brightness-110"
          >
            Открыть диалог и заказ
          </Link>
        ) : positive.length || negative.length || (workspaceEnabled && (request.status === "accepted" || request.status === "project")) ? (
          <div className="space-y-2">
            <p className="text-xs font-medium uppercase tracking-wide text-white/45">Что дальше</p>
            <div className="flex flex-wrap gap-2">
              {workspaceEnabled && request.status === "accepted" ? (
                <Link href={`/dashboard/projects?requestId=${encodeURIComponent(request.id)}`} className="inline-flex min-h-10 items-center rounded-xl bg-[var(--ux-accent)] px-4 text-sm font-semibold text-white hover:brightness-110">
                  Создать проект
                </Link>
              ) : null}
              {workspaceEnabled && request.status === "project" ? (
                <Link href="/dashboard/projects" className="inline-flex min-h-10 items-center rounded-xl bg-white/[0.08] px-4 text-sm font-semibold text-white hover:bg-white/[0.12]">
                  Открыть проекты
                </Link>
              ) : null}
              {positive.map((status) => (
                <button
                  key={status}
                  type="button"
                  disabled={saving}
                  onClick={() => void setStatus(status)}
                  className={cn(
                    "inline-flex min-h-10 items-center gap-1.5 rounded-xl px-4 text-sm font-semibold transition disabled:opacity-50",
                    status === "accepted" ? "bg-[var(--ux-accent)] text-white hover:brightness-110" : "bg-white/[0.07] text-white hover:bg-white/[0.12]"
                  )}
                >
                  {status === "accepted" ? <Check className="size-4" aria-hidden /> : null}
                  {ACTION_LABEL[status]}
                </button>
              ))}
              {negative.map((status) => (
                <button
                  key={status}
                  type="button"
                  disabled={saving}
                  onClick={() => {
                    if (window.confirm(`${ACTION_LABEL[status]} заявку от ${request.name}?`)) void setStatus(status);
                  }}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-xl px-3 text-sm font-medium text-white/60 transition hover:bg-rose-400/10 hover:text-rose-200 disabled:opacity-50"
                >
                  <X className="size-4" aria-hidden /> {ACTION_LABEL[status]}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        <div className="space-y-2">
          <label htmlFor={`note-${request.id}`} className="text-xs font-medium uppercase tracking-wide text-white/45">Заметка для себя</label>
          <Textarea
            id={`note-${request.id}`}
            value={note}
            onChange={(event) => setNote(event.target.value)}
            maxLength={2000}
            rows={3}
            placeholder="Клиент её не увидит"
            className="ux-control min-h-[84px] font-normal"
          />
          {noteChanged ? (
            <button
              type="button"
              disabled={saving}
              onClick={() => void mutate({ id: request.id, action: "update", status: request.status, note: note.trim() }, "Заметка сохранена.")}
              className="inline-flex min-h-9 items-center rounded-lg bg-white/[0.08] px-3 text-sm font-semibold text-white hover:bg-white/[0.12] disabled:opacity-50"
            >
              Сохранить заметку
            </button>
          ) : null}
        </div>

        {request.history.length > 1 ? (
          <details className="group">
            <summary className="cursor-pointer list-none text-xs font-medium uppercase tracking-wide text-white/45 hover:text-white/70">
              История · {request.history.length}
            </summary>
            <ol className="mt-3 space-y-2 border-l border-white/10 pl-4 text-sm">
              {request.history.map((entry, index) => (
                <li key={`${entry.createdAt}-${index}`} className="flex flex-wrap gap-x-2 text-white/75">
                  <span>{REQUEST_STATUS_LABELS[entry.status]}</span>
                  <time dateTime={entry.createdAt} className="text-white/40">{shortTime.format(new Date(entry.createdAt))}</time>
                </li>
              ))}
            </ol>
          </details>
        ) : null}
      </div>

      <footer className="border-t border-white/[0.07] px-5 py-3">
        {request.spamReported ? (
          <p className="text-xs text-white/45">Жалоба на спам отправлена модераторам.</p>
        ) : (
          <button
            type="button"
            disabled={saving}
            onClick={() => {
              if (window.confirm("Сообщить модераторам, что эта заявка похожа на спам?")) {
                void mutate({ id: request.id, action: "report_spam" }, "Жалоба отправлена модераторам.");
              }
            }}
            className="inline-flex items-center gap-1.5 text-xs text-white/45 hover:text-rose-200"
          >
            <Flag className="size-3.5" aria-hidden /> Это спам
          </button>
        )}
      </footer>
    </article>
  );
}

export function PartnerRequestsInbox({ workspaceEnabled = false }: { workspaceEnabled?: boolean }) {
  const [tab, setTab] = useState<Tab>("all");
  const [cursors, setCursors] = useState<string[]>([]);
  const [page, setPage] = useState<InboxPage | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const requestInFlight = useRef(false);
  const cursor = cursors[cursors.length - 1];

  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams();
    if (tab !== "all") query.set("group", tab);
    if (cursor) query.set("cursor", cursor);
    setLoading(true);
    setError(null);
    void fetch(`${endpoint}?${query}`, { signal: controller.signal, cache: "no-store" })
      .then((response) => readJson<InboxPage>(response))
      .then(
        (result) => {
          if (controller.signal.aborted) return;
          setPage(result);
          setLoading(false);
        },
        (failure: unknown) => {
          if (controller.signal.aborted) return;
          setPage(null);
          setError(failure instanceof Error ? failure.message : "Не удалось загрузить заявки.");
          setLoading(false);
        }
      );
    return () => controller.abort();
  }, [tab, cursor, reload]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 2500);
    return () => window.clearTimeout(timer);
  }, [notice]);

  async function mutate(input: PartnerRequestMutation, message: string) {
    if (requestInFlight.current) return;
    requestInFlight.current = true;
    setSaving(true);
    setError(null);
    try {
      await readJson(await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) }));
      setNotice(message);
      setReload((count) => count + 1);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Не удалось обновить заявку.");
    } finally {
      requestInFlight.current = false;
      setSaving(false);
    }
  }

  const rows = page?.rows ?? [];
  const firstId = page?.rows[0]?.id ?? null;
  // On a wide screen the reading pane is always filled: open the first request.
  useEffect(() => {
    if (selected || !firstId || !window.matchMedia("(min-width: 1024px)").matches) return;
    setSelected(firstId);
  }, [firstId, selected]);
  const current = rows.find((row) => row.id === selected) ?? null;

  return (
    <div className="space-y-4">
      <div role="tablist" aria-label="Заявки" className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1">
        {TABS.map(({ id, label }) => {
          const count = page?.counts?.[id];
          const active = tab === id;
          return (
            <button
              key={id}
              role="tab"
              type="button"
              aria-selected={active}
              onClick={() => {
                setTab(id);
                setCursors([]);
                setSelected(null);
              }}
              className={cn(
                "inline-flex min-h-10 shrink-0 items-center gap-2 rounded-full px-4 text-sm font-medium transition",
                active ? "bg-white text-[#12131b]" : "bg-white/[0.05] text-white/75 hover:bg-white/[0.09] hover:text-white"
              )}
            >
              {label}
              {count ? (
                <span className={cn(
                  "min-w-5 rounded-full px-1.5 text-center text-[11px] font-semibold tabular-nums leading-5",
                  active ? "bg-[#12131b]/10" : id === "new" ? "bg-[var(--ux-accent)] text-white" : "bg-white/10"
                )}>{count}</span>
              ) : null}
            </button>
          );
        })}
      </div>

      {error ? <p role="alert" className="rounded-xl bg-rose-500/10 px-4 py-3 text-sm text-rose-200">{error}</p> : null}
      <p role="status" aria-live="polite" className={cn(
        "fixed bottom-24 left-1/2 z-50 -translate-x-1/2 rounded-full bg-white px-4 py-2 text-sm font-medium text-[#12131b] shadow-xl transition lg:bottom-8",
        notice ? "opacity-100" : "pointer-events-none opacity-0"
      )}>{notice}</p>

      {loading && !page ? (
        <div className="space-y-2" aria-busy="true">
          <p className="sr-only" role="status">Загружаем заявки</p>
          {[0, 1, 2].map((index) => <div key={index} aria-hidden className="h-[76px] animate-pulse rounded-2xl bg-white/[0.04] motion-reduce:animate-none" />)}
        </div>
      ) : rows.length ? (
        <div className="grid gap-4 lg:grid-cols-[minmax(280px,380px)_minmax(0,1fr)]">
          <ul aria-label="Заявки" className={cn("space-y-1.5", current && "hidden lg:block")}>
            {rows.map((request) => (
              <li key={request.id}>
                <button
                  type="button"
                  aria-current={request.id === selected}
                  onClick={() => setSelected(request.id)}
                  className={cn(
                    "flex w-full items-center gap-3 rounded-2xl border p-3.5 text-left transition",
                    request.id === selected
                      ? "border-[color-mix(in_srgb,var(--ux-accent)_55%,transparent)] bg-[color-mix(in_srgb,var(--ux-accent)_10%,transparent)]"
                      : "border-white/[0.06] bg-white/[0.025] hover:border-white/15 hover:bg-white/[0.05]"
                  )}
                >
                  <span className="relative grid size-10 shrink-0 place-items-center rounded-full bg-white/[0.08] text-[13px] font-semibold text-white">
                    {initials(request.name)}
                    {request.status === "new" ? <span className="absolute -right-0.5 -top-0.5 size-2.5 rounded-full bg-[var(--ux-accent)] ring-2 ring-[#12131b]" aria-label="Новая" /> : null}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className={cn("truncate text-[15px] text-white", request.status === "new" ? "font-semibold" : "font-medium")}>{request.name}</span>
                      <time dateTime={request.createdAt} className="shrink-0 text-[11px] text-white/45">{shortTime.format(new Date(request.createdAt))}</time>
                    </span>
                    <span className="mt-0.5 flex items-center justify-between gap-2">
                      <span className="truncate text-[13px] text-white/55">{request.serviceTitle || request.description}</span>
                      {request.status !== "new" ? <StatusPill status={request.status} /> : null}
                    </span>
                  </span>
                </button>
              </li>
            ))}
            {loading ? <li className="flex justify-center py-2"><Loader2 className="size-4 animate-spin text-white/50" aria-label="Обновляем" /></li> : null}
          </ul>

          <div className={cn(
            "min-w-0 overflow-hidden rounded-[24px] border border-white/[0.07] bg-white/[0.03] lg:sticky lg:top-24 lg:self-start",
            !current && "hidden lg:grid lg:min-h-[320px] lg:place-items-center"
          )}>
            {current ? (
              <RequestDetails
                key={current.id}
                request={current}
                saving={saving}
                mutate={mutate}
                workspaceEnabled={workspaceEnabled}
                onClose={() => setSelected(null)}
              />
            ) : (
              <p className="px-6 text-center text-sm text-white/45">Выберите заявку слева</p>
            )}
          </div>
        </div>
      ) : !error ? (
        <div className="grid place-items-center rounded-[24px] border border-dashed border-white/10 px-6 py-16 text-center">
          <span className="grid size-12 place-items-center rounded-full bg-white/[0.05] text-white/50"><Inbox className="size-5" aria-hidden /></span>
          <p className="mt-4 text-base font-semibold text-white">{tab === "all" ? "Заявок пока нет" : "Здесь пусто"}</p>
          <p className="mt-1 max-w-sm text-sm text-white/55">
            {tab === "all"
              ? "Когда клиент оставит заявку на витрине и подтвердит почту, она появится здесь."
              : "В этой вкладке заявок нет. Загляните в «Все»."}
          </p>
        </div>
      ) : null}

      {!loading && (cursor || page?.nextCursor) ? (
        <nav className="flex items-center justify-between gap-3" aria-label="Страницы заявок">
          <button type="button" disabled={!cursor || saving} onClick={() => setCursors(cursors.slice(0, -1))} className="inline-flex min-h-9 items-center gap-1 rounded-lg px-3 text-sm text-white/70 hover:bg-white/[0.06] disabled:opacity-40">
            <ChevronLeft className="size-4" aria-hidden /> Назад
          </button>
          <button type="button" disabled={!page?.nextCursor || saving} onClick={() => page?.nextCursor && setCursors([...cursors, page.nextCursor])} className="inline-flex min-h-9 items-center gap-1 rounded-lg px-3 text-sm text-white/70 hover:bg-white/[0.06] disabled:opacity-40">
            Дальше <ChevronRight className="size-4" aria-hidden />
          </button>
        </nav>
      ) : null}
    </div>
  );
}
