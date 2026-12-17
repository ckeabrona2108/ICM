"use client";

import {
  Archive,
  ArrowLeft,
  ArrowUp,
  ChevronDown,
  FileText,
  LockKeyhole,
  MessageSquare,
  MessagesSquare,
  PanelRight,
  Paperclip,
  RefreshCw,
  X,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { labels, type Action, type Conversation, type Detail, type Message, type Status } from "@/lib/connect/types";
import { cn } from "@/lib/utils";
import { MaterialEditor, OrderPanel } from "./inbox-order";
import { cloudRequest, External, QuickReplies } from "./inbox-tools";
import s from "./inbox.module.css";

const endpoint = "/api/partner/connect";
const providers = { telegram: "Telegram", vk: "VK", internal: "ICECREAMMUSIC" };
const filters = {
  all: "Все диалоги",
  new: "Новые",
  unread: "Непрочитанные",
  working: "В работе",
  completed: "Завершённые",
  archived: "Архив",
};
const states = {
  queued: "Ожидает отправки",
  sending: "Отправляется",
  accepted: "Принято API",
  failed: "Ошибка отправки",
};
const date = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, { cache: "no-store", ...options });
  const body = await response.json().catch(() => null);
  if (!response.ok || !body) throw new Error(body?.error || "Сервис временно недоступен.");
  return body;
}

function post(action: Action) {
  return request(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(action),
  });
}

function matches(item: Conversation, filter: string) {
  if (item.archived) return filter === "archived";
  switch (filter) {
    case "archived":
      return false;
    case "new":
      return !item.status || item.status === "new";
    case "working":
      return Boolean(item.status && !["new", "completed", "cancelled"].includes(item.status));
    case "completed":
      return item.status === "completed";
    case "unread":
      return item.unread > 0;
    default:
      return true;
  }
}

function Avatar({ contact }: { contact: Conversation }) {
  return (
    <span aria-hidden className={s.avatar} data-channel={contact.channel}>
      {contact.name
        .split(/\s+/)
        .slice(0, 2)
        .map((p) => Array.from(p)[0])
        .join("")
        .toUpperCase() || "?"}
    </span>
  );
}
function Identity({ contact }: { contact: Conversation }) {
  return (
    <span className={s.identity}>
      <span data-channel={contact.channel}>{providers[contact.channel]}</span>
      {" · "}{!contact.connected ? "Канал отключён" : contact.registered ? "Есть аккаунт" : "Внешний клиент"}
    </span>
  );
}

export function ConnectInbox({ initialId }: { initialId?: string }) {
  const [rows, setRows] = useState<Conversation[]>();
  const [filter, setFilter] = useState("all");
  const [channel, setChannel] = useState("");
  const [search, setSearch] = useState("");
  const [id, setId] = useState(initialId);
  const [failed, setFailed] = useState(false);
  const seq = useRef(0);
  const refresh = useCallback(async () => {
    const n = ++seq.current;
    try {
      const result = await request<{ conversations: Conversation[] }>(endpoint);
      if (n === seq.current) {
        setRows(result.conversations);
        setFailed(false);
      }
    } catch {
      if (n === seq.current) setFailed(true);
    }
  }, []);
  useEffect(() => {
    void refresh();
    const interval = setInterval(() => {
      if (!document.hidden) void refresh();
    }, 15000);
    return () => clearInterval(interval);
  }, [refresh]);
  const visible = rows?.filter(
    (item) =>
      matches(item, filter) &&
      (!channel || item.channel === channel) &&
      [item.name, item.service, item.lastMessage].join(" ").toLowerCase().includes(search.trim().toLowerCase()),
  );
  const selected = rows?.find((row) => row.id === id);
  return (
    <section className={s.root} aria-label="Partner Connect">
      <div className={cn(s.layout, selected && s.selected)}>
        <aside className={s.list}>
          <div className={cn(s.stack, "p-3")}>
            <div className={s.row}>
              <input
                type="search"
                aria-label="Поиск по диалогам"
                placeholder="Клиент, услуга, текст"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <button onClick={() => void refresh()} aria-label="Обновить список">
                <RefreshCw size={16} />
              </button>
            </div>
            <div className={s.row}>
              <select value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Фильтр диалогов">
                {Object.entries(filters).map(([v, t]) => (
                  <option key={v} value={v}>
                    {t}
                  </option>
                ))}
              </select>
              <select value={channel} onChange={(e) => setChannel(e.target.value)} aria-label="Канал">
                <option value="">Все каналы</option>
                {Object.entries(providers).map(([v, t]) => (
                  <option key={v} value={v}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
            {failed && (
              <p role="alert" className={s.error}>
                Не удалось обновить диалоги. <button onClick={() => void refresh()}>Повторить</button>
              </p>
            )}
            {rows && id && !selected && <p className={s.meta}>Диалог недоступен</p>}
          </div>
          <div className={s.scroll}>
            {visible?.map((item) => (
              <button key={item.id} className={s.contact} aria-current={id === item.id} onClick={() => setId(item.id)}>
                <Avatar contact={item} />
                <span className="min-w-0 flex-1 space-y-1">
                  <span className={s.row}>
                    <strong className="flex-1 truncate">{item.name}</strong>
                    <time className={s.meta}>{date.format(new Date(item.updatedAt))}</time>
                  </span>
                  <span className={cn(s.meta, "block")}><Identity contact={item} /></span>
                  <span className={s.row}>
                    <span className="flex-1 truncate">{item.lastMessage || "Нет сообщений"}</span>
                    {item.unread > 0 && <span className={s.badge} aria-label={`Непрочитанных сообщений — ${item.unread}`}>{item.unread}</span>}
                  </span>
                  <span className={cn(s.meta, "block truncate")}>
                    {[item.service, item.status && (labels[item.status as Status] || item.status)]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </span>
              </button>
            ))}
            {!visible?.length && !failed && (
              <div className={s.empty}>
                {!rows ? "Загрузка…" : rows.length ? "Ничего не найдено" : "Диалогов пока нет"}
                {rows && rows.length > 0 && (
                  <button className={s.primary} onClick={() => {setSearch(""); setFilter("all"); setChannel("");}}>
                    Сбросить фильтры
                  </button>
                )}
                {rows?.length === 0 && <p className={s.meta}>Когда клиент напишет, его сообщение появится здесь.</p>}
              </div>
            )}
          </div>
        </aside>
        {selected ? (
          <Thread key={selected.id} contact={selected} back={() => setId(undefined)} refresh={refresh} />
        ) : (
          <div className={cn(s.chat, s.empty, "col-span-full !col-start-2")}>
            <MessagesSquare size={36} />
            <h2 className="text-xl font-semibold">{rows?.length ? "Выберите диалог" : "Сообщения клиентов"}</h2>
            <p className={cn(s.meta, "max-w-xs")}>
              {rows?.length
                ? "Здесь откроются переписка и заказы клиента."
                : "Здесь появятся обращения из подключённых каналов и переписки по проектам."}
            </p>
          </div>
        )}
      </div>
    </section>
  );
}

function Bubble({
  msg,
  contact,
  order,
  insert,
}: {
  msg: Message;
  contact: Conversation;
  order?: string;
  insert: (text: string) => void;
}) {
  const file = msg.attachment;
  const note = msg.kind === "note";
  if (msg.kind === "status")
    return (
      <p className={cn(s.meta, "my-4 text-center")}>
        {order && !msg.body.startsWith(order) ? order + " · " : ""}{msg.body} · {date.format(new Date(msg.createdAt))}
      </p>
    );
  return (
    <div className={cn(s.bubble, msg.kind === "out" && s.mine, note && s.note)}>
      {note && (
        <p className={cn(s.meta, s.row)}>
          <LockKeyhole size={12} />
          Только для вас
        </p>
      )}
      {msg.body.split(/(https:\/\/[^\s]+)/gi).map((text, i) =>
        i % 2 ? (
          <External key={i} url={text}>
            {text}
          </External>
        ) : (
          text
        ),
      )}
      {file && (
        <div className="my-2">
          <p className={s.row}>
            <FileText size={16} />
            {file.name} · {(file.size / 1048576).toLocaleString("ru-RU", { maximumFractionDigits: 1 })} МБ
          </p>
          {msg.kind === "in" &&
            contact.channel === "telegram" &&
            (file.size > 20 * 1048576 ? (
              <>
                <p>Файл больше 20 МБ</p>
                <button disabled={!contact.connected} onClick={() => insert(cloudRequest)}>
                  Запросить ссылку
                </button>
              </>
            ) : (
              contact.connected && (
                <a className="underline" href={endpoint + "/channels/files?messageId=" + encodeURIComponent(msg.id)}>
                  Скачать из Telegram
                </a>
              )
            ))}
        </div>
      )}
      <p className={cn(s.meta, "mt-1", msg.state === "failed" && s.failed)}>
        {[
          order,
          date.format(new Date(msg.createdAt)),
          msg.state && states[msg.state],
        ]
          .filter(Boolean)
          .join(" · ")}
      </p>
    </div>
  );
}

function Thread({ contact, back, refresh }: { contact: Conversation; back: () => void; refresh: () => Promise<void> }) {
  const contactId = contact.id;
  const url = endpoint + "?contactId=" + encodeURIComponent(contactId);
  const [detail, setDetail] = useState<Detail>();
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState(false);
  const [draft, setDraft] = useState("");
  const [memo, setMemo] = useState("");
  const feed = useRef<HTMLDivElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const seq = useRef(0);
  const follow = useRef(true);
  const older = useRef(false);
  const read = useRef("");
  const load = useCallback(
    async (before?: string) => {
      if (contact.internalHref || older.current) return;
      const n = ++seq.current;
      older.current = Boolean(before);
      try {
        const result = await request<Detail>(url + (before ? "&before=" + encodeURIComponent(before) : ""));
        if (n !== seq.current) return;
        const scroll = feed.current;
        const height = scroll?.scrollHeight || 0;
        setDetail((prev) => {
          if (!prev) return result;
          if (before)
            return { ...prev, messages: [...result.messages, ...prev.messages], nextCursor: result.nextCursor };
          const offset = prev.messages.findIndex((m) => m.id === result.messages[0]?.id);
          return offset > 0
            ? {
                ...result,
                messages: [...prev.messages.slice(0, offset), ...result.messages],
                nextCursor: prev.nextCursor,
              }
            : result;
        });
        setLoadError(false);
        if (before && scroll)
          requestAnimationFrame(() => {
            scroll.scrollTop += scroll.scrollHeight - height;
          });
      } catch {
        if (n === seq.current) setLoadError(true);
      } finally {
        older.current = false;
      }
    },
    [contact.internalHref, url],
  );
  useEffect(() => {
    void load();
    const interval = setInterval(() => {
      if (!document.hidden) void load();
    }, 12000);
    return () => clearInterval(interval);
  }, [load]);
  const last = detail?.messages.at(-1)?.id;
  useEffect(() => {
    if (feed.current && follow.current) feed.current.scrollTop = feed.current.scrollHeight;
  }, [last]);
  useEffect(() => {
    if (!last || !contact.unread || read.current === last || document.hidden) return;
    read.current = last;
    void post({ action: "read", contactId })
      .then(refresh)
      .catch(() => {
        read.current = "";
      });
  }, [last, contact.unread, contactId, refresh]);
  async function perform(task: () => Promise<unknown>) {
    if (busy) return false;
    setBusy(true);
    setError("");
    try {
      await task();
      follow.current = true;
      await Promise.all([load(), refresh()]);
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось сохранить изменения");
      return false;
    } finally {
      setBusy(false);
    }
  }
  const controls = { contactId, busy, error, run: (action: Action) => perform(() => post(action)) };
  const order = detail?.orders.find((o) => o.id === detail.activeOrderId) ?? detail?.orders[0];
  const insert = (text: string) => {
    setNote(false);
    setDraft((prev) => [prev, text].filter(Boolean).join("\n"));
    requestAnimationFrame(() => composer.current?.focus());
  };
  const privateMode = note || !contact.connected;
  const body = privateMode ? memo : draft;
  const canAttach = order && !["completed", "cancelled"].includes(order.status);
  return (
    <>
      <section className={s.chat}>
        <div className={cn(s.bar, s.row)}>
          <button className={s.back} aria-label="К диалогам" onClick={back}>
            <ArrowLeft size={18} />
          </button>
          <Avatar contact={contact} />
          <div className="min-w-0 flex-1">
            <h2 className="truncate font-semibold">{contact.name}</h2>
            <p className={cn(s.meta, "truncate")}><Identity contact={contact} /></p>
          </div>
          {!contact.internalHref && (
            <button className={s.toggle} onClick={() => setOpen(true)}>
              <PanelRight size={16} />
              Заказ
            </button>
          )}
        </div>
        {contact.internalHref ? (
          <div className={cn(s.empty, "flex-1")}>
            <MessageSquare size={28} />
            <p>{contact.service}</p>
            <Link className={cn(s.action, s.primary)} href={contact.internalHref}>
              Перейти к переписке проекта
            </Link>
          </div>
        ) : (
          <>
            {loadError && (
              <button className={s.error} onClick={() => void load()}>
                Не удалось загрузить переписку · Повторить
              </button>
            )}
            <div
              className={cn(s.scroll, s.feed)}
              ref={feed}
              onScroll={(e) => {
                const el = e.currentTarget;
                follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
              }}
            >
              {detail?.nextCursor && (
                <button className="w-full" onClick={() => void load(detail.nextCursor!)}>
                  Предыдущие сообщения
                </button>
              )}
              {detail?.messages.map((msg) => (
                <Bubble
                  key={msg.id}
                  msg={msg}
                  contact={contact}
                  order={detail.orders.find((o) => o.id === msg.orderId)?.title}
                  insert={insert}
                />
              ))}
              {!detail && !loadError && <p className={s.meta}>Загрузка…</p>}
              {detail?.messages.length === 0 && <p className={s.empty}>В этом диалоге пока нет сообщений.</p>}
            </div>
            {error && (
              <p role="alert" className={s.error}>
                {error}
              </p>
            )}
            {detail && (
              <div className={s.composer}>
                {!contact.connected && <p className={s.meta}>Канал отключён. Доступны только приватные заметки.</p>}
                <div className={s.row}>
                  <button className="shrink-0 whitespace-nowrap" disabled={!contact.connected} aria-pressed={!privateMode} onClick={() => setNote(false)}>
                    Ответ
                  </button>
                  <button className="shrink-0 whitespace-nowrap" aria-pressed={privateMode} onClick={() => setNote(true)}>
                    <LockKeyhole size={13} />
                    Заметка
                  </button>
                  {order && <span className={cn(s.meta, "min-w-0 truncate")}>{order.title}</span>}
                </div>
                <textarea
                  ref={composer}
                  disabled={busy}
                  aria-label={privateMode ? "Приватная заметка" : "Сообщение"}
                  rows={2}
                  placeholder={privateMode ? "Видно только вам" : "Напишите сообщение…"}
                  maxLength={3500}
                  value={body}
                  onChange={(e) => (privateMode ? setMemo : setDraft)(e.target.value)}
                />
                <div className={cn(s.row, "flex-wrap !gap-1")}>
                  {!privateMode && (
                    <>
                      <QuickReplies custom={detail.quickReplies} insert={insert} />
                      {canAttach ? (
                        <MaterialEditor key={order.id} order={order} {...controls} />
                      ) : (
                        <button onClick={() => insert("https://")}>Ссылка</button>
                      )}
                      {contact.channel === "telegram" && (
                        <>
                          <button
                            aria-label="Отправить документ"
                            title="Отправить документ"
                            disabled={busy}
                            onClick={() => file.current?.click()}
                          >
                            <Paperclip size={17} />
                          </button>
                          <input
                            ref={file}
                            type="file"
                            className="!hidden"
                            onChange={(e) => {
                              const selected = e.target.files?.[0];
                              e.target.value = "";
                              if (!selected) return;
                              if (selected.size > 50 * 1048576) {
                                setError("Документ больше 50 МБ. Загрузите файл в облако и отправьте ссылку.");
                                return;
                              }
                              if (
                                !window.confirm(
                                  "Отправить документ «" + selected.name + "» клиенту " + contact.name + "?",
                                )
                              )
                                return;
                              const query = new URLSearchParams({ contactId, name: selected.name });
                              if (order) query.set("orderId", order.id);
                              void perform(() =>
                                request(endpoint + "/document?" + query, {
                                  method: "POST",
                                  body: selected,
                                  headers: { "Content-Type": "application/octet-stream" },
                                }),
                              );
                            }}
                          />
                        </>
                      )}
                    </>
                  )}
                  <button
                    className={cn(s.primary, "ml-auto")}
                    disabled={busy || !body.trim() || body.length > 3500}
                    aria-label={privateMode ? "Сохранить заметку" : "Отправить сообщение"}
                    onClick={async () => {
                      const saved = await controls.run({
                        contactId,
                        action: privateMode ? "note" : "send",
                        orderId: order?.id,
                        body: body.trim(),
                      });
                      if (saved) (privateMode ? setMemo : setDraft)("");
                    }}
                  >
                    {privateMode ? "Сохранить" : <ArrowUp size={18} />}
                  </button>
                </div>
                {body.length > 3500 && <p className={s.error}>Максимум 3500 символов</p>}
                {contact.channel === "telegram" && !privateMode && (
                  <details className={s.meta}>
                    <summary className="flex cursor-pointer items-center gap-1">
                      <ChevronDown size={14} />
                      Ограничения Telegram
                    </summary>
                    Входящие файлы до 20 МБ, отправка документов до 50 МБ. Внешние файлы могут стать недоступны.
                  </details>
                )}
              </div>
            )}
          </>
        )}
      </section>
      <button aria-label="Закрыть карточку" className={cn(s.shade, open && s.shown)} onClick={() => setOpen(false)} />
      <aside className={cn(s.side, s.stack, open && s.drawer)}>
        <div className={s.row}>
          <h2 className="flex-1 text-base font-semibold">Клиент и заказ</h2>
          <button aria-label="Закрыть" className={s.toggle} onClick={() => setOpen(false)}>
            <X size={18} />
          </button>
        </div>
        <div>
          <p className="font-medium">{contact.name}</p>
          <p className={s.meta}><Identity contact={contact} /></p>
          {order && <p className={s.source}>
            {order.requestId ? "Заявка с витрины" : "Заказ из диалога"} · {providers[contact.channel]}
          </p>}
        </div>
        {open && error && <p className={s.error}>{error}</p>}
        {detail && (
          <>
            <OrderPanel detail={detail} order={order} connected={contact.connected} {...controls} />
            <button
              disabled={busy}
              onClick={() => void controls.run({ action: "archive", contactId, archived: !contact.archived })}
            >
              <Archive size={16} />
              {contact.archived ? "Вернуть из архива" : "В архив"}
            </button>
          </>
        )}
      </aside>
    </>
  );
}
