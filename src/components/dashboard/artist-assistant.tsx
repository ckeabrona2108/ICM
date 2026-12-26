"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowUp, Headset, Loader2, X } from "lucide-react";

import { IceCharacter } from "@/components/dashboard/ice-character";
import { ASSISTANT_DAILY_LIMIT, ASSISTANT_MAX_PROMPT_CHARS } from "@/lib/artist-assistant-shared";
import { ReleaseCover, ReleaseCoversProvider } from "@/components/releases/release-covers";
import type { AssistantSignal } from "@/lib/assistant-signals";
import { cn } from "@/lib/utils";

type AssistantMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
};

type AssistantState = {
  hasAccess: boolean;
  messages: AssistantMessage[];
  usedToday: number;
  dailyLimit: number;
  available: boolean;
  signals: AssistantSignal[];
};

type QuickAction = { label: string; prompt: string };

const CHAT_ACTIONS: QuickAction[] = [
  { label: "Когда ставить дату", prompt: "Сколько времени занимает модерация и когда ставить дату релиза?" },
  { label: "Пост про релиз", prompt: "Напиши пост для VK и Telegram про мой последний релиз." }
];

const TRACK_ACTIONS: QuickAction[] = [
  { label: "Проверить релиз", prompt: "Проверь мой последний релиз перед модерацией: название, участники, Explicit, дата." },
  { label: "Проверить текст", prompt: "Проверь текст моего последнего трека: опечатки, мат и нужна ли пометка Explicit." }
];

function QuickActions({ actions, disabled, onAsk }: { actions: QuickAction[]; disabled: boolean; onAsk: (prompt: string) => void }) {
  return (
    <div className="mt-2.5 flex flex-wrap gap-1.5">
      {actions.map((action) => (
        <button
          key={action.label}
          type="button"
          disabled={disabled}
          onClick={() => onAsk(action.prompt)}
          className="h-9 rounded-lg bg-white/[0.06] px-3 text-[13px] font-medium text-white/85 transition-[transform,background-color] hover:bg-white/[0.1] active:scale-[0.97] disabled:opacity-50"
        >
          {action.label}
        </button>
      ))}
    </div>
  );
}

/** Renders /guides/... links in a reply as links; everything else stays plain text. */
function MessageText({ text }: { text: string }) {
  const parts = text.split(/(\/guides\/[a-z0-9-]+)/giu);
  return (
    <>
      {parts.map((part, index) =>
        /^\/guides\/[a-z0-9-]+$/iu.test(part) ? (
          <Link key={index} href={part} className="text-[#c4b5fd] underline underline-offset-2 hover:text-white">
            гайд
          </Link>
        ) : (
          <React.Fragment key={index}>{part}</React.Fragment>
        )
      )}
    </>
  );
}

export function ArtistAssistant({ defaultOpen = false }: { defaultOpen?: boolean }) {
  const [open, setOpen] = React.useState(defaultOpen);
  const [state, setState] = React.useState<AssistantState | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [sending, setSending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [draft, setDraft] = React.useState("");
  const [tab, setTab] = React.useState<"chat" | "tracks">("chat");
  const inWizard = /^\/dashboard\/releases\/(new|[^/]+\/edit)/u.test(usePathname() ?? "");
  const listRef = React.useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    if (!open || state || loading) return;
    setLoading(true);
    fetch("/api/assistant", { cache: "no-store" })
      .then(async (response) => {
        const payload = (await response.json().catch(() => null)) as (AssistantState & { error?: string }) | null;
        if (!response.ok || !payload) throw new Error(payload?.error ?? "Не удалось загрузить помощника.");
        setState(payload);
      })
      .catch((loadError) => setError(loadError instanceof Error ? loadError.message : "Не удалось загрузить помощника."))
      .finally(() => setLoading(false));
  }, [open, state, loading]);

  React.useEffect(() => {
    listRef.current?.scrollTo({ top: tab === "chat" ? listRef.current.scrollHeight : 0 });
  }, [state?.messages.length, sending, open, tab]);

  React.useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  const dailyLimit = state?.dailyLimit || ASSISTANT_DAILY_LIMIT;
  const left = Math.max(0, dailyLimit - (state?.usedToday ?? 0));
  const canSend = Boolean(state?.available) && left > 0 && !sending;

  async function send(text: string) {
    const prompt = text.trim();
    if (!prompt || !canSend) return;
    setTab("chat");
    setSending(true);
    setError(null);
    const pending: AssistantMessage = { id: `pending-${Date.now()}`, role: "user", content: prompt, createdAt: new Date().toISOString() };
    setState((current) => (current ? { ...current, messages: [...current.messages, pending] } : current));
    setDraft("");
    try {
      const response = await fetch("/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt })
      });
      const payload = (await response.json().catch(() => null)) as
        | { question?: AssistantMessage; reply?: AssistantMessage; usedToday?: number; dailyLimit?: number; error?: string }
        | null;
      if (!response.ok || !payload?.reply || !payload.question) {
        setState((current) =>
          current
            ? {
                ...current,
                messages: current.messages.filter((message) => message.id !== pending.id),
                usedToday: payload?.usedToday ?? current.usedToday
              }
            : current
        );
        setDraft(prompt);
        throw new Error(payload?.error ?? "Помощник сейчас не ответил. Попробуйте ещё раз чуть позже.");
      }
      const { question, reply } = payload;
      setState((current) =>
        current
          ? {
              ...current,
              messages: [...current.messages.filter((message) => message.id !== pending.id), question, reply],
              usedToday: payload.usedToday ?? current.usedToday + 1,
              dailyLimit: payload.dailyLimit ?? current.dailyLimit
            }
          : current
      );
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : "Помощник сейчас не ответил.");
    } finally {
      setSending(false);
    }
  }

  const messages = state?.messages ?? [];
  const lastReplyId = [...messages].reverse().find((message) => message.role === "assistant")?.id;

  return (
    <>
      {!open ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Открыть помощника"
          className={cn(
            "fixed bottom-[calc(var(--dashboard-mobile-bottom-nav-height,0px)+env(safe-area-inset-bottom)+16px)] right-4 z-40 inline-flex h-12 items-center gap-2.5 rounded-2xl border border-white/[0.14] bg-[#1f1f20] px-0 text-[15px] max-sm:w-12 max-sm:justify-center sm:pl-2.5 sm:pr-4 font-medium text-white shadow-[0_16px_40px_-16px_rgba(0,0,0,0.9)] transition-colors hover:bg-[#272728] lg:right-6",
            // The wizard keeps «Далее» next to this corner, so there only the character stays.
            inWizard ? "w-12 justify-center sm:px-0 lg:bottom-6" : "lg:bottom-6"
          )}
        >
          <IceCharacter className="h-8 w-8" /> {inWizard ? null : <span className="max-sm:hidden">Айси</span>}
        </button>
      ) : null}

      <section
        aria-label="Помощник ICECREAMMUSIC"
        role="dialog"
        aria-hidden={!open}
        className={cn(
          "ios-no-zoom fixed z-[79] flex flex-col overflow-hidden border border-white/[0.12] bg-[#151516] shadow-[0_24px_80px_-20px_rgba(0,0,0,0.9)]",
          "inset-x-2 bottom-[calc(var(--dashboard-mobile-bottom-nav-height,0px)+env(safe-area-inset-bottom)+8px)] max-h-[min(520px,70dvh)] rounded-2xl sm:inset-x-auto sm:right-4 sm:w-[372px] lg:bottom-6 lg:right-6",
          "origin-bottom-right transition-[opacity,transform,visibility] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none",
          open ? "visible scale-100 opacity-100" : "invisible scale-95 opacity-0"
        )}
      >
        <header className="flex items-center gap-2.5 border-b border-white/[0.07] py-2.5 pl-3.5 pr-2">
          <IceCharacter mood={sending ? "think" : "calm"} className="h-8 w-8" />
          <div className="min-w-0 flex-1">
            <div className="text-[15px] font-semibold leading-tight text-white">Айси</div>
            <div className="text-[12px] text-white/55">{state ? `Осталось ${left} из ${dailyLimit} на сегодня` : "Помощник"}</div>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Закрыть помощника"
            className="grid h-9 w-9 place-items-center rounded-lg text-white/60 transition-colors hover:bg-white/[0.08] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        {state?.hasAccess ? (
          <div role="group" aria-label="Раздел помощника" className="flex gap-4 border-b border-white/[0.07] px-3.5">
            {([["chat", "Общение"], ["tracks", "Мои треки"]] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                aria-pressed={tab === key}
                onClick={() => setTab(key)}
                className={cn(
                  "-mb-px h-10 border-b-2 text-[13.5px] font-medium transition-colors",
                  tab === key ? "border-[#7b61ff] text-white" : "border-transparent text-white/60 hover:text-white"
                )}
              >
                {label}
              </button>
            ))}
          </div>
        ) : null}

        <div ref={listRef} className="min-h-[120px] flex-1 overflow-y-auto overscroll-contain px-3.5 py-3">
          {tab === "tracks" && state ? (
            <>
              {state && state.signals.length > 0 ? (
                <ReleaseCoversProvider>
                  <ul aria-label="Что нового у ваших релизов" className="mb-3 divide-y divide-white/[0.06]">
                    {state.signals.map((signal) => (
                      <li key={signal.id} className="flex items-center gap-2.5 py-2 first:pt-0">
                        <ReleaseCover id={signal.releaseId} track={signal.releaseTitle} title={signal.releaseTitle} className="size-10 shrink-0 rounded-lg" />
                        <Link href={signal.href} onClick={() => setOpen(false)} className="min-w-0 flex-1">
                          <span className="block truncate text-[13.5px] font-medium text-white">{signal.title}</span>
                          <span className="line-clamp-2 text-[12.5px] leading-[1.35] text-white/60">{signal.text}</span>
                        </Link>
                        <button
                          type="button"
                          disabled={!canSend}
                          onClick={() => void send(signal.prompt)}
                          className="h-8 shrink-0 rounded-lg border border-white/[0.12] px-2.5 text-[12.5px] font-medium text-white/80 transition-colors hover:border-white/25 hover:text-white disabled:opacity-45"
                        >
                          Совет
                        </button>
                      </li>
                    ))}
                  </ul>
                </ReleaseCoversProvider>
              ) : null}
              {state.signals.length === 0 ? <p className="text-[14px] leading-[1.5] text-white/70">Новостей по вашим релизам пока нет. Можно проверить последний релиз:</p> : null}
              <QuickActions actions={TRACK_ACTIONS} disabled={!canSend} onAsk={(prompt) => void send(prompt)} />
            </>
          ) : null}
          <div hidden={tab !== "chat"}>
          {loading ? (
            <div className="flex items-center gap-2 py-6 text-[14px] text-white/60">
              <Loader2 className="h-4 w-4 animate-spin" /> Загружаем
            </div>
          ) : null}

          {state && messages.length === 0 && !sending ? (
            <div className="py-1">
              <p className="text-[14px] leading-[1.5] text-white/80">Спросите о релизе, тексте, обложке или продвижении.</p>
              <QuickActions actions={CHAT_ACTIONS} disabled={!canSend} onAsk={(prompt) => void send(prompt)} />
            </div>
          ) : null}

          <div className="grid gap-3">
            {messages.map((message) =>
              message.role === "user" ? (
                <div
                  key={message.id}
                  className="ml-auto max-w-[86%] whitespace-pre-wrap rounded-xl bg-[#272728] px-3 py-2 text-[14px] leading-[1.45] text-white"
                >
                  {message.content}
                </div>
              ) : (
                <div key={message.id} className="flex items-start gap-2">
                  <IceCharacter mood={message.id === lastReplyId && !sending ? "happy" : "calm"} className="h-6 w-6" />
                  <div className="min-w-0 flex-1 whitespace-pre-wrap pt-0.5 text-[14px] leading-[1.5] text-white/90">
                    <MessageText text={message.content} />
                  </div>
                </div>
              )
            )}
            {sending ? (
              <div className="flex items-center gap-2 text-[14px] text-white/65" role="status">
                <IceCharacter mood="think" className="h-6 w-6" /> Думаю
              </div>
            ) : null}
          </div>
          </div>
        </div>

        {error ? <div role="alert" className="px-3.5 pb-2 text-[13px] text-rose-300">{error}</div> : null}
        {state && !state.available ? (
          <div className="px-3.5 pb-2 text-[13px] text-white/85">Помощник временно недоступен. Напишите команде.</div>
        ) : null}

        <form
          className="flex items-end gap-1.5 border-t border-white/[0.07] p-2.5"
          onSubmit={(event) => {
            event.preventDefault();
            void send(draft);
          }}
        >
          <textarea
            value={draft}
            aria-label="Вопрос помощнику"
            onChange={(event) => setDraft(event.target.value.slice(0, ASSISTANT_MAX_PROMPT_CHARS))}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                void send(draft);
              }
            }}
            rows={1}
            placeholder={left > 0 ? "Спросите Айси" : "Лимит на сегодня исчерпан"}
            disabled={!state?.available || left <= 0}
            className="block max-h-24 min-h-10 w-full resize-none rounded-xl bg-white/[0.06] px-3 py-2 text-[14px] leading-6 text-white outline-none [field-sizing:content] focus:bg-white/[0.08] placeholder:text-white/50 disabled:opacity-60"
          />
          <div className="flex shrink-0 items-center gap-1.5">
            <Link
              href="/dashboard/support"
              onClick={() => setOpen(false)}
              aria-label="Написать команде"
              title="Написать команде"
              className="grid h-10 w-10 place-items-center rounded-xl text-white/60 transition-colors hover:bg-white/[0.06] hover:text-white"
            >
              <Headset className="h-4 w-4" />
            </Link>
            <button
              type="submit"
              disabled={!canSend || !draft.trim()}
              aria-label="Отправить"
              className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[#7b61ff] text-white transition-colors hover:bg-[#8a73ff] disabled:bg-white/[0.12] disabled:text-white/45"
            >
              {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowUp className="h-5 w-5" />}
            </button>
          </div>
        </form>
      </section>
    </>
  );
}
