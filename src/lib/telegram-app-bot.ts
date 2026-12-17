import { formatRubCurrency } from "@/lib/currency-format";
import type { ImageDimensions } from "@/lib/image-dimensions";
import { composeSupportBody } from "@/lib/support-attachments";
import type { MiniAppDestination } from "@/lib/telegram-mini-app-destinations";

// What the cabinet bot answers. Replies go back in the webhook response itself ({ method, ... }),
// so the production server does not have to call api.telegram.org for them.
//
// The chat is one message that changes in place: the menu buttons switch it to the balance,
// releases or smart links and back (editMessageText), like screens of an app. Anything that
// needs more room opens the cabinet as a Mini App.

interface TelegramEntity {
  type?: string;
  url?: string;
}

/** The message a user replied to, or the one a pressed button sits under. */
export interface TelegramPhotoSize {
  file_id?: string;
  width?: number;
  height?: number;
  file_size?: number;
}

interface TelegramRepliedMessage {
  message_id?: number;
  text?: string;
  caption?: string;
  photo?: TelegramPhotoSize[];
  entities?: TelegramEntity[];
  caption_entities?: TelegramEntity[];
}

export interface TelegramDocument {
  file_id?: string;
  file_name?: string;
  mime_type?: string;
  file_size?: number;
}

export interface TelegramUpdate {
  update_id?: number;
  message?: {
    message_id?: number;
    chat?: { id?: number; type?: string };
    from?: { id?: number; first_name?: string };
    text?: string;
    caption?: string;
    photo?: TelegramPhotoSize[];
    document?: TelegramDocument;
    reply_to_message?: TelegramRepliedMessage;
  };
  callback_query?: {
    id?: string;
    from?: { id?: number; first_name?: string };
    message?: TelegramRepliedMessage & {
      chat?: { id?: number; type?: string };
      reply_to_message?: TelegramRepliedMessage;
    };
    data?: string;
  };
  inline_query?: {
    id?: string;
    from?: { id?: number };
    query?: string;
  };
}

export type TelegramReply = Record<string, unknown> & { method: string };

export interface AppBotReleaseLine {
  title: string;
  artist: string;
  statusLabel: string;
  upc: string | null;
}

export interface AppBotSmartLink {
  title: string;
  artist: string;
  url: string;
}

export interface AppBotBalance {
  /** Agreed money minus payouts in progress. */
  available: number;
  /** Payout requests not paid yet. */
  onPayout: number;
  /** Reports waiting for the artist to confirm them. */
  awaitingConfirmation: number;
}

export interface AppBotUser {
  id: string;
  name: string | null;
}

/** What the main screen shows on top: the latest release, money, open support threads. */
export interface AppBotHomeSummary {
  lastRelease: AppBotReleaseLine | null;
  available: number | null;
  openTickets: number;
}

/** A released track the artist can drop into any chat as a card (inline mode). */
export interface AppBotShareCard {
  id: string;
  title: string;
  artist: string;
  url: string;
  coverUrl: string | null;
}

export interface CoverVerdict {
  ok: boolean;
  problems: string[];
  width: number | null;
  height: number | null;
}

export type SupportSendResult = "sent" | "closed" | "not_found";

export interface AppBotDeps {
  /** The welcome banner (/start comes as a photo with the menu under it); none → plain text. */
  welcomePhotoUrl?: string | null;
  /** Opens the Mini App on a cabinet section. */
  miniAppUrl: (to: MiniAppDestination) => string;
  /** The cabinet linked to this Telegram account, if any. */
  findUserByTelegram: (telegramUserId: string) => Promise<AppBotUser | null>;
  /** Latest releases past the draft stage, and how many drafts there are. */
  listRecentReleases: (userId: string) => Promise<{ releases: AppBotReleaseLine[]; drafts: number }>;
  listSmartLinks: (userId: string) => Promise<AppBotSmartLink[]>;
  /** null when finance data cannot be read right now. */
  getBalance: (userId: string) => Promise<AppBotBalance | null>;
  /** Top of the main screen; without it the menu only greets. */
  getHomeSummary?: (userId: string) => Promise<AppBotHomeSummary>;
  getCareer?: (userId: string) => Promise<{ text: string; url: string; passportUrl?: string } | null>;
  /** Adds the artist's text to their ticket. */
  sendSupportMessage?: (userId: string, ticketId: string, text: string) => Promise<SupportSendResult>;
  /** Opens a new ticket with the artist's text; null when support storage is down. */
  openSupportTicket?: (userId: string, text: string) => Promise<{ id: string } | null>;
  /** Downloads a file sent to the bot and checks it as a cover; null when it cannot be read. */
  checkCover?: (file: TelegramDocument) => Promise<CoverVerdict | null>;
  /** A photo the artist sent for support: stored like a site screenshot; returns its storage key. */
  saveSupportPhoto?: (userId: string, photo: TelegramPhotoSize) => Promise<string | null>;
  /** Released tracks with smart links, for cards in other chats. */
  listShareCards?: (userId: string) => Promise<AppBotShareCard[]>;
  /** Inline mode is on in BotFather: the menu offers "Поделиться релизом". */
  inlineSharing?: boolean;
}

type InlineButton =
  | { text: string; web_app: { url: string } }
  | { text: string; callback_data: string }
  | { text: string; switch_inline_query: string }
  | { text: string; url: string };
type Keyboard = { inline_keyboard: InlineButton[][] };

export const APP_BOT_SCREENS = ["menu", "balance", "releases", "links", "support", "career"] as const;
export type AppBotScreen = (typeof APP_BOT_SCREENS)[number];

interface Screen {
  text: string;
  keyboard: Keyboard;
}

function appButton(deps: AppBotDeps, text: string, to: MiniAppDestination): InlineButton {
  return { text, web_app: { url: deps.miniAppUrl(to) } };
}

const BACK: InlineButton = { text: "‹ Меню", callback_data: "menu" };

/** The label's news channel: new features, contests, releases of the week. */
export const NEWS_CHANNEL_URL = "https://t.me/icecreammusicnews";
const NEWS_BUTTON: InlineButton = { text: "📣 Новости ICECREAMMUSIC", url: NEWS_CHANNEL_URL };

function escapeHtml(value: string): string {
  return value.replace(/&/gu, "&amp;").replace(/</gu, "&lt;").replace(/>/gu, "&gt;");
}

function menuKeyboard(deps: AppBotDeps): Keyboard {
  return {
    inline_keyboard: [
      [appButton(deps, "🚀 Выпустить релиз", "new")],
      [
        { text: "💰 Баланс", callback_data: "balance" },
        { text: "📀 Релизы", callback_data: "releases" }
      ],
      [
        { text: "🔗 Смарт-линки", callback_data: "links" },
        { text: "💬 Поддержка", callback_data: "support" }
      ],
      ...(deps.getCareer ? [[{ text: "🏆 Моя карьера", callback_data: "career" }]] : []),
      ...(deps.inlineSharing ? [[{ text: "📤 Поделиться релизом в чате", switch_inline_query: "" }]] : []),
      [NEWS_BUTTON],
      [appButton(deps, "👤 Открыть кабинет", "home")]
    ]
  };
}

export const APP_BOT_WELCOME = [
  "<b>ICECREAMMUSIC в Telegram</b> 🍦",
  "",
  "Выпускайте музыку на 150+ площадок прямо отсюда:",
  "— релиз за пару минут с телефона;",
  "— статусы модерации, UPC и смарт-линки в чате;",
  "— баланс и вывод денег;",
  "— поддержка в один тап.",
  "",
  "Новости, конкурсы и фишки — в канале @icecreammusicnews.",
  "",
  "Нажмите «Открыть кабинет» — войти можно через Telegram, без пароля."
].join("\n");

/** The lines under the greeting: latest release, money and open support threads at a glance. */
export function formatHomeSummary(summary: AppBotHomeSummary): string {
  const lines: string[] = [];
  if (summary.lastRelease) {
    const release = summary.lastRelease;
    const name = release.artist ? `${release.artist} — ${release.title}` : release.title;
    lines.push(`📀 <b>${escapeHtml(name)}</b>`, `${escapeHtml(release.statusLabel)}`);
  }
  if (summary.available !== null) lines.push(`💰 Доступно к выводу: <b>${formatRubCurrency(summary.available)}</b>`);
  if (summary.openTickets > 0) lines.push(`💬 Открытых обращений: ${summary.openTickets}`);
  return lines.join("\n");
}

async function menuScreen(deps: AppBotDeps, user: AppBotUser | null): Promise<Screen> {
  if (!user) return { text: APP_BOT_WELCOME, keyboard: menuKeyboard(deps) };
  const greeting = user.name?.trim() ? `С возвращением, ${escapeHtml(user.name.trim())}!` : "С возвращением!";
  const summary = deps.getHomeSummary ? await deps.getHomeSummary(user.id).catch(() => null) : null;
  const body = summary ? formatHomeSummary(summary) : "";
  return {
    text: [`<b>${greeting}</b> 🍦`, "", body || "Что делаем сегодня?"].join("\n"),
    keyboard: menuKeyboard(deps)
  };
}

function notLinkedScreen(deps: AppBotDeps): Screen {
  return {
    text: [
      "<b>Кабинет ещё не подключён</b>",
      "",
      "Откройте кабинет кнопкой ниже: создайте новый или войдите в свой — Telegram привяжется, и здесь появятся баланс, релизы и смарт-линки."
    ].join("\n"),
    keyboard: {
      inline_keyboard: [[appButton(deps, "👤 Открыть кабинет", "home")], [NEWS_BUTTON], [BACK]]
    }
  };
}

function pluralDrafts(count: number): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return "черновик";
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return "черновика";
  return "черновиков";
}

export function formatReleaseStatusList(lines: AppBotReleaseLine[], drafts = 0): string {
  const draftLine = drafts > 0 ? `📝 Ещё ${drafts} ${pluralDrafts(drafts)} — продолжить можно в кабинете.` : "";
  if (lines.length === 0) {
    return [
      "<b>📀 Релизы</b>",
      "",
      drafts > 0
        ? "Отправленных релизов пока нет."
        : "Релизов пока нет. Нажмите «Выпустить релиз» — мастер займёт пару минут.",
      draftLine
    ]
      .filter(Boolean)
      .join("\n");
  }
  const rows = lines.map((line) => {
    const name = line.artist ? `${line.artist} — ${line.title}` : line.title;
    const upc = line.upc ? `\nUPC <code>${escapeHtml(line.upc)}</code>` : "";
    return `<b>${escapeHtml(name)}</b>\n${escapeHtml(line.statusLabel)}${upc}`;
  });
  return ["<b>📀 Последние релизы</b>", "", rows.join("\n\n"), ...(draftLine ? ["", draftLine] : [])].join("\n");
}

export function formatSmartLinks(links: AppBotSmartLink[]): string {
  if (links.length === 0) {
    return "<b>🔗 Смарт-линки</b>\n\nСмарт-линк появится, когда релиз примут на модерации. Его можно сразу отправлять слушателям.";
  }
  const rows = links.map((link) => {
    const name = link.artist ? `${link.artist} — ${link.title}` : link.title;
    // The href is percent-encoded (Cyrillic slugs), the text stays readable.
    let label = link.url;
    try {
      label = decodeURI(link.url);
    } catch {
      // keep as is
    }
    return `<b>${escapeHtml(name)}</b>\n<a href="${escapeHtml(encodeURI(label))}">${escapeHtml(label)}</a>`;
  });
  return ["<b>🔗 Смарт-линки</b>", "Ссылки можно сразу пересылать слушателям.", "", rows.join("\n\n")].join("\n");
}

export function formatBalance(balance: AppBotBalance): string {
  const lines = ["<b>💰 Баланс</b>", "", `Доступно к выводу: <b>${formatRubCurrency(balance.available)}</b>`];
  if (balance.onPayout > 0) lines.push(`На выводе: ${formatRubCurrency(balance.onPayout)}`);
  if (balance.awaitingConfirmation > 0) {
    lines.push(
      "",
      `Ждут вашего подтверждения отчёты на ${formatRubCurrency(balance.awaitingConfirmation)} — подтвердите их в кабинете, и деньги станут доступны.`
    );
  }
  lines.push("", "Роялти начисляются по отчётам площадок раз в квартал.");
  return lines.join("\n");
}

export const SUPPORT_PROMPT_TITLE = "✍️ Новое обращение";

function supportScreen(deps: AppBotDeps): Screen {
  return {
    text: [
      "<b>💬 Поддержка</b>",
      "",
      "Пишите прямо сюда: ответ команды придёт в этот чат.",
      "Чтобы продолжить переписку, ответьте на сообщение поддержки (свайп влево по нему)."
    ].join("\n"),
    keyboard: {
      inline_keyboard: [
        [{ text: "✍️ Написать в поддержку", callback_data: "support_new" }],
        [appButton(deps, "📂 Все обращения", "support")],
        [BACK]
      ]
    }
  };
}

async function screenFor(name: AppBotScreen, user: AppBotUser | null, deps: AppBotDeps): Promise<Screen> {
  if (name === "menu") return menuScreen(deps, user);
  if (!user) return notLinkedScreen(deps);
  if (name === "support") return supportScreen(deps);
  if (name === "career") {
    const career = await deps.getCareer?.(user.id);
    return {
      text: career?.text ?? "Карьерная статистика сейчас недоступна.",
      keyboard: { inline_keyboard: career
        ? [[{ text: "🏆 Моя карьера", web_app: { url: career.url } }],
          ...(career.passportUrl ? [[{ text: "Карьерный паспорт", url: career.passportUrl }]] : []), [BACK]]
        : [[BACK]] }
    };
  }

  if (name === "releases") {
    const { releases, drafts } = await deps.listRecentReleases(user.id);
    return {
      text: formatReleaseStatusList(releases, drafts),
      keyboard: {
        inline_keyboard: [[appButton(deps, "📀 Все релизы", "releases"), appButton(deps, "🚀 Новый", "new")], [BACK]]
      }
    };
  }
  if (name === "links") {
    return {
      text: formatSmartLinks(await deps.listSmartLinks(user.id)),
      keyboard: {
        inline_keyboard: [[appButton(deps, "🔗 Настроить смарт-линки", "links")], [BACK]]
      }
    };
  }
  const balance = await deps.getBalance(user.id);
  return {
    text: balance
      ? formatBalance(balance)
      : "<b>💰 Баланс</b>\n\nФинансы сейчас недоступны, попробуйте через пару минут.",
    keyboard: {
      inline_keyboard: [
        [appButton(deps, balance && balance.available > 0 ? "💸 Вывести деньги" : "💰 Финансы и отчёты", "finance")],
        [BACK]
      ]
    }
  };
}

function sendScreen(chatId: number, screen: Screen): TelegramReply {
  return {
    method: "sendMessage",
    chat_id: chatId,
    text: screen.text,
    parse_mode: "HTML",
    link_preview_options: { is_disabled: true },
    reply_markup: screen.keyboard
  };
}

/** Telegram's limit for a photo caption. */
const CAPTION_LIMIT = 1024;

function captionLength(html: string): number {
  return html.replace(/<[^>]+>/gu, "").replace(/&(lt|gt|amp);/gu, "x").length;
}

function sendWelcome(chatId: number, screen: Screen, photoUrl: string): TelegramReply {
  return {
    method: "sendPhoto",
    chat_id: chatId,
    photo: photoUrl,
    caption: screen.text,
    parse_mode: "HTML",
    reply_markup: screen.keyboard
  };
}

function editScreen(chatId: number, messageId: number, screen: Screen, isPhoto = false): TelegramReply {
  // The welcome banner keeps its picture: the caption under it changes. A screen too long for a
  // caption (many smart links) comes as a new message instead.
  if (isPhoto) {
    if (captionLength(screen.text) > CAPTION_LIMIT) return sendScreen(chatId, screen);
    return {
      method: "editMessageCaption",
      chat_id: chatId,
      message_id: messageId,
      caption: screen.text,
      parse_mode: "HTML",
      reply_markup: screen.keyboard
    };
  }
  return {
    method: "editMessageText",
    chat_id: chatId,
    message_id: messageId,
    text: screen.text,
    parse_mode: "HTML",
    link_preview_options: { is_disabled: true },
    reply_markup: screen.keyboard
  };
}

const COMMAND_SCREENS: Record<string, AppBotScreen> = {
  "/start": "menu",
  "/menu": "menu",
  "/balance": "balance",
  "/releases": "releases",
  "/status": "releases",
  "/links": "links",
  "/support": "support",
  "/career": "career"
};

const UUID_IN_TICKET_LINK = /[?&]ticket=([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/iu;

/** The ticket a support message in the chat belongs to: its "Открыть переписку" link carries the id. */
/** The photo size to keep for support: the biggest one with the long side ≤ 1600 px (Telegram sends several). */
export function pickSupportPhoto(sizes: TelegramPhotoSize[] | undefined): TelegramPhotoSize | null {
  const usable = (sizes ?? []).filter((size) => size.file_id);
  if (!usable.length) return null;
  const side = (size: TelegramPhotoSize) => Math.max(size.width ?? 0, size.height ?? 0);
  const fitting = usable.filter((size) => side(size) <= 1600);
  const pool = fitting.length ? fitting : usable;
  return pool.reduce((best, size) => (side(size) > side(best) ? size : best));
}

/** The support message body from a chat message: its text or caption plus the photo, if any. */
async function supportBodyFrom(
  message: Pick<TelegramRepliedMessage, "text" | "caption" | "photo"> | undefined,
  userId: string,
  deps: AppBotDeps
): Promise<string> {
  const text = (message?.text ?? message?.caption ?? "").trim().slice(0, 3800);
  const photo = pickSupportPhoto(message?.photo);
  const key = photo && deps.saveSupportPhoto ? await deps.saveSupportPhoto(userId, photo) : null;
  return composeSupportBody(text, key ? [key] : []);
}

export function ticketIdFromMessage(message: TelegramRepliedMessage | undefined): string | null {
  const entities = [...(message?.entities ?? []), ...(message?.caption_entities ?? [])];
  for (const entity of entities) {
    const match = entity.url ? UUID_IN_TICKET_LINK.exec(entity.url) : null;
    if (match) return match[1].toLowerCase();
  }
  return null;
}

function isSupportPrompt(message: TelegramRepliedMessage | undefined): boolean {
  return (message?.text ?? "").startsWith(SUPPORT_PROMPT_TITLE);
}

/** Same limits as the release wizard: JPG/PNG/WEBP/GIF, up to 20 MB, 1400–6000 px, square. */
export const COVER_RULES = { minPx: 1400, maxPx: 6000, maxBytes: 20 * 1024 * 1024 } as const;

export function evaluateCover(input: { dims: ImageDimensions | null; sizeBytes: number }): CoverVerdict {
  const { dims } = input;
  if (!dims) {
    return { ok: false, problems: ["Не получилось прочитать картинку. Нужен JPG, PNG, WEBP или GIF."], width: null, height: null };
  }
  const problems: string[] = [];
  if (input.sizeBytes > COVER_RULES.maxBytes) problems.push("Файл больше 20 МБ.");
  if (dims.width !== dims.height) problems.push(`Обложка не квадратная (${dims.width}×${dims.height}). Площадки принимают только квадрат.`);
  if (Math.min(dims.width, dims.height) < COVER_RULES.minPx) problems.push(`Слишком маленькая: нужно не меньше ${COVER_RULES.minPx}×${COVER_RULES.minPx}, лучше 3000×3000.`);
  if (Math.max(dims.width, dims.height) > COVER_RULES.maxPx) problems.push(`Слишком большая: максимум ${COVER_RULES.maxPx}×${COVER_RULES.maxPx}.`);
  return { ok: problems.length === 0, problems, width: dims.width, height: dims.height };
}

export function formatCoverVerdict(verdict: CoverVerdict): string {
  const size = verdict.width && verdict.height ? ` ${verdict.width}×${verdict.height}` : "";
  if (verdict.ok) {
    return [
      `<b>✅ Обложка подходит</b>${size}`,
      "",
      "Размер и формат в порядке. Перед загрузкой проверьте сами: на обложке нет ссылок, логотипов площадок, контактов и чужих брендов — за это модерация возвращает чаще всего."
    ].join("\n");
  }
  return [`<b>❌ Обложку вернут на модерации</b>${size}`, "", ...verdict.problems.map((line) => `• ${escapeHtml(line)}`)].join("\n");
}

export function buildShareResults(cards: AppBotShareCard[], query: string): Record<string, unknown>[] {
  const q = query.trim().toLocaleLowerCase("ru");
  return cards
    .filter((card) => !q || `${card.artist} ${card.title}`.toLocaleLowerCase("ru").includes(q))
    .slice(0, 20)
    .map((card) => {
      const name = card.artist ? `${card.artist} — ${card.title}` : card.title;
      return {
        type: "article",
        id: card.id.slice(0, 64),
        title: name,
        description: "Смарт-ссылка: все площадки в одном месте",
        ...(card.coverUrl ? { thumbnail_url: card.coverUrl } : {}),
        input_message_content: {
          message_text: `<b>${escapeHtml(name)}</b>\n🎧 Слушайте на любимой площадке:\n${escapeHtml(card.url)}`,
          parse_mode: "HTML",
          link_preview_options: { url: card.url, prefer_large_media: true, show_above_text: true }
        },
        reply_markup: { inline_keyboard: [[{ text: "🎧 Слушать", url: card.url }]] }
      };
    });
}

function textReply(chatId: number, text: string, keyboard?: Keyboard, replyTo?: number): TelegramReply {
  return {
    method: "sendMessage",
    chat_id: chatId,
    text,
    parse_mode: "HTML",
    link_preview_options: { is_disabled: true },
    ...(replyTo ? { reply_parameters: { message_id: replyTo, allow_sending_without_reply: true } } : {}),
    ...(keyboard ? { reply_markup: keyboard } : {})
  };
}

function supportPrompt(chatId: number): TelegramReply {
  return {
    method: "sendMessage",
    chat_id: chatId,
    text: `${SUPPORT_PROMPT_TITLE}\n\nОпишите вопрос одним сообщением — команда ответит сюда же.`,
    reply_markup: { force_reply: true, input_field_placeholder: "Ваш вопрос…" }
  };
}

const TO_MENU: Keyboard = { inline_keyboard: [[BACK]] };

async function handleInlineQuery(update: TelegramUpdate, deps: AppBotDeps): Promise<TelegramReply | null> {
  const inline = update.inline_query;
  if (!inline?.id || typeof inline.from?.id !== "number") return null;
  const user = await deps.findUserByTelegram(String(inline.from.id));
  if (!user || !deps.listShareCards) {
    return {
      method: "answerInlineQuery",
      inline_query_id: inline.id,
      results: [],
      cache_time: 0,
      is_personal: true,
      button: { text: "Подключить кабинет ICECREAMMUSIC", start_parameter: "share" }
    };
  }
  return {
    method: "answerInlineQuery",
    inline_query_id: inline.id,
    results: buildShareResults(await deps.listShareCards(user.id), inline.query ?? ""),
    cache_time: 30,
    is_personal: true
  };
}

/** The reply for one update, or null when the bot stays silent. */
export async function handleAppBotUpdate(update: TelegramUpdate, deps: AppBotDeps): Promise<TelegramReply | null> {
  if (update.inline_query) return handleInlineQuery(update, deps);

  const callback = update.callback_query;
  if (callback) {
    const chatId = callback.message?.chat?.id;
    const messageId = callback.message?.message_id;
    const fromId = callback.from?.id;
    // Inline web_app buttons only work in private chats, so the bot only answers there.
    if (callback.message?.chat?.type !== "private" || typeof chatId !== "number" || typeof fromId !== "number")
      return null;

    if (callback.data === "support_new") return supportPrompt(chatId);
    if (callback.data === "support_send" || callback.data === "support_cancel") {
      const user = await deps.findUserByTelegram(String(fromId));
      const original = callback.message?.reply_to_message;
      const hasContent = Boolean(original?.text?.trim() || original?.caption?.trim() || original?.photo?.length);
      if (callback.data === "support_cancel" || !user || !hasContent || !deps.openSupportTicket) {
        const screen = await screenFor("menu", user, deps);
        return typeof messageId === "number" ? editScreen(chatId, messageId, screen) : sendScreen(chatId, screen);
      }
      const body = await supportBodyFrom(original, user.id, deps);
      const ticket = body ? await deps.openSupportTicket(user.id, body) : null;
      const done = ticket
        ? "<b>✅ Обращение отправлено</b>\n\nКоманда ответит сюда же. Чтобы дописать, ответьте на сообщение поддержки."
        : "Поддержка сейчас недоступна. Попробуйте через пару минут или напишите в кабинете.";
      return typeof messageId === "number"
        ? editScreen(chatId, messageId, { text: done, keyboard: TO_MENU })
        : textReply(chatId, done, TO_MENU);
    }

    const name = APP_BOT_SCREENS.find((screen) => screen === callback.data);
    if (!name)
      return {
        method: "answerCallbackQuery",
        callback_query_id: callback.id ?? ""
      };
    const screen = await screenFor(name, await deps.findUserByTelegram(String(fromId)), deps);
    const isPhoto = Array.isArray(callback.message?.photo) && callback.message.photo.length > 0;
    return typeof messageId === "number" ? editScreen(chatId, messageId, screen, isPhoto) : sendScreen(chatId, screen);
  }

  const message = update.message;
  const chatId = message?.chat?.id;
  const fromId = message?.from?.id;
  if (!message || message.chat?.type !== "private" || typeof chatId !== "number" || typeof fromId !== "number")
    return null;

  const text = (message.text ?? "").trim();
  const command = text.startsWith("/") ? (text.split(/\s+/u)[0]?.replace(/@\w+$/u, "").toLowerCase() ?? "") : "";
  if (command === "/news") {
    return sendScreen(chatId, {
      text: "<b>📣 Новости ICECREAMMUSIC</b>\n\nНовые функции, конкурсы, подборки и полезное для артистов — подпишитесь, чтобы ничего не пропустить.",
      keyboard: { inline_keyboard: [[{ text: "Подписаться на канал", url: NEWS_CHANNEL_URL }], [BACK]] }
    });
  }
  if (command === "/new") {
    return sendScreen(chatId, {
      text: "Откройте мастер релиза — обложка, треки и площадки в одном месте.",
      keyboard: {
        inline_keyboard: [[appButton(deps, "🚀 Выпустить релиз", "new")]]
      }
    });
  }
  if (command) {
    // Known commands open their screen; anything else shows the menu (with the banner on /start).
    const name = COMMAND_SCREENS[command] ?? "menu";
    const screen = await screenFor(name, await deps.findUserByTelegram(String(fromId)), deps);
    if (name === "menu" && command === "/start" && deps.welcomePhotoUrl)
      return sendWelcome(chatId, screen, deps.welcomePhotoUrl);
    return sendScreen(chatId, screen);
  }

  // A file: checked as a cover. A compressed photo cannot be checked — Telegram shrinks it.
  if (message.document) {
    const isImage = (message.document.mime_type ?? "").startsWith("image/");
    if (!isImage || !deps.checkCover) {
      return textReply(chatId, "Пришлите обложку картинкой-файлом (JPG или PNG) — проверю размер и формат.", undefined, message.message_id);
    }
    const verdict = await deps.checkCover(message.document);
    return textReply(
      chatId,
      verdict ? formatCoverVerdict(verdict) : "Не получилось скачать файл. Попробуйте ещё раз через минуту.",
      { inline_keyboard: [[appButton(deps, "🚀 Выпустить релиз", "new")], [BACK]] },
      message.message_id
    );
  }
  // A compressed photo is a screenshot for support (a cover is checked only as a file).
  const isPhoto = Array.isArray(message.photo) && message.photo.length > 0;
  if (!text && !isPhoto) return null;

  const user = await deps.findUserByTelegram(String(fromId));
  if (!user) return sendScreen(chatId, notLinkedScreen(deps));

  // A reply to a support message continues that ticket; a reply to the prompt opens a new one.
  const ticketId = ticketIdFromMessage(message.reply_to_message);
  if (ticketId && deps.sendSupportMessage) {
    const result = await deps.sendSupportMessage(user.id, ticketId, await supportBodyFrom(message, user.id, deps));
    if (result === "sent") return textReply(chatId, "✅ Отправили в поддержку. Ответ придёт сюда.", undefined, message.message_id);
    return textReply(
      chatId,
      result === "closed" ? "Это обращение уже закрыто. Отправить вопрос новым обращением?" : "Обращение не найдено. Отправить вопрос новым обращением?",
      {
        inline_keyboard: [
          [
            { text: "✅ Отправить", callback_data: "support_send" },
            { text: "✖️ Не нужно", callback_data: "support_cancel" }
          ]
        ]
      },
      message.message_id
    );
  }
  if (isSupportPrompt(message.reply_to_message) && deps.openSupportTicket) {
    const ticket = await deps.openSupportTicket(user.id, await supportBodyFrom(message, user.id, deps));
    return textReply(
      chatId,
      ticket
        ? "<b>✅ Обращение отправлено</b>\n\nКоманда ответит сюда же. Чтобы дописать, ответьте на сообщение поддержки."
        : "Поддержка сейчас недоступна. Попробуйте через пару минут или напишите в кабинете.",
      TO_MENU,
      message.message_id
    );
  }

  // Anything else: offer to send it to support; the text or photo stays in the message the buttons answer.
  return textReply(
    chatId,
    isPhoto
      ? "Отправить этот скриншот в поддержку?\n\n<i>Если это обложка — пришлите её файлом (📎 → Файл), проверю размер.</i>"
      : "Отправить это сообщение в поддержку?",
    {
      inline_keyboard: [
        [
          { text: "✅ Отправить", callback_data: "support_send" },
          { text: "✖️ Не нужно", callback_data: "support_cancel" }
        ]
      ]
    },
    message.message_id
  );
}
