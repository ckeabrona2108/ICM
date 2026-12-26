"use client";

import * as React from "react";
import { ArrowLeft } from "lucide-react";

import { ChatThread } from "@/components/dashboard/partner-platform-chat-ui";
import { call, cardClass } from "@/components/dashboard/partner-platform-ui";

export interface ChatSummaryView {
  artistUserId: string;
  lastText: string;
  lastFrom: "artist" | "label";
  lastAt: string;
  unreadForLabel: number;
}

const when = (value: string) => {
  const date = new Date(value);
  return date.toDateString() === new Date().toDateString()
    ? date.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })
    : date.toLocaleDateString("ru-RU", { day: "numeric", month: "short" });
};

/** The label's chats: every artist on the left (those who wrote first), the open thread on the right. */
export function PlatformChats({ artists, threads: initial, initialArtist }: { artists: Array<{ userId: string; name: string; email: string }>; threads: ChatSummaryView[]; initialArtist: string | null }) {
  const [threads, setThreads] = React.useState(initial);
  const [open, setOpen] = React.useState<string | null>(initialArtist && artists.some((artist) => artist.userId === initialArtist) ? initialArtist : null);

  React.useEffect(() => {
    const timer = window.setInterval(async () => {
      if (document.visibilityState !== "visible") return;
      const result = await call("/api/partner/platform/chat", "GET");
      if (result.ok && Array.isArray(result.data.threads)) setThreads(result.data.threads as ChatSummaryView[]);
    }, 12000);
    return () => window.clearInterval(timer);
  }, []);

  function pick(userId: string | null) {
    setOpen(userId);
    if (userId) setThreads((current) => current.map((item) => (item.artistUserId === userId ? { ...item, unreadForLabel: 0 } : item)));
    const url = new URL(window.location.href);
    if (userId) url.searchParams.set("artist", userId);
    else url.searchParams.delete("artist");
    window.history.replaceState(null, "", url.toString());
  }

  const byId = new Map(threads.map((thread) => [thread.artistUserId, thread]));
  const rows = [...artists].sort((a, b) => (byId.get(b.userId)?.lastAt ?? "").localeCompare(byId.get(a.userId)?.lastAt ?? "") || a.name.localeCompare(b.name, "ru"));
  const current = artists.find((artist) => artist.userId === open) ?? null;

  if (!artists.length) {
    return (
      <section className={cardClass}>
        <h2 className="text-[18px] font-semibold text-white">Чаты с артистами</h2>
        <p className="mt-2 text-[14px] text-white/55">Чаты появятся, когда артисты зарегистрируются на вашей платформе.</p>
      </section>
    );
  }

  return (
    <section className={`${cardClass} !p-0 overflow-hidden`}>
      <div className="grid min-h-[560px] md:grid-cols-[300px_minmax(0,1fr)]">
        <aside className={`border-white/[0.06] md:border-r ${current ? "hidden md:block" : ""}`}>
          <div className="px-5 pb-3 pt-5">
            <h2 className="text-[18px] font-semibold text-white">Чаты с артистами</h2>
            <p className="mt-1 text-[12.5px] text-white/60">Артист пишет из своего кабинета, вы отвечаете здесь. Обоим приходит письмо о новом сообщении.</p>
          </div>
          <ul className="grid gap-0.5 px-2 pb-3">
            {rows.map((artist) => {
              const thread = byId.get(artist.userId);
              const active = artist.userId === open;
              return (
                <li key={artist.userId}>
                  <button type="button" onClick={() => pick(artist.userId)} aria-current={active ? "true" : undefined} className={`grid w-full grid-cols-[36px_minmax(0,1fr)_auto] items-center gap-3 rounded-2xl px-3 py-2.5 text-left transition-colors ${active ? "bg-white/[0.08]" : "hover:bg-white/[0.04]"}`}>
                    <span className="grid h-9 w-9 place-items-center rounded-full bg-white/[0.08] text-[13px] font-semibold text-white/80">{artist.name.slice(0, 1).toUpperCase()}</span>
                    <span className="min-w-0">
                      <span className="block truncate text-[14px] font-semibold text-white">{artist.name}</span>
                      <span className="block truncate text-[12.5px] text-white/60">{thread ? `${thread.lastFrom === "label" ? "Вы: " : ""}${thread.lastText}` : "Сообщений пока нет"}</span>
                    </span>
                    <span className="grid justify-items-end gap-1">
                      {thread ? <span className="text-[11px] text-white/50 tabular-nums">{when(thread.lastAt)}</span> : null}
                      {thread?.unreadForLabel ? <span className="min-w-[20px] rounded-full bg-[var(--ux-accent)] px-1.5 text-center text-[11px] font-semibold text-white">{thread.unreadForLabel}</span> : null}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </aside>
        <div className={`min-w-0 p-4 sm:p-5 ${current ? "" : "hidden md:grid md:place-items-center"}`}>
          {current ? (
            <>
              <div className="mb-2 flex items-center gap-3 border-b border-white/[0.06] pb-3">
                <button type="button" onClick={() => pick(null)} className="grid h-9 w-9 place-items-center rounded-xl text-white/60 hover:bg-white/[0.06] md:hidden" aria-label="Ко всем чатам">
                  <ArrowLeft className="h-4 w-4" />
                </button>
                <span className="min-w-0">
                  <span className="block truncate text-[15px] font-semibold text-white">{current.name}</span>
                  <span className="block truncate text-[12px] text-white/60">{current.email}</span>
                </span>
              </div>
              <ChatThread
                key={current.userId}
                url={`/api/partner/platform/chat?artist=${current.userId}`}
                side="label"
                postUrl="/api/partner/platform/chat"
                postBody={(text) => ({ artistUserId: current.userId, text })}
                otherName={current.name}
                emptyText={`Напишите ${current.name} первым — сообщение придёт ему в кабинет и на почту.`}
                heightClass="h-[min(60vh,520px)]"
              />
            </>
          ) : (
            <p className="text-[14px] text-white/50">Выберите артиста слева</p>
          )}
        </div>
      </div>
    </section>
  );
}
