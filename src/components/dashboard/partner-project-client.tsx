"use client";

import { Check, Copy, Link2, Search, Send, UserPlus } from "lucide-react";
import { useMemo, useState } from "react";

import { cn } from "@/lib/utils";

export type ChatClient = { id: string; name: string; channel: string; archived: boolean; service: string | null };
export type ProjectInvite = { url: string; code: string; channel: "telegram" | "vk" };

const channelName = (channel: string) => channel === "vk" ? "VK" : "Telegram";

/**
 * Who the project is for: a client already in the partner's chats (found by name), or anyone
 * else through a one-time link to the partner's bot.
 */
export function ChatClientPicker({ chats, selected, onSelect, inviting, onInvite, channels, channel, onChannel }: {
  chats: ChatClient[];
  selected: string | null;
  onSelect: (id: string) => void;
  inviting: boolean;
  onInvite: (on: boolean) => void;
  /** The partner's connected bots: telegram, vk. */
  channels: Array<"telegram" | "vk">;
  channel: "telegram" | "vk";
  onChannel: (channel: "telegram" | "vk") => void;
}) {
  const [query, setQuery] = useState("");
  const found = useMemo(() => {
    const words = query.trim().toLowerCase();
    return (words ? chats.filter((chat) => chat.name.toLowerCase().includes(words) || chat.service?.toLowerCase().includes(words)) : chats).slice(0, 6);
  }, [chats, query]);

  if (inviting) {
    return (
      <div className="space-y-3 rounded-2xl border border-white/10 bg-white/[0.03] p-4 sm:col-span-2">
        <div className="flex items-start gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-full bg-[color-mix(in_srgb,var(--ux-accent)_25%,transparent)] text-white"><Link2 className="size-4" aria-hidden /></span>
          <div className="min-w-0 text-sm leading-5">
            <p className="font-semibold text-white">Пригласить по ссылке</p>
            <p className="mt-0.5 text-white/60">
              Создадим ссылку на вашего бота. Отправьте её клиенту куда удобно: он нажмёт «Старт», и проект сам появится у вас в чате с ним.
            </p>
          </div>
        </div>
        {channels.length > 1 ? (
          <div role="radiogroup" aria-label="Через какой мессенджер" className="inline-flex rounded-xl bg-white/[0.04] p-1">
            {channels.map((item) => (
              <button key={item} type="button" role="radio" aria-checked={channel === item} onClick={() => onChannel(item)}
                className={cn("min-h-8 rounded-lg px-3 text-sm font-medium", channel === item ? "bg-white text-[#151516]" : "text-white/65 hover:text-white")}>
                {channelName(item)}
              </button>
            ))}
          </div>
        ) : null}
        {chats.length ? (
          <button type="button" onClick={() => onInvite(false)} className="text-sm font-medium text-white/60 underline underline-offset-4 hover:text-white">
            Выбрать клиента из чатов
          </button>
        ) : null}
      </div>
    );
  }

  return (
    <div className="space-y-2 sm:col-span-2">
      <label className="flex min-h-11 items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-3 focus-within:border-[var(--ux-accent)]">
        <Search className="size-4 shrink-0 text-white/60" aria-hidden />
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={`Найти клиента: ${chats.length} в чатах`}
          aria-label="Найти клиента"
          className="min-w-0 flex-1 bg-transparent py-2 text-sm text-white outline-none placeholder:text-white/50"
        />
      </label>
      <div role="radiogroup" aria-label="Клиент" className="grid gap-1.5 sm:grid-cols-2">
        {found.map((chat) => (
          <button key={chat.id} type="button" role="radio" aria-checked={selected === chat.id} onClick={() => onSelect(chat.id)}
            className={cn("flex min-h-12 min-w-0 items-center gap-3 rounded-xl border px-3 py-2 text-left transition",
              selected === chat.id ? "border-[var(--ux-accent)] bg-[color-mix(in_srgb,var(--ux-accent)_14%,transparent)]" : "border-white/[0.07] bg-white/[0.03] hover:border-white/20")}>
            <span className="grid size-8 shrink-0 place-items-center rounded-full bg-white/10 text-xs font-semibold text-white">
              {selected === chat.id ? <Check className="size-4" aria-hidden /> : chat.name.slice(0, 1).toUpperCase()}
            </span>
            <span className="min-w-0">
              <span className="block truncate text-sm font-medium text-white">{chat.name}</span>
              <span className="block truncate text-xs text-white/60">{channelName(chat.channel)}{chat.service ? " · сейчас: " + chat.service : ""}</span>
            </span>
          </button>
        ))}
        <button type="button" onClick={() => onInvite(true)}
          className="flex min-h-12 items-center gap-3 rounded-xl border border-dashed border-white/15 px-3 py-2 text-left text-sm text-white/70 hover:border-white/30 hover:text-white">
          <span className="grid size-8 shrink-0 place-items-center rounded-full bg-white/[0.06]"><UserPlus className="size-4" aria-hidden /></span>
          Клиента нет в списке? Пригласить по ссылке
        </button>
      </div>
      {query && !found.length ? <p className="text-sm text-white/60">Никого не нашли. Пригласите клиента по ссылке.</p> : null}
    </div>
  );
}

/** The link to send after the project is created by invitation. */
export function ProjectInviteResult({ invite, title, onDone }: { invite: ProjectInvite; title: string; onDone: () => void }) {
  const [copied, setCopied] = useState(false);
  const message = invite.channel === "telegram"
    ? `Проект «${title}»: откройте ссылку и нажмите «Старт», сюда я буду присылать файлы. ${invite.url}`
    : `Проект «${title}»: откройте ссылку и отправьте сообщением код ${invite.code} — сюда я буду присылать файлы. ${invite.url}`;
  async function copy() {
    await navigator.clipboard.writeText(message).catch(() => null);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  }
  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold text-white">Ссылка для клиента готова</h2>
        <p className="mt-1 text-sm text-white/60">
          Отправьте её клиенту в любом мессенджере. Когда он {invite.channel === "telegram" ? "нажмёт «Старт»" : "отправит код"}, проект «{title}» появится в «Чатах с клиентами», и вам придёт уведомление. Ссылка одноразовая и действует 30 дней.
        </p>
      </div>
      <p className="break-all rounded-xl bg-white/[0.05] px-3 py-2.5 text-sm text-white/85">{message}</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => void copy()} className="inline-flex min-h-11 items-center gap-2 rounded-full bg-[var(--ux-accent)] px-4 text-sm font-semibold text-white hover:brightness-110">
          {copied ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />} {copied ? "Скопировано" : "Скопировать"}
        </button>
        <a href={`https://t.me/share/url?url=${encodeURIComponent(invite.url)}&text=${encodeURIComponent(message.replace(invite.url, "").trim())}`}
          target="_blank" rel="noopener noreferrer"
          className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-white/15 px-4 text-sm font-semibold text-white hover:bg-white/[0.06]">
          <Send className="size-4" aria-hidden /> Отправить в Telegram
        </a>
        <button type="button" onClick={onDone} className="min-h-11 rounded-xl px-4 text-sm font-medium text-white/60 hover:text-white">Готово</button>
      </div>
    </div>
  );
}
