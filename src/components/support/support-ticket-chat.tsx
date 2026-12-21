"use client";

import * as React from "react";
import Image from "next/image";
import {
  ChevronLeft,
  CircleDollarSign,
  Disc3,
  FileText,
  Loader2,
  MessageSquarePlus,
  MessagesSquare,
  RotateCw,
  Search,
  Send,
  Trash2,
  UserCog
} from "lucide-react";

import { DashboardEmptyState } from "@/components/layout/dashboard-shell";
import { PageHeader } from "@/components/layout/page-header";
import { cn } from "@/lib/utils";
import type {
  SupportReleaseOption,
  SupportReleaseOptionsResponse,
  SupportTicketResponse,
  SupportTicketListResponse,
  SupportTicketMutationResponse
} from "@/lib/api/contracts";
import { SUPPORT_STATUS_LABEL, formatSupportDate } from "@/lib/support-ui";
import { SUPPORT_RELEASE_TOPIC, type SupportReleaseRequestInput } from "@/lib/support-release-request";
import { SupportReleaseRequestForm } from "@/components/support/support-release-request-form";
import { SupportReleaseCard } from "@/components/support/support-release-card";
import {
  SupportImageButton,
  SupportImagePreviews,
  SupportMessageBody,
  useSupportImages
} from "@/components/support/support-attachments";
import { composeSupportBody } from "@/lib/support-attachments";

const SUPPORT_TOPICS = [
  { title: "Релиз и модерация", hint: "Статусы, правки, UPC", icon: Disc3, tone: "bg-white/[0.06] text-white/70" },
  { title: "Выплаты и отчёты", hint: "Начисления, вывод", icon: CircleDollarSign, tone: "bg-white/[0.06] text-white/70" },
  { title: "Договор и документы", hint: "Подписание, реквизиты", icon: FileText, tone: "bg-white/[0.06] text-white/70" },
  { title: "Аккаунт и доступ", hint: "Вход, профиль, тариф", icon: UserCog, tone: "bg-white/[0.06] text-white/70" }
] as const;

const TICKET_FILTERS = [
  { id: "all", label: "Все" },
  { id: "open", label: "Открытые" },
  { id: "closed", label: "Закрытые" }
] as const;
type TicketFilter = (typeof TICKET_FILTERS)[number]["id"];

function publishSupportUnreadCount(count: number) {
  window.dispatchEvent(
    new CustomEvent("dashboard:support-unread-count", {
      detail: { count: Math.max(0, Math.floor(count)) }
    })
  );
}

export function SupportTicketChat() {
  const [tickets, setTickets] = React.useState<SupportTicketResponse[]>([]);
  const [activeId, setActiveId] = React.useState<string | null>(null);
  const [composer, setComposer] = React.useState("");
  // Screenshots picked for the open chat and for a new ticket.
  const chatImages = useSupportImages();
  const newImages = useSupportImages();
  const [creating, setCreating] = React.useState(false);
  const submittingRef = React.useRef(false);
  const [confirmDeleteId, setConfirmDeleteId] = React.useState<string | null>(null);
  const [deletingId, setDeletingId] = React.useState<string | null>(null);
  const [createMode, setCreateMode] = React.useState<"plain" | "release">("plain");
  const [releaseFormKey, setReleaseFormKey] = React.useState(0);
  const lastReleaseRequest = React.useRef<SupportReleaseRequestInput | null>(null);
  const [releaseOptions, setReleaseOptions] = React.useState<SupportReleaseOption[] | null>(null);
  const [releaseOptionsError, setReleaseOptionsError] = React.useState<string | null>(null);
  const [plainNote, setPlainNote] = React.useState<string | null>(null);
  const [newSubject, setNewSubject] = React.useState("");
  const [newBody, setNewBody] = React.useState("");
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [retryMode, setRetryMode] = React.useState<"load" | "details" | "create" | "message" | null>(null);
  const [search, setSearch] = React.useState("");
  const [filter, setFilter] = React.useState<TicketFilter>("all");
  // Phones show the list or one conversation at a time (with a back button), not both stacked.
  const [mobileChat, setMobileChat] = React.useState(false);
  // Switching between the list and a conversation on a phone starts at the top of the screen.
  React.useEffect(() => {
    if (!window.matchMedia?.("(max-width: 1023px)").matches) return;
    document.querySelector(".perf-scroll-shell")?.scrollTo({ top: 0 });
    window.scrollTo({ top: 0 });
  }, [mobileChat]);
  const messagesRef = React.useRef<HTMLDivElement>(null);
  const newBodyRef = React.useRef<HTMLTextAreaElement>(null);

  const active = tickets.find((t) => t.id === activeId) ?? null;
  const openCount = tickets.filter((ticket) => ticket.status !== "CLOSED").length;
  const filterCounts: Record<TicketFilter, number> = {
    all: tickets.length,
    open: openCount,
    closed: tickets.length - openCount
  };
  const normalizedSearch = search.trim().toLowerCase();
  const visibleTickets = tickets.filter((ticket) => {
    if (filter === "open" && ticket.status === "CLOSED") return false;
    if (filter === "closed" && ticket.status !== "CLOSED") return false;
    if (!normalizedSearch) return true;
    return (
      ticket.subject.toLowerCase().includes(normalizedSearch) ||
      (ticket.lastMessage ?? "").toLowerCase().includes(normalizedSearch)
    );
  });

  // Releases load in the background when the page opens, so the picker is ready by the first click.
  const loadReleaseOptions = React.useCallback(async () => {
    setReleaseOptionsError(null);
    setReleaseOptions(null);
    try {
      const response = await fetch("/api/support/releases", { cache: "no-store" });
      const payload = (await response.json().catch(() => null)) as SupportReleaseOptionsResponse | null;
      if (!response.ok || !payload || !Array.isArray(payload.releases)) throw new Error();
      setReleaseOptions(payload.releases);
    } catch {
      setReleaseOptionsError("Не удалось загрузить релизы.");
    }
  }, []);

  React.useEffect(() => {
    void loadReleaseOptions();
  }, [loadReleaseOptions]);

  const openPlainReleaseTicket = React.useCallback((note: string | null) => {
    setCreateMode("plain");
    setPlainNote(note);
    setNewSubject(`${SUPPORT_RELEASE_TOPIC}: `);
    window.setTimeout(() => newBodyRef.current?.focus(), 50);
  }, []);

  // No releases yet (new artists): nothing to pick, so the question goes straight to a normal ticket.
  React.useEffect(() => {
    if (creating && createMode === "release" && releaseOptions?.length === 0) {
      openPlainReleaseTicket("У вас пока нет релизов — просто опишите вопрос, мы ответим здесь.");
    }
  }, [createMode, creating, openPlainReleaseTicket, releaseOptions]);

  const startNewTicket = (topic?: string) => {
    setMobileChat(true);
    setCreating(true);
    setActiveId(null);
    setError(null);
    setRetryMode(null);
    setPlainNote(null);
    if (topic === SUPPORT_RELEASE_TOPIC) {
      setCreateMode("release");
      setReleaseFormKey((key) => key + 1);
      return;
    }
    setCreateMode("plain");
    if (topic) {
      setNewSubject(`${topic}: `);
      window.setTimeout(() => newBodyRef.current?.focus(), 50);
    }
  };

  const refreshUnreadCount = React.useCallback(async () => {
    try {
      const response = await fetch("/api/support/unread-count", {
        method: "GET",
        cache: "no-store"
      });
      const payload = (await response.json().catch(() => null)) as
        | { count?: number }
        | { error?: string }
        | null;
      if (!response.ok || !payload || !("count" in payload) || typeof payload.count !== "number") return;
      publishSupportUnreadCount(payload.count);
    } catch {
      // ignore transient failures
    }
  }, []);

  const loadTickets = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    setRetryMode(null);
    try {
      const response = await fetch("/api/support/tickets", { method: "GET", cache: "no-store" });
      const payload = (await response.json().catch(() => null)) as
        | SupportTicketListResponse
        | { error?: string }
        | null;

      if (!response.ok || !payload || !("tickets" in payload)) {
        throw new Error(
          (payload && "error" in payload && payload.error) ||
            "Не удалось загрузить тикеты."
        );
      }

      setTickets(payload.tickets);
      setActiveId((prev) => prev ?? payload.tickets[0]?.id ?? null);
      publishSupportUnreadCount(0);
      void refreshUnreadCount();
    } catch (loadError) {
      setRetryMode("load");
      setError(loadError instanceof Error ? loadError.message : "Не удалось загрузить тикеты.");
    } finally {
      setLoading(false);
    }
  }, [refreshUnreadCount]);

  React.useEffect(() => {
    void loadTickets();
  }, [loadTickets]);

  const scrolledTicketRef = React.useRef<string | null>(null);
  React.useEffect(() => {
    // Only the message list scrolls to the newest message; the page itself stays where it is.
    // An opened ticket jumps straight to the end, a new message in the same ticket slides in.
    const list = messagesRef.current;
    if (!list || !activeId) return;
    const sameTicket = scrolledTicketRef.current === activeId;
    scrolledTicketRef.current = activeId;
    list.scrollTo({ top: list.scrollHeight, behavior: sameTicket ? "smooth" : "auto" });
  }, [active?.messages?.length, activeId]);

  const loadTicketDetails = React.useCallback(async (ticketId: string) => {
    try {
      setError(null);
      setRetryMode(null);
      const response = await fetch(`/api/support/tickets/${ticketId}`, { method: "GET", cache: "no-store" });
      const payload = (await response.json().catch(() => null)) as
        | SupportTicketMutationResponse
        | { error?: string }
        | null;
      if (!response.ok || !payload || !("ticket" in payload)) {
        throw new Error(
          (payload && "error" in payload && payload.error) ||
            "Не удалось загрузить переписку."
        );
      }
      setTickets((prev) => prev.map((item) => (item.id === ticketId ? payload.ticket : item)));
      void refreshUnreadCount();
    } catch (detailsError) {
      setRetryMode("details");
      setError(
        detailsError instanceof Error ? detailsError.message : "Не удалось загрузить переписку."
      );
    }
  }, [refreshUnreadCount]);

  React.useEffect(() => {
    if (!activeId || creating) return;
    const activeTicket = tickets.find((ticket) => ticket.id === activeId);
    if (!activeTicket || activeTicket.messages !== undefined) return;
    void loadTicketDetails(activeId);
  }, [activeId, creating, loadTicketDetails, tickets]);

  React.useEffect(() => {
    if (!activeId || creating) return;
    const interval = setInterval(() => {
      void loadTicketDetails(activeId);
    }, 15000);
    return () => clearInterval(interval);
  }, [activeId, creating, loadTicketDetails]);

  const openNewTicket = async () => {
    if (createMode === "release") {
      if (lastReleaseRequest.current) void createTicket({ releaseRequest: lastReleaseRequest.current });
      return;
    }
    const subject = newSubject.trim();
    const body = newBody.trim();
    if (!subject || (!body && !newImages.items.length) || newImages.busy) return;
    // One submit at a time: a second click while the screenshot uploads used to create a twin ticket.
    if (submittingRef.current) return;
    submittingRef.current = true;
    setSaving(true);
    try {
      let keys: string[];
      try {
        keys = await newImages.upload();
      } catch (uploadError) {
        setError(uploadError instanceof Error ? uploadError.message : "Не получилось загрузить скриншот.");
        return;
      }
      await createTicket({ subject, body: composeSupportBody(body, keys) }, { force: true });
    } finally {
      submittingRef.current = false;
      setSaving(false);
    }
  };

  const openReleaseTicket = (releaseRequest: SupportReleaseRequestInput) => {
    lastReleaseRequest.current = releaseRequest;
    void createTicket({ releaseRequest });
  };

  // Removes the ticket from the artist's list only; the admin panel keeps the dialog.
  const deleteTicket = async (ticketId: string) => {
    if (deletingId) return;
    setDeletingId(ticketId);
    setError(null);
    try {
      const response = await fetch(`/api/support/tickets/${ticketId}`, { method: "DELETE" });
      if (!response.ok) throw new Error("Не получилось удалить обращение. Попробуйте ещё раз.");
      setTickets((prev) => prev.filter((item) => item.id !== ticketId));
      if (activeId === ticketId) {
        setActiveId(null);
        setMobileChat(false);
      }
      setConfirmDeleteId(null);
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "Не получилось удалить обращение.");
    } finally {
      setDeletingId(null);
    }
  };

  const createTicket = async (requestBody: Record<string, unknown>, options: { force?: boolean } = {}) => {
    if (saving && !options.force) return;
    setSaving(true);
    setError(null);
    setRetryMode(null);
    try {
      const response = await fetch("/api/support/tickets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(requestBody)
      });
      const payload = (await response.json().catch(() => null)) as
        | SupportTicketMutationResponse
        | { error?: string }
        | null;
      if (!response.ok || !payload || !("ticket" in payload)) {
        throw new Error(
          (payload && "error" in payload && payload.error) || "Не удалось создать тикет."
        );
      }

      setTickets((prev) => [payload.ticket, ...prev.filter((item) => item.id !== payload.ticket.id)]);
      setActiveId(payload.ticket.id);
      setNewSubject("");
      setNewBody("");
      newImages.clear();
      lastReleaseRequest.current = null;
      setCreateMode("plain");
      setCreating(false);
    } catch (createError) {
      setRetryMode("create");
      setError(createError instanceof Error ? createError.message : "Не удалось создать тикет.");
    } finally {
      setSaving(false);
    }
  };

  const sendMessage = async () => {
    const text = composer.trim();
    if ((!text && !chatImages.items.length) || !active || saving || chatImages.busy) return;
    if (active.status === "CLOSED") return;

    setSaving(true);
    setError(null);
    setRetryMode(null);
    try {
      const keys = await chatImages.upload();
      const response = await fetch(`/api/support/tickets/${active.id}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body: composeSupportBody(text, keys) })
      });
      const payload = (await response.json().catch(() => null)) as
        | SupportTicketMutationResponse
        | { error?: string }
        | null;
      if (!response.ok || !payload || !("ticket" in payload)) {
        throw new Error(
          (payload && "error" in payload && payload.error) ||
            "Не удалось отправить сообщение."
        );
      }

      setTickets((prev) =>
        prev.map((item) => (item.id === payload.ticket.id ? payload.ticket : item))
      );
      setComposer("");
      chatImages.clear();
      void refreshUnreadCount();
    } catch (messageError) {
      setRetryMode("message");
      setError(
        messageError instanceof Error ? messageError.message : "Не удалось отправить сообщение."
      );
    } finally {
      setSaving(false);
    }
  };

  const retryCurrentAction = React.useCallback(() => {
    if (retryMode === "load") {
      void loadTickets();
      return;
    }
    if (retryMode === "details" && activeId) {
      void loadTicketDetails(activeId);
      return;
    }
    if (retryMode === "create") {
      void openNewTicket();
      return;
    }
    if (retryMode === "message") {
      void sendMessage();
    }
  }, [activeId, loadTicketDetails, loadTickets, retryMode]);

  return (
    <div className="ios-no-zoom space-y-6 pb-8 max-lg:space-y-4 max-lg:pb-2">
      <div className={cn("space-y-6", mobileChat && "max-lg:hidden")}>
      <PageHeader
        title="Поддержка"
        description="Напишите нам — команда отвечает прямо здесь, в рабочее время сервиса."
        actions={
          <button
            type="button"
            onClick={() => startNewTicket()}
            className="ux-button-primary inline-flex h-11 items-center gap-2 rounded-full px-4 text-[15px] font-semibold text-white"
          >
            <MessageSquarePlus className="h-4 w-4" />
            Новое обращение
          </button>
        }
      />

      <div className="grid grid-cols-2 gap-2.5 sm:gap-3 xl:grid-cols-4">
        {SUPPORT_TOPICS.map((topic) => {
          const Icon = topic.icon;
          return (
            <button
              key={topic.title}
              type="button"
              onClick={() => startNewTicket(topic.title)}
              className="flex min-w-0 flex-col items-start gap-2.5 rounded-[24px] border border-white/[0.09] bg-[#13151d] p-3.5 text-left transition hover:-translate-y-0.5 hover:border-white/[0.16] sm:flex-row sm:items-center sm:gap-3 sm:px-4"
            >
              <span className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-2xl sm:h-11 sm:w-11", topic.tone)}>
                <Icon className="h-5 w-5" />
              </span>
              <span className="min-w-0">
                <span className="block text-[14px] font-semibold leading-5 text-white sm:text-[14.5px]">{topic.title}</span>
                <span className="mt-0.5 block text-[12px] leading-4 text-white/45 sm:text-[12.5px]">{topic.hint}</span>
              </span>
            </button>
          );
        })}
      </div>
      </div>

      {error ? (
        <div className="ux-error flex flex-wrap items-center justify-between gap-3 rounded-[22px] px-4 py-3 text-sm text-rose-100" role="alert" aria-live="assertive">
          <span>{error}</span>
          {retryMode ? (
            <button
              type="button"
              onClick={retryCurrentAction}
              className="ux-control-compact inline-flex h-9 items-center gap-2 rounded-xl px-3 text-xs font-semibold text-rose-50 transition hover:bg-rose-200/10"
            >
              <RotateCw className="h-3.5 w-3.5" />
              Повторить
            </button>
          ) : null}
        </div>
      ) : null}

      <section className="grid grid-cols-1 gap-4 lg:h-[clamp(560px,calc(100dvh-140px),820px)] lg:grid-cols-[340px_minmax(0,1fr)] lg:items-stretch">
        <aside
          className={cn(
            "ux-surface flex min-h-[260px] min-w-0 flex-col rounded-[28px] p-4 sm:p-5 lg:min-h-0",
            mobileChat && "max-lg:hidden"
          )}
        >
          <div className="flex items-center gap-2">
            <label className="flex h-10 flex-1 items-center gap-2 rounded-xl border border-white/[0.08] bg-white/[0.03] px-3 text-white/45 focus-within:border-[#7b61ff]/50">
              <Search className="h-4 w-4 shrink-0" />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Поиск по обращениям"
                className="min-w-0 flex-1 bg-transparent text-[14px] text-white outline-none placeholder:text-white/40"
              />
            </label>
            <button
              type="button"
              onClick={() => void loadTickets()}
              className="ux-control-compact inline-flex h-10 w-10 items-center justify-center rounded-xl text-white/70 transition hover:text-white"
              aria-label="Обновить список тикетов"
            >
              <RotateCw className={cn("h-4 w-4", loading ? "animate-spin" : "")} />
            </button>
          </div>

          <div className="mt-3 flex flex-wrap gap-1">
            {TICKET_FILTERS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setFilter(item.id)}
                className={cn(
                  "rounded-full px-3 py-1.5 text-[13px] font-semibold transition-colors",
                  filter === item.id ? "bg-white/10 text-white" : "text-white/55 hover:text-white"
                )}
              >
                {item.label} <span className="text-white/45">{filterCounts[item.id]}</span>
              </button>
            ))}
          </div>

          <div className="mt-3 flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto pr-1">
            {loading ? (
              <div className="ux-loading flex items-center gap-2 rounded-[22px] px-4 py-4 text-[14px] font-medium text-white/65">
                <Loader2 className="h-4 w-4 animate-spin text-[#a78bfa]" />
                Загружаем тикеты...
              </div>
            ) : visibleTickets.length === 0 ? (
              <p className="px-2 py-6 text-center text-[13px] leading-5 text-white/45">
                {tickets.length === 0 ? "Обращений пока нет." : "Ничего не нашлось. Попробуйте другой запрос или фильтр."}
              </p>
            ) : (
              visibleTickets.map((ticket) => {
                const activeTicket = activeId === ticket.id && !creating;
                return (
                  <div key={ticket.id} className="group relative">
                    <button
                      type="button"
                      onClick={() => {
                        setMobileChat(true);
                        setActiveId(ticket.id);
                        setCreating(false);
                        void loadTicketDetails(ticket.id);
                      }}
                      className={cn(
                        "w-full rounded-[22px] border p-3 text-left transition-colors duration-150",
                        activeTicket
                          ? "ux-pill-active border-[#7b61ff]/40 text-white"
                          : "ux-surface-soft text-white/74 hover:border-white/[0.14] hover:bg-white/[0.055] hover:text-white"
                      )}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <p className="min-w-0 truncate text-[14.5px] font-semibold text-white">{ticket.subject}</p>
                        <span className="shrink-0 text-[12px] text-white/45">{formatSupportDate(ticket.updatedAt)}</span>
                      </div>
                      {ticket.lastMessage ? (
                        <p className="mt-1 truncate text-[13px] text-white/55">{ticket.lastMessage}</p>
                      ) : null}
                      <div className="mt-2 pr-24">
                        <SupportStatusPill status={ticket.status} />
                      </div>
                    </button>
                    <TicketDeleteControl
                      confirming={confirmDeleteId === ticket.id}
                      busy={deletingId === ticket.id}
                      onAsk={() => setConfirmDeleteId(ticket.id)}
                      onCancel={() => setConfirmDeleteId(null)}
                      onConfirm={() => {
                        void deleteTicket(ticket.id);
                      }}
                    />
                  </div>
                );
              })
            )}
          </div>
        </aside>

        <section
          className={cn(
            "ux-surface flex min-w-0 flex-col overflow-hidden rounded-[28px] lg:h-auto lg:min-h-0",
            // On a phone the open conversation fills the screen between the top bar and the bottom menu.
            "h-[calc(100dvh-var(--dashboard-mobile-header-offset)-var(--dashboard-mobile-bottom-nav-height)-env(safe-area-inset-bottom)-24px)] min-h-[420px]",
            !mobileChat && "max-lg:hidden"
          )}
        >
          {creating && createMode === "release" ? (
            <SupportReleaseRequestForm
              key={releaseFormKey}
              saving={saving}
              onSubmit={openReleaseTicket}
              onCancel={() => {
                setMobileChat(false);
                setCreating(false);
                setCreateMode("plain");
                setActiveId(tickets[0]?.id ?? null);
                setError(null);
                setRetryMode(null);
              }}
              onPlainTicket={() => openPlainReleaseTicket(null)}
              releases={releaseOptions}
              releasesError={releaseOptionsError}
              onReloadReleases={() => void loadReleaseOptions()}
            />
          ) : creating ? (
            <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-5 sm:p-6">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#c7bcff]">Новое обращение</p>
                <h2 className="mt-3 text-[28px] font-semibold tracking-[-0.03em] text-white">Опишите вопрос</h2>
                <p className="mt-2 text-[15px] leading-6 text-white/62">
                  {plainNote ?? "После отправки обращение сразу появится в панели поддержки администратора."}
                </p>
              </div>

              <div className="mt-6 grid gap-4">
                <Field label="Тема">
                  <input
                    value={newSubject}
                    onChange={(event) => setNewSubject(event.target.value)}
                    placeholder="Кратко о проблеме"
                    className="ux-control h-12 w-full rounded-[18px] px-4 text-[15px] font-medium text-white placeholder:text-white/35 outline-none focus:border-[#7b61ff]/60 focus:bg-white/[0.055]"
                  />
                </Field>

                <Field label="Сообщение">
                  <textarea
                    ref={newBodyRef}
                    value={newBody}
                    onChange={(event) => setNewBody(event.target.value)}
                    onPaste={newImages.onPaste}
                    placeholder="Опишите вопрос максимально подробно"
                    rows={7}
                    className="ux-control min-h-[176px] w-full resize-none rounded-[24px] px-4 py-3 text-[15px] leading-6 text-white placeholder:text-white/35 outline-none focus:border-[#7b61ff]/60 focus:bg-white/[0.055]"
                  />
                </Field>
                <div>
                  <div className="flex items-center gap-2">
                    <SupportImageButton images={newImages} disabled={saving} className="ux-control-compact" />
                    <span className="text-[13px] text-white/50">Прикрепите скриншот, если так проще показать проблему</span>
                  </div>
                  <SupportImagePreviews images={newImages} className="mt-3" />
                </div>
              </div>

              <div className="mt-6 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    void openNewTicket();
                  }}
                  disabled={!newSubject.trim() || (!newBody.trim() && !newImages.items.length) || saving || newImages.busy}
                  className="ux-button-primary inline-flex h-11 items-center rounded-full px-5 text-[15px] font-semibold text-white disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {saving ? "Создаём..." : "Отправить обращение"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMobileChat(false);
                    setCreating(false);
                    setActiveId(tickets[0]?.id ?? null);
                    setError(null);
                    setRetryMode(null);
                  }}
                  className="ux-control-compact inline-flex h-11 items-center rounded-[18px] px-5 text-[15px] font-semibold text-white/78 transition hover:text-white"
                >
                  Отмена
                </button>
              </div>
            </div>
          ) : active ? (
            <>
              <header className="border-b border-white/[0.08] px-4 py-3.5 sm:px-6 sm:py-5">
                <button
                  type="button"
                  onClick={() => setMobileChat(false)}
                  className="-ml-1 mb-2 inline-flex items-center gap-1 rounded-lg px-1 py-1 text-[14px] font-medium text-white/65 lg:hidden"
                >
                  <ChevronLeft className="h-4 w-4" />
                  Все обращения
                </button>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="truncate text-[18px] font-semibold tracking-[-0.02em] text-white sm:text-[22px]">{active.subject}</h2>
                    <p className="mt-1 text-[13px] text-white/50">
                      Обращение №{active.id.slice(0, 8)} · обновлено {formatSupportDate(active.updatedAt)}
                    </p>
                  </div>
                  <SupportStatusPill status={active.status} />
                </div>
                {active.release ? <SupportReleaseCard context={active.release} className="mt-3 max-lg:hidden" /> : null}
              </header>

              <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
                <div ref={messagesRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6">
                  {/* On a phone the release card scrolls with the messages instead of taking half the screen. */}
                  {active.release ? <SupportReleaseCard context={active.release} className="lg:hidden" /> : null}
                  {active.messages?.length ? (
                    active.messages.map((message) => (
                      <article
                        key={message.id}
                        className={cn(
                          "flex items-end gap-2.5",
                          message.senderType === "USER" ? "justify-end" : "justify-start"
                        )}
                      >
                        {message.senderType === "USER" ? null : (
                          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-white/10 bg-[#1d1f2a]">
                            <Image src="/brand/logo.png" alt="" width={317} height={400} className="h-5 w-auto" />
                          </span>
                        )}
                        <div className="min-w-0 max-w-[min(85%,620px)]">
                          <div
                            className={cn(
                              "rounded-[20px] px-4 py-3 text-[15px] leading-6",
                              message.senderType === "USER"
                                ? "rounded-br-[6px] bg-[#7b61ff] text-white"
                                : "rounded-bl-[6px] border border-white/[0.07] bg-[#1c1e29] text-white/88"
                            )}
                          >
                            <SupportMessageBody body={message.body} />
                          </div>
                          <p
                            className={cn(
                              "mt-1.5 text-[11.5px] font-medium text-white/42",
                              message.senderType === "USER" && "text-right"
                            )}
                          >
                            {message.senderType === "USER" ? "Вы" : "Поддержка ICECREAMMUSIC"} · {formatSupportDate(message.createdAt)}
                          </p>
                        </div>
                      </article>
                    ))
                  ) : (
                    <div className="ux-empty rounded-[24px] border-dashed px-4 py-5 text-[14px] leading-6 text-white/50">
                      Сообщений пока нет. Первым сообщением станет ваше описание проблемы.
                    </div>
                  )}
                </div>

                <div className="border-t border-white/[0.08] px-4 py-4 sm:px-6">
                  {active.status === "CLOSED" ? (
                    <div className="ux-empty rounded-[22px] px-4 py-4 text-center text-[14px] font-medium text-white/54">
                      Тикет закрыт. Если вопрос остался, создайте новый.
                    </div>
                  ) : (
                    <form
                      onSubmit={(event) => {
                        event.preventDefault();
                        void sendMessage();
                      }}
                      className="ux-control rounded-[20px] p-2"
                    >
                      <SupportImagePreviews images={chatImages} className="px-1 pb-2 pt-1 empty:hidden" />
                      <div className="flex items-end gap-1">
                      <SupportImageButton images={chatImages} disabled={saving} />
                      <textarea
                        value={composer}
                        onChange={(event) => setComposer(event.target.value)}
                        onKeyDown={(event) => {
                          // On a phone Enter is a new line; the arrow button sends.
                          const touch = window.matchMedia?.("(pointer: coarse)").matches;
                          if (event.key === "Enter" && !event.shiftKey && !touch) {
                            event.preventDefault();
                            void sendMessage();
                          }
                        }}
                        onPaste={chatImages.onPaste}
                        rows={1}
                        placeholder="Напишите сообщение…"
                        className="max-h-40 min-h-[40px] flex-1 resize-none bg-transparent px-3 py-2 text-[15px] leading-6 text-white outline-none placeholder:text-white/30"
                      />
                      <button
                        type="submit"
                        disabled={(!composer.trim() && !chatImages.items.length) || saving || chatImages.busy}
                        className="ux-button-primary inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-white disabled:cursor-not-allowed disabled:opacity-40"
                        aria-label="Отправить"
                      >
                        {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                      </button>
                      </div>
                    </form>
                  )}
                  {active.status === "CLOSED" ? null : (
                    <p className="mt-2 flex items-center gap-1.5 text-[12px] text-white/45">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                      Команда на связи<span className="max-lg:hidden"> · Enter — отправить, Shift+Enter — новая строка</span>
                    </p>
                  )}
                </div>
              </div>
            </>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center">
              <DashboardEmptyState
                compact
                icon={MessagesSquare}
                title={tickets.length === 0 ? "Напишите нам" : "Выберите обращение"}
                description={tickets.length === 0 ? "Выберите тему выше или создайте обращение — ответ придёт сюда и в уведомления." : "Откройте обращение слева или создайте новое. Вся переписка сохраняется."}
                action={{ label: "Новое обращение", onClick: () => startNewTicket() }}
              />
            </div>
          )}
        </section>
      </section>
    </div>
  );
}

function Field({
  label,
  children
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="mb-2 block text-[11px] font-semibold uppercase tracking-[0.18em] text-white/44">{label}</span>
      {children}
    </label>
  );
}

function SupportStatusPill({ status }: { status: SupportTicketResponse["status"] }) {
  return (
    <span
      className={cn(
        "inline-flex h-7 shrink-0 items-center rounded-full px-2.5 text-[11.5px] font-semibold",
        status === "OPEN" && "border border-amber-400/24 bg-amber-500/10 text-amber-100",
        status === "IN_PROGRESS" && "border border-sky-400/24 bg-sky-500/10 text-sky-100",
        status === "WAITING_USER" && "border border-violet-400/24 bg-violet-500/10 text-violet-100",
        status === "CLOSED" && "ux-pill text-white/55"
      )}
    >
      {SUPPORT_STATUS_LABEL[status] ?? status}
    </span>
  );
}

function TicketDeleteControl({
  confirming,
  busy,
  onAsk,
  onCancel,
  onConfirm
}: {
  confirming: boolean;
  busy: boolean;
  onAsk: () => void;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  if (confirming || busy) {
    return (
      <div className="icm-menu-pop absolute bottom-2.5 right-2.5 flex origin-right items-center gap-1 rounded-full border border-white/10 bg-[#14151c] p-1 shadow-[0_8px_24px_-8px_rgba(0,0,0,0.8)]">
        <button
          type="button"
          onClick={onConfirm}
          disabled={busy}
          className="inline-flex h-7 items-center gap-1.5 rounded-full bg-rose-500/15 px-2.5 text-[12px] font-semibold text-rose-200 transition-colors hover:bg-rose-500/25 disabled:opacity-60"
        >
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
          Удалить
        </button>
        <button
          type="button"
          onClick={onCancel}
          disabled={busy}
          className="inline-flex h-7 items-center rounded-full px-2.5 text-[12px] font-medium text-white/60 transition-colors hover:bg-white/[0.06] hover:text-white"
        >
          Отмена
        </button>
      </div>
    );
  }
  return (
    <button
      type="button"
      onClick={onAsk}
      aria-label="Удалить обращение"
      title="Удалить из списка"
      className="absolute bottom-2.5 right-2.5 grid size-8 place-items-center rounded-full text-white/35 transition-[opacity,color,background-color] duration-150 hover:bg-white/[0.06] hover:text-rose-200 focus-visible:opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100"
    >
      <Trash2 className="h-4 w-4" />
    </button>
  );
}
