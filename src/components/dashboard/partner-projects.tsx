"use client";

import { DashboardEmptyState } from "@/components/layout/dashboard-shell";
import {
  ArrowLeft, Briefcase, Calendar, Check, ChevronUp, Disc3, Download, FileAudio, FileText, Loader2, MoreHorizontal,
  Paperclip, Pause, Pencil, Play, Plus, RefreshCw, Rocket, Send, Sparkles, X
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";

import { ChatClientPicker, ProjectInviteResult, type ChatClient, type ProjectInvite } from "@/components/dashboard/partner-project-client";
import { PartnerProjectUpload, type ProjectFileKind, type ProjectUploadSpec } from "@/components/dashboard/partner-project-upload";
import { PageHeader } from "@/components/layout/page-header";
import { QuickReleaseDialog } from "@/components/releases/quick-release-dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  PROJECT_STATUS_LABELS, projectTransitions, type ProjectAction, type ProjectsAction, type ProjectStatus
} from "@/lib/partner-project-schema";
import { cn } from "@/lib/utils";

type Role = "partner" | "client";
type Summary = {
  id: string;
  title: string;
  description: string;
  status: ProjectStatus;
  deadline: string | null;
  role: Role;
  unread: boolean;
  updatedAt: string;
};
type Project = Summary & {
  internal: boolean;
  /** The release draft of this project that belongs to the viewer: the client's own, or the studio's on its label. */
  releaseId: string | null;
  labelRelease?: { offeredAt: string; answer?: "accepted" | "declined"; answeredAt?: string } | null;
  proposedId: string | null;
  approvedId: string | null;
  createdAt: string;
  fromRequest: boolean;
  serviceTitle: string | null;
};
type Message = { id: string; author: Role; body: string; createdAt: string; attachmentIds: string[] };
type ProjectFile = {
  id: string; name: string; label: string; comment: string; kind: ProjectFileKind;
  mime: string; sizeBytes: number; author: Role; createdAt: string;
};
type Review = { id: string; fileId: string; decision: "proposed" | "approve" | "changes"; comment: string; author: Role; createdAt: string };
type Detail = { project: Project; messages: Message[]; files: ProjectFile[]; reviews: Review[]; nextCursor: string | null; storageReady?: boolean };
type ActionHandler = (input: ProjectAction, message: string) => Promise<boolean>;

const collectionUrl = "/api/partner-projects";
const dashboardPath = "/dashboard/projects";
const inputClass = "ux-control min-w-0 font-normal";
const otherSide = { partner: "Клиент", client: "Партнёр" };
const kindLabels = { source: "Исходник", reference: "Референс", result: "Результат", version: "Версия" };
const decisionLabels = { proposed: "Отправлена на согласование", approve: "Утверждена", changes: "Запрошены правки" };
const CLOSED: ProjectStatus[] = ["completed", "cancelled"];
const STATUS_TONE: Record<ProjectStatus, string> = {
  awaiting_confirmation: "bg-white/[0.08] text-white/70",
  awaiting_sources: "bg-white/[0.05] text-amber-200",
  in_progress: "bg-white/[0.05] text-sky-200",
  in_review: "bg-[color-mix(in_srgb,var(--ux-accent)_28%,transparent)] text-white",
  changes_requested: "bg-white/[0.05] text-amber-200",
  master_approved: "bg-white/[0.05] text-emerald-200",
  completed: "bg-white/[0.06] text-white/55",
  cancelled: "bg-white/[0.06] text-white/45"
};
/** What a status change is called on its button. */
const STATUS_ACTION: Partial<Record<ProjectStatus, string>> = {
  in_progress: "Начать работу",
  awaiting_sources: "Нужны исходники",
  completed: "Завершить проект",
  cancelled: "Отменить проект"
};
const timeFormat = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const dayFormat = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", timeZone: "UTC" });
const sizeFormat = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 });
const field = (form: FormData, name: string) => String(form.get(name) ?? "").trim();
const detailPath = (id: string) => `${dashboardPath}/${id}`;
const filePath = (projectId: string, fileId: string) => `${collectionUrl}/${projectId}/files/${fileId}`;
const fileName = (file: ProjectFile) => file.label || file.name;
const isAudio = (file: ProjectFile) => file.mime.startsWith("audio/");

async function projectFetch<T>(url: string, input?: ProjectsAction | ProjectAction, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, {
    cache: "no-store",
    signal,
    ...(input ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) } : {})
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) throw new Error(result?.error ?? "Рабочие проекты временно недоступны.");
  return result;
}

function StatusPill({ status, className }: { status: ProjectStatus; className?: string }) {
  return (
    <span className={cn("inline-flex shrink-0 items-center rounded-full px-2.5 py-1 text-[11px] font-medium", STATUS_TONE[status], className)}>
      {PROJECT_STATUS_LABELS[status]}
    </span>
  );
}

function Toast({ notice }: { notice: string | null }) {
  return (
    <p role="status" aria-live="polite" className={cn(
      "fixed bottom-24 left-1/2 z-50 -translate-x-1/2 rounded-full bg-white px-4 py-2 text-sm font-medium text-[#12131b] shadow-xl transition lg:bottom-8",
      notice ? "opacity-100" : "pointer-events-none opacity-0"
    )}>{notice}</p>
  );
}

function useToast() {
  const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 2500);
    return () => window.clearTimeout(timer);
  }, [notice]);
  return [notice, setNotice] as const;
}

function ErrorLine({ error }: { error: string | null }) {
  return error ? <p role="alert" className="rounded-xl bg-rose-500/10 px-4 py-3 text-sm text-rose-200">{error}</p> : null;
}

function Panel({ className, children }: { className?: string; children: ReactNode }) {
  return <section className={cn("min-w-0 rounded-[24px] border border-white/[0.07] bg-white/[0.03]", className)}>{children}</section>;
}

/* ───────────────────────────── List ───────────────────────────── */

export function PartnerProjects({ canCreate, invite, requestId }: { canCreate: boolean; invite?: string; requestId?: string }) {
  const router = useRouter();
  const [projects, setProjects] = useState<Summary[] | null>(null);
  const [creating, setCreating] = useState(Boolean(requestId));
  const [attempt, setAttempt] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);
  // Clients who wrote to the partner's Telegram or VK bot: a project for them is an order in that chat.
  const [chats, setChats] = useState<ChatClient[] | null>(null);
  const [clientKind, setClientKind] = useState<"chat" | "email">("chat");
  const [contactId, setContactId] = useState<string | null>(null);
  const [inviting, setInviting] = useState(false);
  const [bots, setBots] = useState<Array<"telegram" | "vk">>([]);
  const [bot, setBot] = useState<"telegram" | "vk">("telegram");
  const [projectInvite, setProjectInvite] = useState<(ProjectInvite & { title: string }) | null>(null);

  useEffect(() => {
    if (!canCreate || !creating || requestId || chats) return;
    const controller = new AbortController();
    const read = (url: string) => fetch(url, { signal: controller.signal, cache: "no-store" }).then((response) => response.ok ? response.json() : {});
    void Promise.all([read("/api/partner/connect"), read("/api/partner/connect/channels")])
      .then(([talks, links]: [{ conversations?: ChatClient[] }, { channels?: Array<{ provider: "telegram" | "vk"; status: string }> }]) => {
        const list = (talks.conversations ?? []).filter((chat) => (chat.channel === "telegram" || chat.channel === "vk") && !chat.archived);
        const connected = (links.channels ?? []).filter((item) => item.status === "connected").map((item) => item.provider);
        setChats(list);
        setBots(connected);
        if (connected.length) setBot(connected[0]);
        if (!list.length) setInviting(true);
        if (!list.length && !connected.length) setClientKind("email");
      })
      .catch(() => { if (!controller.signal.aborted) { setChats([]); setClientKind("email"); } });
    return () => controller.abort();
  }, [canCreate, creating, requestId, chats]);

  async function createInvite(data: FormData) {
    if (busy.current) return;
    busy.current = true;
    setSaving(true);
    setError(null);
    try {
      const title = field(data, "title");
      const response = await fetch("/api/partner/connect/invite", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ channel: bot, title, description: field(data, "description"), deadline: field(data, "deadline") || null })
      });
      const result = await response.json().catch(() => null) as (ProjectInvite & { error?: string }) | null;
      if (!response.ok || !result?.url) throw new Error(result?.error ?? "Не удалось создать ссылку.");
      setProjectInvite({ ...result, title });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Не удалось создать ссылку.");
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }

  async function createInChat(data: FormData) {
    if (busy.current) return;
    if (!contactId) return setError("Выберите клиента или пригласите его по ссылке.");
    busy.current = true;
    setSaving(true);
    setError(null);
    try {
      const title = field(data, "title");
      const response = await fetch("/api/partner/connect", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create", contactId, title, service: title, description: field(data, "description"),
          price: null, currency: "RUB", deadline: field(data, "deadline") || null
        })
      });
      const result = await response.json().catch(() => null) as { error?: string } | null;
      if (!response.ok) throw new Error(result?.error ?? "Не удалось создать проект.");
      router.push("/dashboard/partner/connect?contactId=" + encodeURIComponent(contactId));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Не удалось создать проект.");
      busy.current = false;
      setSaving(false);
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    void projectFetch<{ projects: Summary[] }>(collectionUrl, undefined, controller.signal).then(
      (result) => {
        if (controller.signal.aborted) return;
        setProjects(result.projects);
        setLoading(false);
      },
      (failure: unknown) => {
        if (controller.signal.aborted) return;
        setError(failure instanceof Error ? failure.message : "Не удалось загрузить проекты.");
        setLoading(false);
      }
    );
    return () => controller.abort();
  }, [attempt]);

  async function submit(action: ProjectsAction) {
    if (busy.current) return;
    busy.current = true;
    setSaving(true);
    setError(null);
    try {
      const result = await projectFetch<{ projectId: string; invitationSent?: boolean }>(collectionUrl, action);
      const path = detailPath(result.projectId);
      if (action.action === "join") router.replace(path);
      else router.push(path + (result.invitationSent === false ? "?inviteDelivery=failed" : ""));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Не удалось открыть проект.");
      busy.current = false;
      setSaving(false);
    }
  }

  const active = projects?.filter((project) => !CLOSED.includes(project.status)) ?? [];
  const closed = projects?.filter((project) => CLOSED.includes(project.status)) ?? [];

  return (
    <>
      <PageHeader
        title="Проекты"
        description={canCreate ? "Файлы, сроки и этапы работы над треками." : "Работа над треком вместе с партнёром: переписка, файлы и финальный мастер."}
        actions={canCreate && !creating ? (
          <button type="button" onClick={() => setCreating(true)} className="inline-flex min-h-11 items-center gap-2 rounded-full bg-[#7b61ff] px-5 text-sm font-semibold text-white transition-[transform,background-color] duration-150 hover:bg-[#8b72ff] active:scale-[0.97]">
            <Plus className="size-4" aria-hidden /> Новый проект
          </button>
        ) : null}
      />
      <ErrorLine error={error} />

      {invite ? (
        <Panel className="space-y-3 p-6">
          <span className="grid size-11 place-items-center rounded-full bg-[color-mix(in_srgb,var(--ux-accent)_20%,transparent)] text-white"><Sparkles className="size-5" aria-hidden /></span>
          <h2 className="text-lg font-semibold text-white">Вас пригласили в проект</h2>
          <p className="max-w-lg text-sm leading-6 text-white/65">
            Войдите с той почтой, на которую пришло письмо. Если почта ещё не подтверждена,{" "}
            <Link href="/dashboard/profile#security" target="_blank" rel="noopener" className="font-semibold text-white underline underline-offset-4">подтвердите её в профиле</Link>
            {" "}и вернитесь сюда.
          </p>
          <button type="button" disabled={saving} onClick={() => void submit({ action: "join", token: invite })} className="inline-flex min-h-11 items-center gap-2 rounded-full bg-[var(--ux-accent)] px-5 text-sm font-semibold text-white hover:brightness-110 disabled:opacity-50">
            {saving ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Check className="size-4" aria-hidden />} Принять приглашение
          </button>
        </Panel>
      ) : null}

      {canCreate && creating && projectInvite ? (
        <Panel className="p-5 sm:p-6">
          <ProjectInviteResult invite={projectInvite} title={projectInvite.title} onDone={() => { setProjectInvite(null); setCreating(false); }} />
        </Panel>
      ) : canCreate && creating ? (
        <Panel className="p-5 sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-white">{requestId ? "Проект из заявки" : "Новый проект"}</h2>
              <p className="mt-1 text-sm text-white/55">
                {requestId || clientKind === "email"
                  ? "По почте пригласить можно клиента с аккаунтом ICECREAMMUSIC. Если аккаунта нет, проект останется в вашем кабинете."
                  : "Проект откроется в чате с клиентом: файлы и версии уйдут ему через вашего бота, а он подтвердит результат кнопкой."}
              </p>
            </div>
            {requestId
              ? <Link href={dashboardPath} className="grid size-9 place-items-center rounded-full text-white/55 hover:bg-white/[0.08] hover:text-white" aria-label="Отмена"><X className="size-4" aria-hidden /></Link>
              : <button type="button" onClick={() => setCreating(false)} className="grid size-9 place-items-center rounded-full text-white/55 hover:bg-white/[0.08] hover:text-white" aria-label="Отмена"><X className="size-4" aria-hidden /></button>}
          </div>
          <form className="mt-5" onSubmit={(event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            if (!requestId && clientKind === "chat") return void (inviting ? createInvite(data) : createInChat(data));
            void submit({
              action: "create", title: field(data, "title"), description: field(data, "description"),
              deadline: field(data, "deadline") || undefined, requestId, email: requestId ? undefined : field(data, "email")
            });
          }}>
            {!requestId ? (
              <div role="radiogroup" aria-label="Где клиент" className="mb-3 inline-flex rounded-xl border border-white/10 bg-white/[0.03] p-1">
                {([["chat", "Telegram или VK"], ["email", "Почта"]] as const).map(([kind, label]) => (
                  <button key={kind} type="button" role="radio" aria-checked={clientKind === kind} onClick={() => setClientKind(kind)}
                    className={cn("min-h-9 rounded-full px-4 text-sm font-medium transition",
                      clientKind === kind ? "bg-white text-[#12131b]" : "text-white/65 hover:text-white")}>
                    {label}
                  </button>
                ))}
              </div>
            ) : null}
            <fieldset disabled={saving} className="grid min-w-0 gap-3 sm:grid-cols-2">
              <Input name="title" required maxLength={120} placeholder="Название, например «Сведение сингла»" aria-label="Название проекта" className={cn(inputClass, !requestId && clientKind === "email" ? "" : "sm:col-span-2")} />
              {requestId ? null : clientKind === "email"
                ? <Input name="email" type="email" maxLength={254} required placeholder="Почта клиента" aria-label="Почта клиента" className={inputClass} />
                : chats === null
                  ? <div className={cn(inputClass, "flex items-center gap-2 text-white/50 sm:col-span-2")}><Loader2 className="size-4 animate-spin" aria-hidden /> Загружаем чаты…</div>
                  : chats.length || bots.length
                    ? <ChatClientPicker chats={chats} selected={contactId} onSelect={setContactId} inviting={inviting} onInvite={setInviting}
                        channels={bots} channel={bot} onChannel={setBot} />
                    : (
                      <p className="text-sm leading-5 text-white/55 sm:col-span-2">
                        Чтобы вести проект в Telegram или VK, подключите своего бота.{" "}
                        <Link href="/dashboard/partner/connect" className="font-semibold text-white underline underline-offset-4">Подключить бота</Link>
                      </p>
                    )}
              <Textarea name="description" maxLength={2500} rows={3} placeholder="Что нужно сделать (необязательно)" aria-label="Описание" className={cn(inputClass, "sm:col-span-2")} />
              <label className="flex min-w-0 items-center gap-3 text-sm text-white/65">
                <Calendar className="size-4 shrink-0" aria-hidden /> Срок
                <Input name="deadline" type="date" className={inputClass} />
              </label>
              <div className="flex items-center justify-end sm:col-span-1">
                <button type="submit" className="inline-flex min-h-11 items-center gap-2 rounded-full bg-[var(--ux-accent)] px-5 text-sm font-semibold text-white hover:brightness-110">
                  {saving ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
                  {!requestId && clientKind === "chat" && inviting ? "Создать ссылку" : "Создать проект"}
                </button>
              </div>
            </fieldset>
          </form>
        </Panel>
      ) : null}

      {loading && !projects ? (
        <div className="grid gap-3 md:grid-cols-2" aria-busy="true">
          {[0, 1].map((index) => <div key={index} aria-hidden className="h-[112px] animate-pulse rounded-[22px] bg-white/[0.04] motion-reduce:animate-none" />)}
        </div>
      ) : projects?.length ? (
        <div className="space-y-6">
          {[["", active], ["Завершённые", closed]].map(([title, list]) => (list as Summary[]).length ? (
            <section key={String(title) || "active"} className="space-y-3">
              {title ? <h2 className="text-xs font-medium text-white/45">{title as string}</h2> : null}
              <ul aria-label={title ? "Завершённые проекты" : "Ваши проекты"} className="grid gap-3 md:grid-cols-2">
                {(list as Summary[]).map((project) => (
                  <li key={project.id}>
                    <Link
                      href={detailPath(project.id)}
                      className={cn(
                        "group flex h-full min-w-0 flex-col rounded-[22px] border border-white/[0.07] bg-white/[0.03] p-5 transition hover:border-white/15 hover:bg-white/[0.05]",
                        CLOSED.includes(project.status) && "opacity-70"
                      )}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <h3 className="min-w-0 break-words text-base font-semibold leading-snug text-white">{project.title}</h3>
                        {project.unread ? <span className="mt-1 size-2.5 shrink-0 rounded-full bg-[var(--ux-accent)]" aria-label="Новые сообщения" /> : null}
                      </div>
                      {project.description ? <p className="mt-1.5 line-clamp-2 text-sm text-white/55">{project.description}</p> : null}
                      <div className="mt-auto flex flex-wrap items-center gap-2 pt-4 text-xs text-white/50">
                        <StatusPill status={project.status} />
                        {project.deadline ? <span className="inline-flex items-center gap-1"><Calendar className="size-3.5" aria-hidden /> до {dayFormat.format(new Date(project.deadline))}</span> : null}
                        {project.unread ? <span className="font-medium text-white/80">Новые сообщения</span> : null}
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ) : null)}
        </div>
      ) : projects ? (
        <DashboardEmptyState
          icon={Briefcase}
          title="Проектов пока нет"
          description={canCreate ? "Создайте проект из принятой заявки или укажите почту клиента." : "Партнёр пришлёт приглашение на почту — проект появится здесь."}
        />
      ) : !loading ? (
        <button type="button" onClick={() => setAttempt((count) => count + 1)} className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-white/[0.07] px-4 text-sm text-white hover:bg-white/[0.12]">
          <RefreshCw className="size-4" aria-hidden /> Повторить
        </button>
      ) : null}
    </>
  );
}

/* ───────────────────────────── Detail ───────────────────────────── */

function AudioToggle({ src, label }: { src: string; label: string }) {
  const ref = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  return (
    <>
      <audio ref={ref} preload="none" src={src} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)} />
      <button
        type="button"
        onClick={() => {
          const audio = ref.current;
          if (!audio) return;
          if (audio.paused) {
            document.querySelectorAll("audio").forEach((other) => other !== audio && other.pause());
            void audio.play();
          } else audio.pause();
        }}
        aria-label={playing ? `Пауза: ${label}` : `Слушать: ${label}`}
        className={cn(
          "grid size-9 shrink-0 place-items-center rounded-full transition",
          playing ? "bg-[var(--ux-accent)] text-white" : "bg-white/[0.08] text-white hover:bg-white/[0.14]"
        )}
      >
        {playing ? <Pause className="size-4" aria-hidden /> : <Play className="size-4 translate-x-px" aria-hidden />}
      </button>
    </>
  );
}

/** The one thing that should happen next in this project, with its button. */
function NextStep({ data, pending, mutate, inviteFailed, onQuickRelease }: {
  data: Detail; pending: boolean; mutate: ActionHandler; inviteFailed: boolean; onQuickRelease: (releaseId: string) => void;
}) {
  const { project, files, reviews } = data;
  const [comment, setComment] = useState("");
  const [askChanges, setAskChanges] = useState(false);
  const approved = files.find((file) => file.id === project.approvedId);
  const proposed = project.status === "in_review" ? files.find((file) => file.id === project.proposedId) : undefined;
  const lastChanges = reviews.find((review) => review.decision === "changes");
  const partner = project.role === "partner";

  let tone = "neutral";
  let title = "";
  let text: ReactNode = null;
  let action: ReactNode = null;
  let media: ProjectFile | undefined;

  if (project.internal && !CLOSED.includes(project.status) && project.status !== "master_approved") {
    title = "Внутренний проект";
    text = "Загружайте файлы и отмечайте этапы работы здесь. Клиенту проект недоступен.";
  } else switch (project.status) {
    case "awaiting_confirmation":
      title = partner ? "Ждём клиента" : "Проект ждёт подтверждения";
      text = partner ? "Клиенту ушло приглашение на почту. Проект откроется, когда он его примет." : "Примите приглашение из письма.";
      if (partner) {
        action = (
          <button type="button" disabled={pending} onClick={() => void mutate({ action: "invite_again" }, "Приглашение отправлено ещё раз.")} className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-white/[0.08] px-4 text-sm font-semibold text-white hover:bg-white/[0.14] disabled:opacity-50">
            <Send className="size-4" aria-hidden /> Отправить ещё раз
          </button>
        );
        if (inviteFailed) text = <>Письмо с приглашением не доставлено. Проверьте почту клиента или отправьте ещё раз.</>;
      }
      break;
    case "awaiting_sources":
      title = partner ? "Ждём исходники" : "Загрузите исходники";
      text = partner ? "Клиент загружает дорожки и референсы. Когда всё будет, начните работу." : "Добавьте дорожки, биты и референсы справа в «Файлах» — партнёр получит уведомление.";
      if (partner) action = (
        <button type="button" disabled={pending} onClick={() => void mutate({ action: "status", status: "in_progress" }, "Работа началась.")} className="inline-flex min-h-10 items-center gap-2 rounded-full bg-[var(--ux-accent)] px-4 text-sm font-semibold text-white hover:brightness-110 disabled:opacity-50">
          Начать работу
        </button>
      );
      break;
    case "in_progress":
    case "changes_requested":
      tone = project.status === "changes_requested" ? "warn" : "neutral";
      title = project.status === "changes_requested" ? "Клиент попросил правки" : partner ? "Трек в работе" : "Партнёр работает над треком";
      text = project.status === "changes_requested" && lastChanges?.comment
        ? <span className="block rounded-xl bg-black/20 px-3 py-2 italic text-white/80">«{lastChanges.comment}»</span>
        : partner
          ? "Загрузите версию в WAV или FLAC и нажмите «Предложить как мастер» — клиент сможет её утвердить."
          : "Новые версии появятся справа. Когда партнёр предложит мастер, вы сможете его утвердить здесь.";
      break;
    case "in_review":
      tone = "accent";
      media = proposed;
      title = partner ? "Мастер у клиента на согласовании" : "Партнёр прислал мастер — послушайте";
      text = partner ? "Клиент получил уведомление. Как только он ответит, вы увидите решение здесь." : "Утвердите версию, если всё нравится, или напишите, что поправить.";
      if (!partner && proposed) action = askChanges ? (
        <form className="w-full space-y-2" onSubmit={(event: FormEvent) => {
          event.preventDefault();
          if (!comment.trim()) return;
          void mutate({ action: "review", fileId: proposed.id, decision: "changes", comment: comment.trim() }, "Правки отправлены партнёру.")
            .then((ok) => ok && (setAskChanges(false), setComment("")));
        }}>
          <Textarea value={comment} onChange={(event) => setComment(event.target.value)} maxLength={2500} rows={3} required autoFocus placeholder="Что поправить? Например: «вокал громче в припеве»" className={inputClass} />
          <div className="flex gap-2">
            <button type="submit" disabled={pending || !comment.trim()} className="inline-flex min-h-10 items-center rounded-full bg-[#7b61ff] px-4 text-sm font-semibold text-white disabled:opacity-50">Отправить правки</button>
            <button type="button" onClick={() => setAskChanges(false)} className="inline-flex min-h-10 items-center rounded-xl px-3 text-sm text-white/65 hover:text-white">Отмена</button>
          </div>
        </form>
      ) : (
        <>
          <button type="button" disabled={pending} onClick={() => {
            if (window.confirm(`Утвердить «${fileName(proposed)}» как финальный мастер?`)) {
              void mutate({ action: "review", fileId: proposed.id, decision: "approve", comment: "" }, "Мастер утверждён.");
            }
          }} className="inline-flex min-h-10 items-center gap-2 rounded-full bg-[var(--ux-accent)] px-4 text-sm font-semibold text-white hover:brightness-110 disabled:opacity-50">
            <Check className="size-4" aria-hidden /> Утвердить мастер
          </button>
          <button type="button" onClick={() => setAskChanges(true)} className="inline-flex min-h-10 items-center rounded-xl bg-white/[0.08] px-4 text-sm font-semibold text-white hover:bg-white/[0.14]">
            Нужны правки
          </button>
        </>
      );
      break;
    case "master_approved":
    case "completed": {
      tone = "success";
      media = approved;
      title = project.status === "completed" ? "Проект завершён" : "Финальный мастер утверждён";
      const label = project.labelRelease;
      const offerOpen = Boolean(label && !label.answer);
      const labelAccepted = label?.answer === "accepted";
      const button = "inline-flex min-h-10 items-center gap-2 rounded-xl px-4 text-sm font-semibold disabled:opacity-50";
      const primary = `${button} bg-[var(--ux-accent)] text-white hover:brightness-110`;
      const secondary = `${button} bg-white/[0.08] text-white hover:bg-white/[0.14]`;
      if (partner) {
        text = project.releaseId ? "Клиент согласился: черновик релиза с мастером на вашем лейбле. Заполните данные и отправьте."
          : offerOpen ? "Вы предложили выпустить трек на своём лейбле — ждём ответа клиента."
          : label?.answer === "declined" ? "Клиент решил выпустить трек сам."
          : "Клиент может выпустить трек сам — мастер уже лежит у него в черновиках. Или предложите выпуск на своём лейбле.";
        action = (
          <>
            {project.releaseId ? (
              <button type="button" onClick={() => onQuickRelease(project.releaseId!)} className={primary}>
                <Rocket className="size-4" aria-hidden /> Быстрый выпуск
              </button>
            ) : !offerOpen && !labelAccepted ? (
              <button type="button" disabled={pending} onClick={() => {
                if (window.confirm("Предложить клиенту выпустить трек на вашем лейбле? Если он согласится, релиз и доход от него будут на вашем аккаунте — договоритесь с артистом о доле.")) {
                  void mutate({ action: "label_offer" }, "Предложение отправлено клиенту.");
                }
              }} className={secondary}>
                <Disc3 className="size-4" aria-hidden /> Выпустить на моём лейбле
              </button>
            ) : null}
            {project.status === "master_approved" ? (
              <button type="button" disabled={pending} onClick={() => void mutate({ action: "status", status: "completed" }, "Проект завершён.")} className={secondary}>
                Завершить проект
              </button>
            ) : null}
          </>
        );
      } else if (offerOpen) {
        title = "Студия предлагает выпустить трек";
        text = "Студия оформит релиз на своём лейбле: вам ничего заполнять не нужно, но релиз и доход от него будут на аккаунте студии. Договоритесь о своей доле до согласия.";
        action = (
          <>
            <button type="button" disabled={pending} onClick={() => void mutate({ action: "label_answer", accept: true }, "Студия выпустит трек.")} className={primary}>
              <Check className="size-4" aria-hidden /> Согласиться
            </button>
            <button type="button" disabled={pending} onClick={() => void mutate({ action: "label_answer", accept: false }, "Вы выпустите трек сами.")} className={secondary}>
              Выпущу сам
            </button>
          </>
        );
      } else if (labelAccepted) {
        text = "Трек выпускает студия на своём лейбле.";
      } else {
        text = project.releaseId ? "Мастер уже в ваших черновиках. Заполните пару полей — и трек уйдёт на проверку." : "Выпустите трек: мастер сразу окажется в релизе, останется пара полей.";
        if (project.releaseId) action = (
          <>
            <button type="button" onClick={() => onQuickRelease(project.releaseId!)} className={primary}>
              <Rocket className="size-4" aria-hidden /> Быстрый выпуск
            </button>
            <Link href={`/dashboard/releases/${project.releaseId}/edit`} className={secondary}>Полный мастер релиза</Link>
          </>
        );
        else if (approved) action = (
          <button type="button" disabled={pending} onClick={() => void mutate({ action: "release" }, "Черновик релиза создан.")} className={primary}>
            {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Rocket className="size-4" aria-hidden />} Выпустить трек
          </button>
        );
      }
      break;
    }
    case "cancelled":
      title = "Проект отменён";
      text = "Файлы и переписка остаются доступны для чтения.";
      break;
  }

  const toneClass = {
    neutral: "border-white/[0.08] bg-white/[0.04]",
    warn: "border-white/10 bg-white/[0.05]",
    accent: "border-[color-mix(in_srgb,var(--ux-accent)_45%,transparent)] bg-[color-mix(in_srgb,var(--ux-accent)_10%,transparent)]",
    success: "border-white/10 bg-white/[0.05]"
  }[tone];

  return (
    <section aria-label="Следующий шаг" className={cn("rounded-[24px] border p-5 sm:p-6", toneClass)}>
      <h2 className="text-lg font-semibold text-white">{title}</h2>
      {text ? <div className="mt-1.5 max-w-2xl text-sm leading-relaxed text-white/65">{text}</div> : null}
      {media ? (
        <div className="mt-4 flex items-center gap-3 rounded-2xl bg-black/20 p-2.5 pr-4">
          <AudioToggle src={`${filePath(project.id, media.id)}?inline=1`} label={fileName(media)} />
          <span className="min-w-0 flex-1 truncate text-sm font-medium text-white">{fileName(media)}</span>
          <a href={filePath(project.id, media.id)} className="shrink-0 text-white/55 hover:text-white" aria-label={`Скачать «${fileName(media)}»`}><Download className="size-4" aria-hidden /></a>
        </div>
      ) : null}
      {action ? <div className="mt-4 flex flex-wrap gap-2">{action}</div> : null}
    </section>
  );
}

function Chat({ data, pending, loadingOlder, loadOlder, mutate, refresh }: {
  data: Detail; pending: boolean; loadingOlder: boolean; loadOlder: () => void; mutate: ActionHandler; refresh: () => void;
}) {
  const canSend = !data.project.internal && !["awaiting_confirmation", ...CLOSED].includes(data.project.status);
  const names = new Map(data.files.map((file) => [file.id, fileName(file)]));
  const [body, setBody] = useState("");
  const [attach, setAttach] = useState<string[]>([]);
  const [picking, setPicking] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const count = data.messages.length;
  // Keep the newest message in view inside the chat box only: the page itself must not jump.
  useEffect(() => {
    const box = scroller.current;
    if (box) box.scrollTop = box.scrollHeight;
  }, [count]);

  async function send(event: FormEvent) {
    event.preventDefault();
    if (!body.trim() && !attach.length) return;
    if (await mutate({ action: "message", body: body.trim(), attachmentIds: attach }, "Отправлено.")) {
      setBody("");
      setAttach([]);
      setPicking(false);
    }
  }

  return (
    <Panel className="flex min-h-[420px] flex-col">
      <header className="flex items-center justify-between gap-3 border-b border-white/[0.07] px-5 py-3.5">
        <h2 className="text-[15px] font-semibold text-white">{data.project.internal ? "История переписки" : "Переписка"}</h2>
        <button type="button" disabled={pending || loadingOlder} onClick={refresh} className="grid size-8 place-items-center rounded-full text-white/50 hover:bg-white/[0.08] hover:text-white" aria-label="Обновить переписку">
          <RefreshCw className={cn("size-4", pending && "animate-spin")} aria-hidden />
        </button>
      </header>
      <div ref={scroller} className="max-h-[60vh] flex-1 space-y-3 overflow-y-auto px-4 py-4 sm:px-5 lg:max-h-[560px]">
        {data.nextCursor ? (
          <button type="button" disabled={loadingOlder} onClick={loadOlder} className="mx-auto flex items-center gap-1.5 rounded-full bg-white/[0.06] px-3 py-1 text-xs text-white/65 hover:bg-white/[0.1]">
            <ChevronUp className="size-3.5" aria-hidden /> {loadingOlder ? "Загружаем…" : "Раньше"}
          </button>
        ) : null}
        {count ? (
          <ol className="space-y-2.5" aria-label="Сообщения">
            {data.messages.map((message) => {
              const mine = message.author === data.project.role;
              return (
                <li key={message.id} className={cn("flex", mine ? "justify-end" : "justify-start")}>
                  <div className={cn(
                    "max-w-[85%] rounded-2xl px-3.5 py-2.5",
                    mine ? "rounded-br-md bg-[var(--ux-accent)] text-white" : "rounded-bl-md bg-white/[0.07] text-white"
                  )}>
                    {!mine ? <p className="mb-0.5 text-[11px] font-semibold text-white/55">{otherSide[data.project.role]}</p> : null}
                    {message.body ? <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">{message.body}</p> : null}
                    {message.attachmentIds.length ? (
                      <ul className="mt-1.5 space-y-1">
                        {message.attachmentIds.map((id) => (
                          <li key={id}>
                            <a href={filePath(data.project.id, id)} className="inline-flex max-w-full items-center gap-1.5 rounded-lg bg-black/20 px-2 py-1 text-xs hover:bg-black/30">
                              <Paperclip className="size-3.5 shrink-0" aria-hidden /> <span className="truncate">{names.get(id) ?? "Вложение"}</span>
                            </a>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                    <time dateTime={message.createdAt} className={cn("mt-1 block text-right text-[10px]", mine ? "text-white/70" : "text-white/40")}>
                      {timeFormat.format(new Date(message.createdAt))}
                    </time>
                  </div>
                </li>
              );
            })}
          </ol>
        ) : (
          <div className="grid h-full min-h-[200px] place-items-center text-center text-sm text-white/45">
            {canSend ? "Напишите первое сообщение — обсудите задачу и сроки." : "Сообщений нет."}
          </div>
        )}
      </div>
      {canSend ? (
        <form onSubmit={(event) => void send(event)} className="border-t border-white/[0.07] p-3">
          {picking && data.files.length ? (
            <div className="mb-2 flex flex-wrap gap-1.5" role="group" aria-label="Прикрепить файлы проекта">
              {data.files.slice(0, 12).map((file) => {
                const on = attach.includes(file.id);
                return (
                  <button
                    key={file.id}
                    type="button"
                    aria-pressed={on}
                    disabled={!on && attach.length >= 6}
                    onClick={() => setAttach(on ? attach.filter((id) => id !== file.id) : [...attach, file.id])}
                    className={cn("max-w-[220px] truncate rounded-full px-2.5 py-1 text-xs transition disabled:opacity-40", on ? "bg-white text-[#12131b]" : "bg-white/[0.07] text-white/75 hover:bg-white/[0.12]")}
                  >
                    {fileName(file)}
                  </button>
                );
              })}
            </div>
          ) : null}
          <div className="flex items-end gap-2">
            {data.files.length ? (
              <button type="button" onClick={() => setPicking(!picking)} aria-pressed={picking} className={cn("relative grid size-10 shrink-0 place-items-center rounded-xl transition", picking ? "bg-white/[0.12] text-white" : "text-white/55 hover:bg-white/[0.08] hover:text-white")} aria-label="Прикрепить файл проекта">
                <Paperclip className="size-4" aria-hidden />
                {attach.length ? <span className="absolute -right-0.5 -top-0.5 grid size-4 place-items-center rounded-full bg-[var(--ux-accent)] text-[10px] font-semibold text-white">{attach.length}</span> : null}
              </button>
            ) : null}
            <Textarea
              value={body}
              onChange={(event) => setBody(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) void send(event);
              }}
              maxLength={4000}
              rows={1}
              aria-label="Новое сообщение"
              placeholder="Сообщение"
              className={cn(inputClass, "max-h-40 min-h-10 flex-1 resize-none py-2.5")}
            />
            <button type="submit" disabled={pending || (!body.trim() && !attach.length)} className="grid size-10 shrink-0 place-items-center rounded-xl bg-[var(--ux-accent)] text-white transition hover:brightness-110 disabled:opacity-40" aria-label="Отправить">
              <Send className="size-4" aria-hidden />
            </button>
          </div>
        </form>
      ) : null}
    </Panel>
  );
}

function FileRow({ project, file, pending, mutate, latest = false }: {
  project: Project; file: ProjectFile; pending: boolean; mutate: ActionHandler; latest?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const path = filePath(project.id, file.id);
  const approved = file.id === project.approvedId;
  const proposed = project.status === "in_review" && file.id === project.proposedId;
  const canPropose = !project.internal && project.role === "partner" && file.kind !== "source" && file.kind !== "reference"
    && ["awaiting_sources", "in_progress", "in_review", "changes_requested", "master_approved"].includes(project.status)
    && /\.(wav|flac)$/iu.test(file.name) && !proposed && !approved;
  const canRename = !["awaiting_confirmation", ...CLOSED].includes(project.status) && (project.role === "partner" || project.role === file.author);
  const Icon = isAudio(file) ? FileAudio : FileText;

  return (
    <li className="group rounded-2xl p-2 transition hover:bg-white/[0.03]">
      <div className="flex items-center gap-3">
        {isAudio(file) ? <AudioToggle src={`${path}?inline=1`} label={fileName(file)} /> : (
          <span className="grid size-9 shrink-0 place-items-center rounded-full bg-white/[0.05] text-white/55"><Icon className="size-4" aria-hidden /></span>
        )}
        <div className="min-w-0 flex-1">
          {editing ? (
            <form className="flex gap-1.5" onSubmit={(event) => {
              event.preventDefault();
              const label = field(new FormData(event.currentTarget), "label");
              if (label) void mutate({ action: "rename_file", fileId: file.id, label }, "Название сохранено.").then((ok) => ok && setEditing(false));
            }}>
              <Input name="label" required maxLength={120} autoFocus defaultValue={fileName(file)} aria-label="Название" className={cn(inputClass, "h-8 text-sm")} />
              <button type="submit" disabled={pending} className="grid size-8 shrink-0 place-items-center rounded-lg bg-white text-[#12131b]" aria-label="Сохранить"><Check className="size-4" aria-hidden /></button>
              <button type="button" onClick={() => setEditing(false)} className="grid size-8 shrink-0 place-items-center rounded-lg text-white/55 hover:bg-white/[0.08]" aria-label="Отмена"><X className="size-4" aria-hidden /></button>
            </form>
          ) : (
            <p className="flex min-w-0 items-center gap-2">
              <span className="truncate text-sm font-medium text-white">{fileName(file)}</span>
              {approved ? <span className="shrink-0 rounded-full bg-emerald-400/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-200">Мастер</span> : null}
              {proposed ? <span className="shrink-0 rounded-full bg-[color-mix(in_srgb,var(--ux-accent)_28%,transparent)] px-2 py-0.5 text-[10px] font-semibold text-white">На согласовании</span> : null}
            </p>
          )}
          <p className="mt-0.5 truncate text-[11px] text-white/45">
            {kindLabels[file.kind]} · {sizeFormat.format(file.sizeBytes / 1024 / 1024)} МБ · {file.author === project.role ? "вы" : otherSide[project.role].toLowerCase()} · {timeFormat.format(new Date(file.createdAt))}
          </p>
        </div>
        {!editing ? (
          <div className="flex shrink-0 items-center">
            {canRename ? (
              <button type="button" onClick={() => setEditing(true)} className="grid size-8 place-items-center rounded-lg text-white/40 opacity-100 hover:bg-white/[0.08] hover:text-white sm:opacity-0 sm:group-hover:opacity-100 sm:focus:opacity-100" aria-label={`Переименовать «${fileName(file)}»`}>
                <Pencil className="size-3.5" aria-hidden />
              </button>
            ) : null}
            <a href={path} className="grid size-8 place-items-center rounded-lg text-white/55 hover:bg-white/[0.08] hover:text-white" aria-label={`Скачать «${fileName(file)}»`}>
              <Download className="size-4" aria-hidden />
            </a>
          </div>
        ) : null}
      </div>
      {file.comment ? <p className="ml-12 mt-1 whitespace-pre-wrap break-words text-xs text-white/60">{file.comment}</p> : null}
      {canPropose ? (
        <button type="button" disabled={pending} onClick={() => void mutate({ action: "propose", fileId: file.id }, "Мастер отправлен клиенту.")} className={cn(
          "ml-12 mt-1.5 inline-flex items-center gap-1.5 rounded-lg bg-white/[0.07] px-2.5 py-1 text-xs font-semibold text-white hover:bg-white/[0.12] disabled:opacity-50",
          !latest && "sm:hidden sm:group-hover:inline-flex sm:group-focus-within:inline-flex"
        )}>
          <Sparkles className="size-3.5" aria-hidden /> Предложить как мастер
        </button>
      ) : null}
    </li>
  );
}

function Files({ data, pending, mutate, prepare, finish, onUploaded }: {
  data: Detail; pending: boolean; mutate: ActionHandler;
  prepare: (input: ProjectUploadSpec, signal: AbortSignal) => Promise<{ fileId: string; url: string; headers: Record<string, string> }>;
  finish: (fileId: string) => Promise<unknown>;
  onUploaded: () => void;
}) {
  const { project, files, reviews } = data;
  const inVersions = (file: ProjectFile) => file.kind === "version" || (file.kind === "result" && isAudio(file));
  const versions = files.filter(inVersions);
  const materials = files.filter((file) => !inVersions(file));
  const [view, setView] = useState<"versions" | "materials">(versions.length || !materials.length ? "versions" : "materials");
  const list = view === "versions" ? versions : materials;
  const canUpload = !["awaiting_confirmation", ...CLOSED].includes(project.status);
  const names = new Map(files.map((file) => [file.id, fileName(file)]));

  return (
    <Panel>
      <header className="flex items-center justify-between gap-3 border-b border-white/[0.07] px-5 py-3">
        <h2 className="text-[15px] font-semibold text-white">Файлы</h2>
        <div role="tablist" aria-label="Файлы" className="flex rounded-full bg-white/[0.05] p-0.5 text-xs">
          {([["versions", "Версии", versions.length], ["materials", "Материалы", materials.length]] as const).map(([id, label, total]) => (
            <button key={id} role="tab" type="button" aria-selected={view === id} onClick={() => setView(id)} className={cn("rounded-full px-3 py-1.5 font-medium transition", view === id ? "bg-white text-[#12131b]" : "text-white/65 hover:text-white")}>
              {label}{total ? ` · ${total}` : ""}
            </button>
          ))}
        </div>
      </header>
      <div className="space-y-3 p-3">
        {list.length ? (
          <ul className="space-y-0.5">
            {list.map((file, index) => <FileRow key={file.id} project={project} file={file} pending={pending} mutate={mutate} latest={index === 0} />)}
          </ul>
        ) : (
          <p className="px-2 py-6 text-center text-sm text-white/45">
            {view === "versions" ? "Здесь будут Demo, Mix и Master — каждая версия сохраняется." : "Дорожки, биты, референсы и другие материалы."}
          </p>
        )}
        {canUpload && data.storageReady !== false ? (
          <PartnerProjectUpload key={view} prepare={prepare} finish={finish} onComplete={onUploaded} versionOnly={view === "versions"} />
        ) : canUpload ? (
          <p className="rounded-xl bg-white/[0.04] px-3 py-2.5 text-sm leading-5 text-white/60">
            {project.role === "partner"
              ? <>Файлы клиенту удобнее отправлять через бота: в <Link href="/dashboard/partner/connect" className="font-semibold text-white underline underline-offset-4">«Чатах с клиентами»</Link> они приходят ему прямо в Telegram или VK, с кнопкой «Подтвердить». Здесь можно отправить ссылку на файл в переписке.</>
              : "Партнёр пришлёт файлы ссылкой в переписке этого проекта."}
          </p>
        ) : null}
        {view === "versions" && reviews.length ? (
          <details className="px-2 pb-1">
            <summary className="cursor-pointer list-none text-xs font-medium text-white/45 hover:text-white/70">История согласования · {reviews.length}</summary>
            <ol className="mt-3 space-y-2.5 border-l border-white/10 pl-4">
              {reviews.map((entry) => (
                <li key={entry.id} className="text-xs text-white/70">
                  <p><span className="font-semibold text-white">{decisionLabels[entry.decision]}</span> · {names.get(entry.fileId) ?? "версия"}</p>
                  <p className="text-white/40">{entry.author === project.role ? "вы" : otherSide[project.role].toLowerCase()} · {timeFormat.format(new Date(entry.createdAt))}</p>
                  {entry.comment ? <p className="mt-0.5 whitespace-pre-wrap break-words text-white/70">{entry.comment}</p> : null}
                </li>
              ))}
            </ol>
          </details>
        ) : null}
      </div>
    </Panel>
  );
}

function sortMessages(messages: Message[]) {
  return [...messages].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
}

export function PartnerProjectDetail({ id, initialTab, inviteFailed }: { id: string; initialTab?: string; inviteFailed?: boolean }) {
  const endpoint = `${collectionUrl}/${id}`;
  // On a phone the chat and the files share the screen by tabs; old links with ?tab= still land on the right one.
  const [mobileTab, setMobileTab] = useState<"chat" | "files">(initialTab === "files" || initialTab === "versions" ? "files" : "chat");
  const [data, setData] = useState<Detail | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [pending, setPending] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [notice, setNotice] = useToast();
  const [quickRelease, setQuickRelease] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showInviteError, setShowInviteError] = useState(Boolean(inviteFailed));
  const busy = useRef(false);
  const loadedOlder = useRef(false);

  const refresh = useCallback((signal?: AbortSignal) => projectFetch<Detail>(endpoint, undefined, signal).then((result) => {
    if (signal?.aborted) return;
    setData((previous) => {
      const fresh = new Map(result.messages.map((message) => [message.id, message]));
      if (previous?.project.id === result.project.id) {
        for (const message of previous.messages) if (!fresh.has(message.id)) fresh.set(message.id, message);
      }
      return {
        ...result,
        messages: sortMessages([...fresh.values()]),
        nextCursor: loadedOlder.current && previous ? previous.nextCursor : result.nextCursor
      };
    });
  }), [endpoint]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    void refresh(controller.signal).then(
      () => { if (!controller.signal.aborted) setLoading(false); },
      (failure: unknown) => {
        if (controller.signal.aborted) return;
        setError(failure instanceof Error ? failure.message : "Не удалось загрузить проект.");
        setLoading(false);
      }
    );
    return () => controller.abort();
  }, [refresh, attempt]);

  async function mutate(input: ProjectAction, message: string) {
    if (busy.current) return false;
    busy.current = true;
    setPending(true);
    setError(null);
    try {
      const outcome = await projectFetch<{ ok: boolean; releaseId?: string | null; invitationSent?: boolean }>(endpoint, input);
      // Right after the master is approved (or the studio's offer accepted) the short release form opens.
      if (outcome.releaseId && (input.action === "release" || (input.action === "review" && input.decision === "approve"))) setQuickRelease(outcome.releaseId);
      if (input.action === "invite_again") setShowInviteError(outcome.invitationSent === false);
      if (input.action !== "invite_again" || outcome.invitationSent !== false) setNotice(message);
      try {
        await refresh();
      } catch {
        setError("Изменения сохранены. Обновите страницу, чтобы увидеть последние данные.");
      }
      return true;
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Не удалось обновить проект.");
      return false;
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  async function loadOlder() {
    if (!data?.nextCursor || loadingOlder) return;
    setLoadingOlder(true);
    setError(null);
    try {
      const older = await projectFetch<Detail>(`${endpoint}?before=${encodeURIComponent(data.nextCursor)}`);
      loadedOlder.current = true;
      setData((current) => current && {
        ...current,
        messages: sortMessages([...new Map([...older.messages, ...current.messages].map((message) => [message.id, message])).values()]),
        nextCursor: older.nextCursor
      });
    } catch {
      setError("Не удалось загрузить предыдущие сообщения.");
    } finally {
      setLoadingOlder(false);
    }
  }

  const prepareUpload = (input: ProjectUploadSpec, signal: AbortSignal) =>
    projectFetch<{ fileId: string; url: string; headers: Record<string, string> }>(endpoint, input, signal);
  const finishUpload = (fileId: string) => projectFetch(endpoint, { action: "finish_upload", fileId });
  const reload = () => setAttempt((count) => count + 1);

  if (!data) return (
    <div className="space-y-4">
      <BackLink />
      <ErrorLine error={error} />
      {loading ? (
        <div aria-busy="true" className="space-y-3">
          <div className="h-10 w-2/3 animate-pulse rounded-xl bg-white/[0.05]" />
          <div className="h-36 animate-pulse rounded-[24px] bg-white/[0.04]" />
        </div>
      ) : (
        <button type="button" onClick={reload} className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-white/[0.07] px-4 text-sm text-white hover:bg-white/[0.12]">
          <RefreshCw className="size-4" aria-hidden /> Повторить
        </button>
      )}
    </div>
  );

  const { project } = data;
  const showChat = !project.internal || data.messages.length > 0;
  const extraStatuses = project.role === "partner"
    ? projectTransitions(project.status, project.internal).filter((status) => STATUS_ACTION[status] && !(!project.internal && status === "in_progress" && project.status === "awaiting_sources") && !(status === "completed" && project.status === "master_approved"))
    : [];

  return (
    <div className="space-y-4">
      <BackLink />
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="break-words font-display text-[28px] font-semibold leading-tight tracking-[-0.03em] text-white sm:text-[34px]">{project.title}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-white/55">
            <StatusPill status={project.status} />
            {project.serviceTitle ? <span>{project.serviceTitle}</span> : null}
            {project.deadline ? <span className="inline-flex items-center gap-1"><Calendar className="size-3.5" aria-hidden /> до {dayFormat.format(new Date(project.deadline))}</span> : null}
          </div>
          {project.description ? <p className="mt-3 max-w-2xl whitespace-pre-wrap break-words text-sm leading-relaxed text-white/65">{project.description}</p> : null}
        </div>
        {extraStatuses.length ? (
          <details className="relative">
            <summary className="grid size-10 cursor-pointer list-none place-items-center rounded-xl bg-white/[0.06] text-white/70 hover:bg-white/[0.1] hover:text-white" aria-label="Ещё действия">
              <MoreHorizontal className="size-4" aria-hidden />
            </summary>
            <div className="absolute right-0 z-20 mt-2 w-56 rounded-2xl border border-white/10 bg-[#1a1b24] p-1.5 shadow-2xl">
              {extraStatuses.map((status) => (
                <button
                  key={status}
                  type="button"
                  disabled={pending}
                  onClick={(event) => {
                    if (status === "cancelled" && !window.confirm("Отменить проект? Переписка и файлы останутся.")) return;
                    (event.currentTarget.closest("details") as HTMLDetailsElement | null)?.removeAttribute("open");
                    void mutate({ action: "status", status }, `Статус: ${PROJECT_STATUS_LABELS[status].toLowerCase()}.`);
                  }}
                  className={cn("flex w-full rounded-xl px-3 py-2 text-left text-sm hover:bg-white/[0.07]", status === "cancelled" ? "text-rose-300" : "text-white")}
                >
                  {STATUS_ACTION[status]}
                </button>
              ))}
            </div>
          </details>
        ) : null}
      </header>

      <ErrorLine error={error} />
      <NextStep data={data} pending={pending} mutate={mutate} inviteFailed={showInviteError} onQuickRelease={setQuickRelease} />
      {quickRelease ? (
        <QuickReleaseDialog releaseId={quickRelease} onClose={() => setQuickRelease(null)}
          intro={data.project.role === "partner" ? "Релиз на вашем лейбле: мастер уже внутри, заполните пару полей." : "Мастер утверждён и уже в релизе. Пара полей — и трек уходит на проверку."} />
      ) : null}

      {showChat && <div role="tablist" aria-label="Разделы проекта" className="flex rounded-full bg-white/[0.05] p-1 lg:hidden">
        {([["chat", "Переписка"], ["files", "Файлы"]] as const).map(([value, label]) => (
          <button key={value} role="tab" type="button" aria-selected={mobileTab === value} onClick={() => setMobileTab(value)} className={cn("flex-1 rounded-full py-2 text-sm font-medium transition", mobileTab === value ? "bg-white text-[#12131b]" : "text-white/65")}>
            {label}
          </button>
        ))}
      </div>}

      <div className={cn("grid gap-4", showChat && "lg:grid-cols-[minmax(0,1.4fr)_minmax(320px,1fr)] lg:items-start")}>
        {showChat && <div className={cn(mobileTab !== "chat" && "hidden lg:block")}>
          <Chat data={data} pending={pending || loading} loadingOlder={loadingOlder} loadOlder={() => void loadOlder()} mutate={mutate} refresh={reload} />
        </div>}
        <div className={cn(showChat && mobileTab !== "files" && "hidden lg:block")}>
          <Files data={data} pending={pending} mutate={mutate} prepare={prepareUpload} finish={finishUpload} onUploaded={() => {
            setNotice("Файл загружен.");
            reload();
          }} />
        </div>
      </div>
      <Toast notice={notice} />
    </div>
  );
}

function BackLink() {
  return (
    <Link href={dashboardPath} className="inline-flex items-center gap-1.5 text-sm font-medium text-white/55 hover:text-white">
      <ArrowLeft className="size-4" aria-hidden /> Проекты
    </Link>
  );
}
