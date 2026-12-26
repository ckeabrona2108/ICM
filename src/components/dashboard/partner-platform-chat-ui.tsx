"use client";

import * as React from "react";
import { Loader2, Send } from "lucide-react";

import { call, errorText } from "@/components/dashboard/partner-platform-ui";

export interface ChatMessageView {
  id: string;
  from: "artist" | "label";
  text: string;
  at: string;
}

const POLL_MS = 8000;

function timeText(value: string): string {
  const date = new Date(value);
  const today = new Date();
  const sameDay = date.toDateString() === today.toDateString();
  return sameDay
    ? date.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })
    : date.toLocaleString("ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

function Linkified({ text }: { text: string }) {
  const parts = text.split(/(https?:\/\/[^\s<>"]+)/gu);
  return (
    <>
      {parts.map((part, index) =>
        /^https?:\/\//u.test(part) ? (
          <a key={index} href={part} target="_blank" rel="noreferrer noopener" className="break-all underline underline-offset-4">
            {part}
          </a>
        ) : (
          <React.Fragment key={index}>{part}</React.Fragment>
        )
      )}
    </>
  );
}

/**
 * One thread between a label and an artist, seen from `side`. Fetches `url` on open and every few
 * seconds while the tab is visible; sends with `post(text)`.
 */
export function ChatThread({
  url,
  side,
  postUrl,
  postBody,
  otherName,
  emptyText,
  heightClass = "h-[min(62vh,560px)]"
}: {
  url: string;
  side: "artist" | "label";
  postUrl: string;
  postBody: (text: string) => Record<string, unknown>;
  otherName: string;
  emptyText: string;
  heightClass?: string;
}) {
  const [messages, setMessages] = React.useState<ChatMessageView[] | null>(null);
  const [text, setText] = React.useState("");
  const [sending, setSending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const listRef = React.useRef<HTMLDivElement>(null);
  const count = messages?.length ?? 0;

  const load = React.useCallback(async () => {
    const result = await call(url, "GET");
    if (result.ok && Array.isArray(result.data.messages)) setMessages(result.data.messages as ChatMessageView[]);
  }, [url]);

  React.useEffect(() => {
    setMessages(null);
    void load();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [load]);

  React.useEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [count]);

  async function send() {
    const value = text.trim();
    if (!value || sending) return;
    setSending(true);
    setError(null);
    const result = await call(postUrl, "POST", postBody(value));
    setSending(false);
    if (!result.ok) return setError(errorText(result.data, "Не удалось отправить."));
    setText("");
    if (result.data.message) setMessages((current) => [...(current ?? []), result.data.message as ChatMessageView]);
  }

  return (
    <div className={`flex min-h-0 flex-col ${heightClass}`}>
      <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-1 py-2">
        {messages === null ? (
          <div className="grid h-full place-items-center text-white/50"><Loader2 className="h-5 w-5 animate-spin" /></div>
        ) : messages.length === 0 ? (
          <div className="grid h-full place-items-center px-6 text-center text-[13.5px] text-white/60">{emptyText}</div>
        ) : (
          <ul className="grid gap-2">
            {messages.map((message) => {
              const mine = message.from === side;
              return (
                <li key={message.id} className={`flex ${mine ? "justify-end" : "justify-start"}`}>
                  <div className={`max-w-[82%] rounded-2xl px-3.5 py-2 text-[14px] leading-relaxed ${mine ? "rounded-br-md bg-[color-mix(in_srgb,var(--ux-accent)_32%,#151516)] text-white shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--ux-accent)_40%,transparent)]" : "rounded-bl-md bg-white/[0.07] text-white/90"}`}>
                    {!mine ? <div className="mb-0.5 text-[11.5px] font-semibold text-white/60">{otherName}</div> : null}
                    <div className="whitespace-pre-wrap break-words"><Linkified text={message.text} /></div>
                    <div className={`mt-0.5 text-right text-[11px] tabular-nums ${mine ? "text-black/45" : "text-white/50"}`}>{timeText(message.at)}</div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      {error ? <p className="px-1 pb-1 text-[12.5px] text-rose-300">{error}</p> : null}
      <div className="flex items-end gap-2 border-t border-white/[0.06] pt-3">
        <textarea
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              void send();
            }
          }}
          rows={1}
          maxLength={2000}
          placeholder="Сообщение…"
          title="Enter — отправить, Shift+Enter — новая строка"
          aria-label="Сообщение"
          className="max-h-40 min-h-[44px] flex-1 resize-none rounded-2xl border-0 bg-white/[0.05] px-4 py-3 text-[14.5px] text-white outline-none [field-sizing:content] placeholder:text-white/50 focus:ring-2 focus:ring-white/25"
        />
        <button
          type="button"
          onClick={() => void send()}
          disabled={sending || !text.trim()}
          aria-label="Отправить"
          className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-[var(--ux-accent)] text-white transition-[transform,filter] duration-150 ease-out hover:brightness-110 active:scale-[0.97] disabled:opacity-40"
        >
          {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
        </button>
      </div>
    </div>
  );
}
