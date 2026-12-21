"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Send, X } from "lucide-react";

import { TEAM_TELEGRAM_URL } from "@/lib/team-contact";
import { partnerConnectSettingsSchema, type PartnerConnectSettings } from "@/lib/partner-connect-settings";

const endpoint = "/api/partner/connect/channels";
const statuses = {
  not_connected: "Не подключено",
  verifying: "Проверка подключения",
  connected: "Подключено",
  error: "Ошибка подключения",
  reauth: "Требуется повторная авторизация",
  disconnected: "Отключено",
  development: "В разработке"
};
type Channel = {
  provider: "telegram" | "vk";
  status: keyof typeof statuses;
  id?: string;
  username?: string | null;
  externalId?: string;
  webhookUrl?: string;
  testCommand?: string;
  canCreateBot?: boolean;
  settings?: PartnerConnectSettings;
  /** Telegram only: created through «Создать бота», when it last got an avatar, the studio logo. */
  managed?: boolean;
  avatarAt?: string | null;
  logoUrl?: string | null;
};

/** Telegram takes a bot avatar only as JPG: the logo is drawn on a square canvas in the browser. */
async function logoAsJpeg(source: string | Blob) {
  let blob = source;
  if (typeof source === "string") {
    const response = await fetch(source, { cache: "no-store" });
    if (!response.ok) throw new Error("Не удалось открыть логотип.");
    blob = await response.blob();
  }
  const image = await createImageBitmap(blob as Blob).catch(() => {
    throw new Error("Не получилось открыть картинку. Подойдёт JPG или PNG.");
  });
  const size = 640;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Браузер не смог подготовить картинку.");
  context.fillStyle = "#101322";
  context.fillRect(0, 0, size, size);
  // The picture fills the whole circle, like an avatar set by hand: cropped to a square from the
  // middle, with no frame around it.
  const scale = Math.max(size / image.width, size / image.height);
  const width = image.width * scale;
  const height = image.height * scale;
  context.drawImage(image, (size - width) / 2, (size - height) / 2, width, height);
  image.close();
  return new Promise<Blob>((resolve, reject) => canvas.toBlob(
    (blob) => (blob ? resolve(blob) : reject(new Error("Браузер не смог подготовить картинку."))), "image/jpeg", 0.9
  ));
}
const tones: Record<keyof typeof statuses, string> = {
  not_connected: "bg-white/[0.06] text-white/70",
  verifying: "bg-white/[0.05] text-amber-200",
  connected: "bg-white/[0.05] text-emerald-200",
  error: "bg-white/[0.05] text-rose-200",
  reauth: "bg-white/[0.05] text-rose-200",
  disconnected: "bg-white/[0.06] text-white/60",
  development: "bg-white/[0.06] text-white/60"
};
const field = "mt-1 block w-full min-w-0 rounded-xl border border-white/15 bg-black/20 px-3 py-2.5 text-base font-normal text-white placeholder:text-white/40 focus:border-violet-300";
const button = "inline-flex min-h-11 items-center justify-center rounded-xl bg-[#ad99ff] px-4 py-2 text-sm font-semibold text-[#19142d] hover:bg-[#c3b4ff] disabled:opacity-50";
const secondary = "min-h-11 rounded-xl border border-white/15 px-3 text-sm text-white/85 hover:border-white/40 disabled:opacity-50";

async function requestChannels(body?: Record<string, unknown>, signal?: AbortSignal): Promise<Channel[] | null> {
  const response = await fetch(endpoint, {
    signal, cache: "no-store",
    ...(body && { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
  });
  const result = await response.json().catch(() => null);
  if (response.status === 409 && result?.conflict && body?.action === "connect" && body.provider === "telegram" && !body.overwrite) {
    if (!window.confirm("Этот бот уже отправляет сообщения в другой сервис. Заменить webhook? Прежний сервис перестанет получать новые сообщения.")) return null;
    return requestChannels({ ...body, overwrite: true });
  }
  if (!response.ok || !Array.isArray(result?.channels)) {
    throw new Error(result?.error || "Не удалось получить данные каналов. Попробуйте ещё раз.");
  }
  return result.channels;
}

function Step({ n, children }: { n: number; children: ReactNode }) {
  return <li className="flex gap-3">
    <span className="grid size-6 shrink-0 place-items-center rounded-full bg-violet-400/15 text-xs font-semibold text-violet-200">{n}</span>
    <div className="min-w-0 flex-1 space-y-2">{children}</div>
  </li>;
}

/** VK asks for three things; the community ID comes from the key and the secret is made here. */
function VkSteps() {
  const [secret] = useState(() => {
    const bytes = crypto.getRandomValues(new Uint8Array(24));
    return Array.from(bytes, (b) => "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789"[b % 56]).join("");
  });
  const [copied, setCopied] = useState(false);
  const path = "text-white";
  return <ol className="space-y-4 text-white/75">
    <Step n={1}>
      <p>Откройте своё сообщество VK → <b className={path}>Управление</b> → <b className={path}>Сообщения</b> и включите <b className={path}>Сообщения сообщества</b>.</p>
    </Step>
    <Step n={2}>
      <p>Там же в меню: <b className={path}>Дополнительно</b> → <b className={path}>Работа с API</b> → <b className={path}>Ключи доступа</b> → <b className={path}>Создать ключ</b>. Отметьте галочку <b className={path}>«Сообщения сообщества»</b>, создайте и скопируйте ключ сюда:</p>
      <input className={field} name="token" type="password" autoComplete="new-password" placeholder="vk1.a.…" aria-label="Ключ доступа сообщества" required />
    </Step>
    <Step n={3}>
      <p>Откройте соседнюю вкладку <b className={path}>Callback API</b>. Там написано «Строка, которую должен вернуть сервер» — скопируйте её сюда:</p>
      <input className={field} name="confirmationCode" autoComplete="off" placeholder="например, 1a2b3c4d" aria-label="Строка подтверждения" required />
    </Step>
    <Step n={4}>
      <p>На той же вкладке в поле <b className={path}>Секретный ключ</b> вставьте этот ключ (мы его придумали за вас):</p>
      <div className="flex min-w-0 flex-wrap gap-2 sm:flex-nowrap">
        <input className={field + " !mt-0 font-mono !text-[13px]"} name="secret" value={secret} readOnly aria-label="Секретный ключ" />
        <button type="button" className={secondary + " shrink-0"} onClick={() => {
          void navigator.clipboard?.writeText(secret).then(() => setCopied(true));
        }}>{copied ? "Скопировано" : "Скопировать"}</button>
      </div>
    </Step>
    <Step n={5}>
      <p>Нажмите <b className={path}>«Проверить подключение»</b>. Мы покажем адрес сервера — его нужно будет вставить в Callback API и нажать «Подтвердить».</p>
    </Step>
  </ol>;
}

function Credentials({ telegram, submit, cancel }: {
  telegram: boolean;
  submit: (event: FormEvent<HTMLFormElement>) => void;
  cancel: () => void;
}) {
  return (
    <form className="space-y-3" autoComplete="off" onSubmit={submit}>
      {telegram ? (
        <ol className="space-y-2 text-white/75">
          {[
            <>Откройте <a href="https://t.me/BotFather" target="_blank" rel="noopener noreferrer" className="text-violet-300 underline">@BotFather</a> и отправьте /newbot.</>,
            "Придумайте имя и адрес бота, скопируйте токен в поле ниже.",
            "Нажмите «Проверить подключение», откройте бота и нажмите «Запустить»."
          ].map((text, index) => (
            <li key={index} className="flex gap-3">
              <span className="grid size-6 shrink-0 place-items-center rounded-full bg-violet-400/15 text-xs font-semibold text-violet-200">{index + 1}</span>
              <span>{text}</span>
            </li>
          ))}
        </ol>
      ) : <VkSteps />}
      {telegram && <label className="block">Токен Telegram-бота
        <input className={field} name="token" type="password" autoComplete="new-password" required />
      </label>}
      <div className="flex flex-wrap gap-2">
        <button className={button} type="submit">Проверить подключение</button>
        <button className={secondary} type="button" onClick={cancel}>Отмена</button>
      </div>
      <p className="text-sm text-white/60">Не получается? <a href={TEAM_TELEGRAM_URL} target="_blank" rel="noopener noreferrer" className="text-violet-300 underline">Напишите нам в Telegram</a>, поможем подключить.</p>
    </form>
  );
}

function Preferences({ channel, submit }: { channel: Channel; submit: (event: FormEvent<HTMLFormElement>) => void }) {
  const values = partnerConnectSettingsSchema.parse(channel.settings ?? {});
  return (
    <details className="border-t border-white/10 pt-3">
      <summary className="cursor-pointer py-2 font-semibold">Сообщения и быстрые ответы</summary>
      <form className="mt-2 space-y-4" onSubmit={submit}>
        <label className="block">Название студии в сообщениях
          <input className={field} name="studioName" defaultValue={values.studioName} maxLength={80} />
        </label>
        {channel.provider === "telegram" && <p className="text-white/65">Имя, аватар и описание самого бота меняются в @BotFather.</p>}
        <label className="block">Рабочие часы ежедневно по Москве
          <input className={field} name="workingHours" placeholder="10:00-19:00" defaultValue={values.workingHours} maxLength={11} />
        </label>
        {([
          ["greeting", "Приветствие"],
          ["autoReply", "Автоответ на новую заявку"],
          ["awayMessage", "Сообщение вне рабочего времени"]
        ] as const).map(([key, title]) => (
          <label key={key} className="block">{title}
            <textarea className={field} name={key} defaultValue={values[key]} maxLength={1000} rows={2} />
          </label>
        ))}
        <label className="block">Быстрые ответы · до 20, по одному в строке
          <textarea className={field} name="quickReplies" rows={5} defaultValue={values.quickReplies.join("\n")}
            placeholder={"Здравствуйте! Расскажите о проекте.\nПришлите исходники ссылкой на облако.\nК какому сроку нужен мастер?\nМастер готов. Жду ваших замечаний."} />
        </label>
        {([
          ["notifyStatus", "Сообщать клиенту об изменении статуса заказа"],
          ["showPrices", "Показывать цены из прайс-листа витрины"],
          ["showShowcase", "Показывать кнопку витрины"],
          ["showContact", "Показывать кнопку связи со специалистом"]
        ] as const).map(([key, title]) => (
          <label key={key} className="flex items-start gap-2">
            <input type="checkbox" className="mt-1 size-4 shrink-0 accent-violet-400" name={key} defaultChecked={values[key]} />{title}
          </label>
        ))}
        <button className={button} type="submit">Сохранить настройки</button>
      </form>
    </details>
  );
}

/**
 * The whole setup of one channel opens on its own layer, like a sheet in Telegram: on a phone it fills the
 * screen, on a computer it is a centred window. A native modal dialog sits above the setup wizard too.
 */
function Sheet({ open, onClose, title, icon, status, children }: {
  open: boolean; onClose: () => void; title: string; icon: ReactNode; status: ReactNode; children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return (
    <dialog ref={ref} aria-label={title} onCancel={(event) => { event.preventDefault(); event.stopPropagation(); onClose(); }}
      // Escape closes only this window, never the setup wizard underneath.
      onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onClose(); } }}
      onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}
      className="!m-0 h-[100dvh] max-h-none w-full max-w-none overflow-hidden bg-transparent p-0 text-white backdrop:bg-black/80 sm:!m-auto sm:h-fit sm:max-h-[min(860px,calc(100dvh-48px))] sm:max-w-[600px] sm:rounded-3xl">
      {open && <div className="flex h-full max-h-[inherit] flex-col bg-[#12131b] sm:h-auto sm:rounded-3xl sm:border sm:border-white/10">
        <header className="flex items-center gap-3 border-b border-white/10 px-5 py-4">
          {icon}
          <div className="min-w-0 flex-1">
            <h2 className="text-lg font-semibold leading-6">{title}</h2>
            <div className="mt-1">{status}</div>
          </div>
          <button type="button" aria-label="Закрыть" onClick={onClose}
            className="grid size-11 shrink-0 place-items-center rounded-full text-white/70 hover:bg-white/10 hover:text-white">
            <X aria-hidden className="size-5" />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-5 text-sm leading-6 [overflow-wrap:anywhere]">{children}</div>
        <footer className="border-t border-white/10 px-5 py-3">
          <button type="button" onClick={onClose} className="min-h-11 w-full rounded-xl border border-white/15 text-sm font-semibold text-white/90 hover:border-white/40">
            {"Готово"}
          </button>
        </footer>
      </div>}
    </dialog>
  );
}

function ChannelCard({ initial, onboarding, onStarted }: {
  initial: Channel; onboarding: boolean; onStarted?: (started: boolean) => void;
}) {
  const [channel, setChannel] = useState(initial);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const { provider, status, username, externalId, webhookUrl, testCommand, canCreateBot } = channel;
  const startCheck = provider === "telegram" && username && testCommand?.startsWith("/start ")
    ? `https://t.me/${encodeURIComponent(username)}?start=${encodeURIComponent(testCommand.slice(7))}` : null;
  const [creating, setCreating] = useState(false);
  const autoBranded = useRef(false);
  const live = provider === "telegram" && channel.id && (status === "connected" || status === "verifying");

  async function brand(file?: File) {
    const source = file ?? channel.logoUrl;
    if (!source) return;
    if (file && file.size > 15 * 1024 * 1024) { setError("Картинка больше 15 МБ."); return; }
    setError("");
    setNotice("");
    setBusy(true);
    try {
      const jpeg = await logoAsJpeg(source);
      if (file) setPicked(URL.createObjectURL(jpeg));
      const response = await fetch(endpoint + "/profile", { method: "POST", headers: { "Content-Type": "image/jpeg" }, body: jpeg });
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(result?.error || "Не удалось обновить бота.");
      setChannel((current) => ({ ...current, avatarAt: new Date().toISOString() }));
      setNotice("Готово: у бота логотип студии и описание. В Telegram аватар может обновиться через минуту.");
    } catch (reason) {
      setError(reason instanceof Error && !(reason instanceof TypeError) ? reason.message : "Нет связи с сервером. Повторите попытку.");
    } finally {
      setBusy(false);
    }
  }

  // A bot made with «Создать бота» starts with a grey avatar: it gets the studio logo once, without a click.
  useEffect(() => {
    if (!live || !channel.managed || channel.avatarAt || !channel.logoUrl || autoBranded.current) return;
    autoBranded.current = true;
    void brand();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once per bot, when it first shows up live
  }, [live, channel.managed, channel.avatarAt, channel.logoUrl]);

  async function createBot() {
    setError("");
    setNotice("");
    // Opened before the request so the browser does not block it as a pop-up.
    const tab = window.open("", "_blank");
    setBusy(true);
    try {
      const response = await fetch(endpoint, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider: "telegram", action: "create_bot" })
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || typeof result?.url !== "string") throw new Error(result?.error || "Не удалось начать создание бота.");
      if (tab) tab.location.href = result.url;
      else window.location.href = result.url;
      setCreating(true);
    } catch (reason) {
      tab?.close();
      setError(reason instanceof Error && !(reason instanceof TypeError) ? reason.message : "Нет связи с сервером. Повторите попытку.");
    } finally {
      setBusy(false);
    }
  }
  const telegram = provider === "telegram";
  const [failedLogo, setFailedLogo] = useState<string>();
  /** A logo chosen right here for the bot avatar, when the studio has none yet (or wants another). */
  const [picked, setPicked] = useState<string>();
  const [open, setOpen] = useState(false);

  async function update(action: "connect" | "disconnect" | "settings" | "refresh", data?: FormData) {
    setError("");
    setNotice("");
    setBusy(true);
    try {
      const fields = data ? Object.fromEntries(data) : {};
      let payload: Record<string, unknown> = fields;
      if (action === "settings") {
        const parsed = partnerConnectSettingsSchema.safeParse({
          ...fields, quickReplies: String(fields.quickReplies).split("\n").map((line) => line.trim()).filter(Boolean),
          notifyStatus: data?.has("notifyStatus"), showPrices: data?.has("showPrices"),
          showShowcase: data?.has("showShowcase"), showContact: data?.has("showContact")
        });
        if (!parsed.success) throw new Error(parsed.error.issues[0]?.path[0] === "workingHours"
          ? parsed.error.issues[0].message : "Проверьте шаблоны. Допустимо до 20 ответов по 1000 символов.");
        payload = { settings: parsed.data };
      }
      const result = await requestChannels(action === "refresh" ? undefined : { provider, action, ...payload });
      if (!result) return;
      const next = result.find((item) => item.provider === provider);
      if (!next) throw new Error("Не удалось обновить состояние канала.");
      setChannel(next);
      setEditing(false);
      if (action === "settings") setNotice("Настройки сохранены.");
      if (action === "refresh" && next.status === "verifying") setNotice("Пока ждём тестовое сообщение. Проверьте статус ещё раз через несколько секунд.");
      if (next.status === "connected" || next.status === "verifying") onStarted?.(true);
    } catch (reason) {
      setError(reason instanceof Error && !(reason instanceof TypeError) ? reason.message : "Нет связи с сервером. Повторите попытку.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="min-w-0 space-y-4 rounded-2xl border border-white/[0.12] bg-gradient-to-br from-white/[0.06] to-white/[0.02] p-4 text-sm leading-6 text-white [overflow-wrap:anywhere] sm:p-5">
      <div className="flex items-start gap-3">
        <span aria-hidden className={`grid size-11 shrink-0 place-items-center rounded-xl ${telegram ? "bg-[#2aabee]/15 text-[#6fcaf6]" : "bg-[#0077ff]/15 text-[#7fb4ff]"}`}>
          {telegram ? <Send className="size-5" /> : <span className="text-[13px] font-bold tracking-tight">VK</span>}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-semibold">{telegram ? "Telegram" : "ВКонтакте"}</h3>
            <span role="status" className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${busy ? tones.verifying : tones[status]}`}>
              <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-current" />
              {busy ? "Обновление…" : statuses[status]}
            </span>
          </div>
          {externalId && <p className="mt-1 font-medium">
            {username && (telegram ? <a href={`https://t.me/${encodeURIComponent(username)}`} target="_blank" rel="noopener noreferrer" className="text-violet-200 underline underline-offset-4">@{username}</a> : username)}
            <span className="text-xs font-normal text-white/65">{username && " · "}ID {externalId}</span>
          </p>}
          <p className="mt-1 text-white/75">{telegram
            ? "Клиенты пишут боту без регистрации на сайте. Отвечайте им из кабинета."
            : "Получайте сообщения сообщества и отвечайте на них в кабинете."}</p>
        </div>
      </div>
      {status === "development" ? (
        <p className="border-t border-white/10 pt-3 text-white/75">Пока подключение недоступно. Клиенты могут оставлять заявки на витрине.</p>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={status === "connected" ? secondary + " px-4" : button} onClick={() => {
            setOpen(true);
            // Nothing connected yet and no «create bot» choice: the window opens straight on the steps.
            if ((!channel.id || status === "disconnected") && !canCreateBot) setEditing(true);
          }}>
            {status === "connected" ? "Настройки" : status === "verifying" || creating ? "Продолжить подключение" : `Подключить ${telegram ? "Telegram" : "VK"}`}
          </button>
          {(status === "error" || status === "reauth") && <span className="text-rose-200">Нужно внимание</span>}
        </div>
      )}
      {!open && error && <p role="alert" className="rounded-xl bg-rose-400/10 p-3 text-rose-200">{error}</p>}
      <Sheet open={open} onClose={() => setOpen(false)} title={telegram ? "Подключение Telegram" : "Подключение ВКонтакте"}
        icon={<span aria-hidden className={`grid size-11 shrink-0 place-items-center rounded-xl ${telegram ? "bg-[#2aabee]/15 text-[#6fcaf6]" : "bg-[#0077ff]/15 text-[#7fb4ff]"}`}>
            {telegram ? <Send className="size-5" /> : <span className="text-[13px] font-bold tracking-tight">VK</span>}
          </span>}
        status={<span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${busy ? tones.verifying : tones[status]}`}>
              <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-current" />
              {busy ? "Обновление…" : statuses[status]}
            </span>}>
        <div className="space-y-4">
      {status === "development" ? (
        <p className="border-t border-white/10 pt-3 text-white/75">Пока подключение недоступно. Клиенты могут оставлять заявки на витрине.</p>
      ) : (
        <fieldset disabled={busy} className="min-w-0 space-y-3">
          {(status === "error" || status === "reauth") && <p className="rounded-xl bg-rose-400/10 p-3 text-rose-200">
            {status === "reauth" ? "Ключ больше не действует. Замените его, чтобы возобновить переписку." : "Проверка не удалась. Проверьте права доступа и подключите канал заново."}
          </p>}
          {status === "verifying" && (
            <div className="space-y-2 rounded-xl bg-black/20 p-3">
              {!telegram && webhookUrl && <>
                <p>Остался последний шаг в VK. На вкладке <b className="text-white">Callback API</b>:</p>
                <ol className="list-decimal space-y-1 pl-5 text-white/75">
                  <li>Версия API — <b className="text-white">5.199</b>, в поле <b className="text-white">Адрес</b> вставьте адрес ниже и нажмите <b className="text-white">«Подтвердить»</b>.</li>
                  <li>На вкладке <b className="text-white">Типы событий</b> отметьте «Входящее сообщение» и «Редактирование сообщения».</li>
                </ol>
                <code className="block select-all break-all rounded-lg bg-black/30 p-2 text-violet-200">{webhookUrl}</code>
              </>}
              {startCheck ? <>
                <p>Последний шаг: откройте бота и нажмите «Запустить». Бот ответит, что проверка прошла, после этого обновите статус.</p>
                <a className={button} href={startCheck} target="_blank" rel="noopener noreferrer">Открыть @{username}</a>
              </> : testCommand && <>
                <p>Отправьте команду в личном диалоге с {telegram ? "ботом" : "сообществом"}. Дождитесь ответа и обновите статус. Не передавайте команду другим людям.</p>
                <code className="block select-all break-all text-violet-200">{testCommand}</code>
              </>}
              <button type="button" className={secondary} onClick={() => update("refresh")}>Обновить статус</button>
            </div>
          )}
          {creating && !channel.id && (
            <div className="space-y-2 rounded-xl bg-black/20 p-3">
              <p>В Telegram откроется бот ICECREAMMUSIC. Нажмите «Создать бота студии», подтвердите имя и адрес. Токен копировать не нужно: подключение настроится само.</p>
              <button type="button" className={secondary} onClick={() => update("refresh")}>Я создал бота, обновить статус</button>
            </div>
          )}
          {editing ? <Credentials telegram={telegram} cancel={() => {setEditing(false); setError(""); if (!channel.id || status === "disconnected") setOpen(false);}}
            submit={(event) => {
              event.preventDefault();
              const data = new FormData(event.currentTarget);
              event.currentTarget.reset();
              void update("connect", data);
            }} /> : (
            <div className="flex flex-wrap gap-2">
              {canCreateBot && (!channel.id || status === "disconnected") && (
                <button type="button" className={button} onClick={() => void createBot()}>Создать бота · 1 минута</button>
              )}
              <button type="button" className={channel.id || canCreateBot ? secondary : button} onClick={() => {setEditing(true); setError(""); setNotice("");}}>
                {channel.id && status !== "disconnected" ? "Заменить токен" : canCreateBot ? "У меня уже есть бот" : telegram ? "Подключить Telegram" : "Подключить VK"}
              </button>
              {channel.id && status !== "disconnected" && (
                <button type="button" className={secondary} onClick={() => {
                  if (window.confirm("Отключить канал? Новые сообщения через него перестанут поступать.")) void update("disconnect");
                }}>Отключить</button>
              )}
            </div>
          )}
          {live && !editing && (
            <div className="flex flex-wrap items-center gap-3 rounded-xl bg-black/20 p-3">
              {picked ? (
                // eslint-disable-next-line @next/next/no-img-element -- the picture the partner just chose
                <img src={picked} alt="Новый аватар бота" className="size-12 shrink-0 rounded-full border border-white/10 object-cover" />
              ) : channel.logoUrl && failedLogo !== channel.logoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element -- the partner's own uploaded logo
                <img src={channel.logoUrl} alt="Предпросмотр аватара с логотипом студии" onError={() => setFailedLogo(channel.logoUrl ?? undefined)}
                  className="size-12 shrink-0 rounded-full border border-white/10 bg-[#101322] object-contain p-[5px]" />
              ) : null}
              <p className="min-w-0 flex-[1_1_10rem] text-white/75">
                {channel.avatarAt
                  ? <>Аватар отправлен в Telegram {new Date(channel.avatarAt).toLocaleDateString("ru-RU")}. Можно поменять в любой момент.</>
                  : channel.logoUrl ? "Поставьте логотип студии на аватар бота и добавьте описание." : "Выберите картинку для аватара бота: логотип студии или фото. Подойдёт JPG или PNG."}
              </p>
              <div className="flex flex-wrap gap-2">
                {channel.logoUrl && !picked && (
                  <button type="button" className={secondary} onClick={() => void brand()}>
                    {channel.avatarAt ? "Обновить аватар" : "Поставить логотип"}
                  </button>
                )}
                <label className={(channel.logoUrl && !picked ? secondary : button) + " inline-flex cursor-pointer items-center px-4"}>
                  {channel.logoUrl || picked ? "Другая картинка" : "Загрузить картинку"}
                  <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(event) => {
                    const file = event.currentTarget.files?.[0];
                    event.currentTarget.value = "";
                    if (file) void brand(file);
                  }} />
                </label>
              </div>
            </div>
          )}
          {!onboarding && status === "connected" && !editing && <Preferences channel={channel} submit={(event) => {
            event.preventDefault();
            void update("settings", new FormData(event.currentTarget));
          }} />}
        </fieldset>
      )}
      {error && <p role="alert" className="rounded-xl bg-rose-400/10 p-3 text-rose-200">{error}</p>}
      {notice && <p role="status" className="text-violet-200">{notice}</p>}
        </div>
      </Sheet>
    </article>
  );
}

export function PartnerConnectChannels({ onboarding = false, onStarted }: {
  onboarding?: boolean; onStarted?: (started: boolean) => void;
}) {
  const [channels, setChannels] = useState<Channel[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    requestChannels(undefined, controller.signal).then((result) => {
      if (controller.signal.aborted || !result) return;
      setChannels(result);
      onStarted?.(result.some(({status}) => status === "connected" || status === "verifying"));
    }).catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    });
    return () => controller.abort();
  }, [attempt, onStarted]);

  if (failed) return <div className="space-y-2">
    <p role="alert">Не удалось загрузить каналы связи.</p>
    <button className={secondary} type="button" onClick={() => {setFailed(false); setAttempt(attempt + 1);}}>Повторить</button>
  </div>;
  if (!channels) return <p role="status">Загружаем каналы связи…</p>;
  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,20rem),1fr))] items-start gap-4">
      {channels.map((channel) => <ChannelCard key={channel.provider} initial={channel} onboarding={onboarding} onStarted={onStarted} />)}
    </div>
  );
}
