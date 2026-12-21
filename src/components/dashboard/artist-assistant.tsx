"use client";

import * as React from "react";
import Link from "next/link";
import { Loader2, Send, X } from "lucide-react";

import { ASSISTANT_DAILY_LIMIT, ASSISTANT_MAX_PROMPT_CHARS } from "@/lib/artist-assistant-shared";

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
};

const QUICK_ACTIONS: Array<{ label: string; prompt: string }> = [
  { label: "Проверить релиз", prompt: "Проверь мой последний релиз перед модерацией: название, участники, Explicit, дата." },
  { label: "Проверить текст", prompt: "Проверь текст моего последнего трека: опечатки, мат и нужна ли пометка Explicit." },
  { label: "Описание релиза", prompt: "Напиши короткое описание моего последнего релиза для площадок." },
  { label: "Пост для VK", prompt: "Напиши пост для VK и Telegram про мой последний релиз." },
  { label: "Вопрос по дистрибуции", prompt: "Сколько времени занимает модерация и когда ставить дату релиза?" }
];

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
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [state?.messages.length, sending, open]);

  const dailyLimit = state?.dailyLimit || ASSISTANT_DAILY_LIMIT;
  const left = Math.max(0, dailyLimit - (state?.usedToday ?? 0));
  const canSend = Boolean(state?.available) && left > 0 && !sending;

  async function send(text: string) {
    const prompt = text.trim();
    if (!prompt || !canSend) return;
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

  return (
    <>
      {!open ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="fixed bottom-[calc(var(--dashboard-mobile-bottom-nav-height,0px)+env(safe-area-inset-bottom)+16px)] right-4 z-40 inline-flex h-12 items-center rounded-full border border-[#a78bfa]/30 bg-[linear-gradient(135deg,#7b61ff,#5b2bd1)] px-4 text-[14px] font-semibold text-white shadow-[0_18px_40px_-18px_rgba(123,97,255,0.9)] transition hover:brightness-110 lg:bottom-6 lg:right-6"
        >
          Помощник
        </button>
      ) : null}

      {open ? (
        <section
          aria-label="Помощник ICECREAMMUSIC"
          className="fixed inset-x-3 bottom-[calc(var(--dashboard-mobile-bottom-nav-height,0px)+env(safe-area-inset-bottom)+12px)] z-40 flex max-h-[min(640px,calc(100vh-140px))] flex-col overflow-hidden rounded-2xl border border-white/[0.10] bg-[#12141d]/98 shadow-[0_30px_80px_-30px_rgba(0,0,0,0.9)] backdrop-blur-md sm:left-auto sm:right-4 sm:w-[400px] lg:bottom-6 lg:right-6"
        >
          <header className="flex items-start justify-between gap-3 border-b border-white/[0.08] px-4 py-3">
            <div>
              <div className="text-[15px] font-semibold text-white">
                Помощник ICECREAMMUSIC
              </div>
              <div className="mt-0.5 text-[12px] text-white/50">
                Релизы, тексты, описания и вопросы по дистрибуции · осталось сегодня {left} из {dailyLimit}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Свернуть помощника"
              className="rounded-full p-1.5 text-white/55 transition hover:bg-white/[0.08] hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </header>

          <div ref={listRef} className="flex-1 space-y-3 overflow-y-auto px-4 py-3">
            {loading ? (
              <div className="flex items-center gap-2 text-[13px] text-white/55">
                <Loader2 className="h-4 w-4 animate-spin" /> Загружаем…
              </div>
            ) : null}

            {state && state.messages.length === 0 ? (
              <div className="rounded-xl border border-white/[0.06] bg-white/[0.03] p-3 text-[13px] leading-6 text-white/70">
                Привет! Я помощник ICECREAMMUSIC. Проверю релиз перед модерацией, помогу с текстом, описанием для площадок и
                постом для соцсетей, отвечу на вопросы по дистрибуции.
              </div>
            ) : null}

            {state?.messages.map((message) => (
              <div key={message.id} className={message.role === "user" ? "flex justify-end" : "flex justify-start"}>
                <div
                  className={
                    message.role === "user"
                      ? "max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-[#7b61ff] px-3 py-2 text-[13px] leading-6 text-white"
                      : "max-w-[90%] whitespace-pre-wrap rounded-2xl rounded-bl-md border border-white/[0.06] bg-white/[0.04] px-3 py-2 text-[13px] leading-6 text-white/85"
                  }
                >
                  <MessageText text={message.content} />
                </div>
              </div>
            ))}

            {sending ? (
              <div className="flex items-center gap-2 text-[13px] text-white/55">
                <Loader2 className="h-4 w-4 animate-spin" /> Помощник пишет…
              </div>
            ) : null}
          </div>

          {state && state.messages.length === 0 ? (
            <div className="flex flex-wrap gap-1.5 px-4 pb-2">
              {QUICK_ACTIONS.map((action) => (
                <button
                  key={action.label}
                  type="button"
                  disabled={!canSend}
                  onClick={() => void send(action.prompt)}
                  className="rounded-full border border-white/[0.10] bg-white/[0.04] px-3 py-1.5 text-[12px] text-white/75 transition hover:border-[#a78bfa]/40 hover:text-white disabled:opacity-50"
                >
                  {action.label}
                </button>
              ))}
            </div>
          ) : null}

          {error ? <div className="px-4 pb-2 text-[12px] text-rose-300">{error}</div> : null}
          {state && !state.available ? (
            <div className="px-4 pb-2 text-[12px] text-amber-200/80">Помощник временно недоступен.</div>
          ) : null}

          <form
            className="flex items-end gap-2 border-t border-white/[0.08] p-3"
            onSubmit={(event) => {
              event.preventDefault();
              void send(draft);
            }}
          >
            <textarea
              value={draft}
              onChange={(event) => setDraft(event.target.value.slice(0, ASSISTANT_MAX_PROMPT_CHARS))}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  void send(draft);
                }
              }}
              rows={1}
              placeholder={left > 0 ? "Спросите помощника…" : "Лимит на сегодня исчерпан"}
              disabled={!state?.available || left <= 0}
              className="max-h-32 min-h-[40px] flex-1 resize-none rounded-xl border border-white/[0.10] bg-white/[0.04] px-3 py-2 text-[13px] text-white placeholder:text-white/35 focus:border-[#a78bfa]/50 focus:outline-none disabled:opacity-60"
            />
            <button
              type="submit"
              disabled={!canSend || !draft.trim()}
              aria-label="Отправить"
              className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-[#7b61ff] text-white transition hover:brightness-110 disabled:opacity-40"
            >
              {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            </button>
          </form>
        </section>
      ) : null}
    </>
  );
}
