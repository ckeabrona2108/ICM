const DEFAULT_TELEGRAM_API_BASE = "https://api.telegram.org";
const TELEGRAM_REQUEST_TIMEOUT_MS = 10_000;
const TELEGRAM_MAX_ATTEMPTS = 3;
const TELEGRAM_MAX_RETRY_AFTER_SECONDS = 30;
// Telegram rejects messages over 4096 characters; support tickets allow up to 6000.
const TELEGRAM_MAX_TEXT_LENGTH = 4000;
const TELEGRAM_REPLY_SNIPPET_LENGTH = 500;

export interface TelegramNewTicketNotificationPayload {
  ticketId: string;
  subject: string;
  userName: string;
  userEmail: string;
  createdAt: Date;
  firstMessage: string;
}

export interface TelegramTicketReplyNotificationPayload {
  ticketId: string;
  subject: string;
  userName: string;
  userEmail: string;
  message: string;
}

export interface TelegramContractSignedNotificationPayload {
  userId: string;
  userName: string | null;
  userEmail: string;
}

export interface TelegramReleaseModerationNotificationPayload {
  releaseTitle: string;
  artistName: string;
  /** Sent when a release that waited for payment was paid and only now enters the queue. */
  paid?: boolean;
  /** Performers without a card on the stores yet. */
  newArtists?: string[];
}

function resolveAppUrl(): string {
  return (
    process.env.NEXT_PUBLIC_APP_URL?.trim() ||
    process.env.NEXTAUTH_URL?.trim() ||
    "http://localhost:3000"
  );
}

// `docker run --env-file` keeps quotes literally, so `TELEGRAM_BOT_TOKEN="123:…"` arrives with them.
function readEnv(name: string): string {
  return (process.env[name]?.trim() ?? "").replace(/^(["'])(.*)\1$/u, "$2").trim();
}

function getTelegramConfig():
  | { token: string; chatId: string; apiBase: string; relaySecret: string | null }
  | null {
  const token = readEnv("TELEGRAM_BOT_TOKEN");
  const chatId = readEnv("TELEGRAM_ADMIN_CHAT_ID");

  if (!token || !chatId) {
    return null;
  }

  // The production server cannot reach api.telegram.org directly, so it can send
  // through a relay (Cloudflare Worker) that checks TELEGRAM_RELAY_SECRET.
  const apiBase = (readEnv("TELEGRAM_API_BASE") || DEFAULT_TELEGRAM_API_BASE).replace(/\/+$/, "");
  const relaySecret = readEnv("TELEGRAM_RELAY_SECRET") || null;

  return { token, chatId, apiBase, relaySecret };
}

export function trimTelegramText(text: string): string {
  if (text.length <= TELEGRAM_MAX_TEXT_LENGTH) return text;
  return `${text.slice(0, TELEGRAM_MAX_TEXT_LENGTH - 1)}…`;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function readRetryAfterSeconds(payload: string): number | null {
  try {
    const parsed = JSON.parse(payload) as { parameters?: { retry_after?: unknown } };
    const value = parsed.parameters?.retry_after;
    return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
  } catch {
    return null;
  }
}

export async function sendTelegramMessage(text: string): Promise<boolean> {
  const config = getTelegramConfig();
  if (!config) {
    console.warn("[telegram] notification skipped: TELEGRAM_BOT_TOKEN or TELEGRAM_ADMIN_CHAT_ID is not configured.");
    return false;
  }

  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (config.relaySecret) {
    headers["X-Relay-Secret"] = config.relaySecret;
  }
  const body = JSON.stringify({
    chat_id: config.chatId,
    text: trimTelegramText(text),
    disable_web_page_preview: true
  });

  let lastError: Error | null = null;
  for (let attempt = 1; attempt <= TELEGRAM_MAX_ATTEMPTS; attempt += 1) {
    let retryDelayMs = 1000 * 2 ** (attempt - 1);
    try {
      const response = await fetch(`${config.apiBase}/bot${config.token}/sendMessage`, {
        method: "POST",
        headers,
        body,
        signal: AbortSignal.timeout(TELEGRAM_REQUEST_TIMEOUT_MS)
      });

      if (response.ok) {
        return true;
      }

      const payload = await response.text().catch(() => "");
      lastError = new Error(
        `[telegram] sendMessage failed: ${response.status} ${response.statusText} ${payload}`.trim()
      );
      if (response.status === 429) {
        const retryAfter = readRetryAfterSeconds(payload);
        if (retryAfter !== null) {
          if (retryAfter > TELEGRAM_MAX_RETRY_AFTER_SECONDS) break;
          retryDelayMs = retryAfter * 1000;
        }
      } else if (response.status < 500) {
        // Bad token, wrong chat or rejected relay secret: retrying will not help.
        break;
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      lastError = new Error(`[telegram] sendMessage failed: ${message}`);
    }

    if (attempt < TELEGRAM_MAX_ATTEMPTS) {
      await sleep(retryDelayMs);
    }
  }

  throw lastError ?? new Error("[telegram] sendMessage failed");
}

export async function notifyAdminNewSupportTicket(
  payload: TelegramNewTicketNotificationPayload
): Promise<boolean> {
  return sendTelegramMessage(buildAdminNewSupportTicketTelegramText(payload));
}

export function buildAdminSupportTicketReplyTelegramText(
  payload: TelegramTicketReplyNotificationPayload
): string {
  const adminUrl = `${resolveAppUrl().replace(/\/$/, "")}/admin/support/tickets/${payload.ticketId}`;
  const message = payload.message.trim();
  const snippet =
    message.length > TELEGRAM_REPLY_SNIPPET_LENGTH
      ? `${message.slice(0, TELEGRAM_REPLY_SNIPPET_LENGTH - 1)}…`
      : message;

  return [
    "Новый ответ в тикете",
    "",
    `Тикет: #${payload.ticketId}`,
    `Тема: ${payload.subject}`,
    `Пользователь: ${payload.userName}`,
    `Email: ${payload.userEmail}`,
    "",
    "Сообщение:",
    snippet,
    "",
    "Ответить в админ-панели:",
    adminUrl
  ].join("\n");
}

export async function notifyAdminSupportTicketReply(
  payload: TelegramTicketReplyNotificationPayload
): Promise<boolean> {
  return sendTelegramMessage(buildAdminSupportTicketReplyTelegramText(payload));
}

export function buildAdminNewSupportTicketTelegramText(
  payload: TelegramNewTicketNotificationPayload
): string {
  const adminUrl = `${resolveAppUrl().replace(/\/$/, "")}/admin/support/tickets/${payload.ticketId}`;
  const createdAt = payload.createdAt.toISOString().slice(0, 16).replace("T", " ");

  return [
    "Новый тикет в поддержке",
    "",
    `Тикет: #${payload.ticketId}`,
    `Тема: ${payload.subject}`,
    `Пользователь: ${payload.userName}`,
    `Email: ${payload.userEmail}`,
    `Дата: ${createdAt}`,
    "",
    "Сообщение:",
    payload.firstMessage,
    "",
    "Ответить в админ-панели:",
    adminUrl
  ].join("\n");
}

export function buildContractSignedTelegramText(
  payload: TelegramContractSignedNotificationPayload
): string {
  return `Пользователь ${payload.userName?.trim() || payload.userId} - ${payload.userEmail} подписал договор. Необходимо его проверить.`;
}

export async function notifyAdminContractSigned(
  payload: TelegramContractSignedNotificationPayload
): Promise<boolean> {
  return sendTelegramMessage(buildContractSignedTelegramText(payload));
}

export function buildReleaseModerationTelegramText(
  payload: TelegramReleaseModerationNotificationPayload
): string {
  const text = payload.paid
    ? `Релиз оплачен и ждёт модерации: ${payload.releaseTitle} — ${payload.artistName}`
    : `Релиз на модерацию: ${payload.releaseTitle} — ${payload.artistName}`;
  return payload.newArtists?.length ? `${text}\nНовый артист, нужна новая карточка: ${payload.newArtists.join(", ")}` : text;
}

export async function notifyAdminReleaseSubmitted(
  payload: TelegramReleaseModerationNotificationPayload
): Promise<boolean> {
  return sendTelegramMessage(buildReleaseModerationTelegramText(payload));
}

export function buildShowcaseSubmittedTelegramText(payload: { brandName: string; partnerSlug: string; requestedAddress?: string | null }): string {
  const adminUrl = `${resolveAppUrl().replace(/\/$/, "")}/admin/partners/showcases`;
  return [
    "Витрина партнёра на проверку",
    "",
    `Партнёр: ${payload.brandName} (${payload.partnerSlug})`,
    ...(payload.requestedAddress && payload.requestedAddress !== payload.partnerSlug
      ? [`Просит новый адрес: ${payload.requestedAddress} (сейчас ${payload.partnerSlug})`] : []),
    "",
    "Открыть проверку витрин:",
    adminUrl
  ].join("\n");
}

/** A partner sent a new or changed showcase for review: it stays unpublished until an admin approves it. */
export async function notifyAdminShowcaseSubmitted(payload: { brandName: string; partnerSlug: string; requestedAddress?: string | null }): Promise<boolean> {
  return sendTelegramMessage(buildShowcaseSubmittedTelegramText(payload));
}

export interface TelegramPayoutRequestNotificationPayload {
  artistName: string;
  userEmail: string;
  amountLabel: string;
  /** "2 квартал 2026" or, for a request over several quarters, "1, 2 и 3 квартал 2026". */
  periodLabel: string;
  contractNumber: number;
}

export function buildPayoutRequestedTelegramText(payload: TelegramPayoutRequestNotificationPayload): string {
  const adminUrl = `${resolveAppUrl().replace(/\/$/, "")}/admin/payments`;
  return [
    "Новая заявка на выплату",
    "",
    `Артист: ${payload.artistName}`,
    `Email: ${payload.userEmail}`,
    `Сумма: ${payload.amountLabel}`,
    `Период: ${payload.periodLabel}`,
    `Договор № ${payload.contractNumber}`,
    "",
    "Открыть заявки:",
    adminUrl
  ].join("\n");
}

export async function notifyAdminPayoutRequested(
  payload: TelegramPayoutRequestNotificationPayload
): Promise<boolean> {
  return sendTelegramMessage(buildPayoutRequestedTelegramText(payload));
}

export interface TelegramAiTokensWaitingNotificationPayload {
  artistName: string;
  /** «Подписка PRO», «Пакет Starter». */
  orderTitle: string;
  tokens: number;
  /** All artists with paid tokens waiting, this one included. */
  waitingArtists: number;
  waitingTokens: number;
}

export function buildAiTokensWaitingTelegramText(payload: TelegramAiTokensWaitingNotificationPayload): string {
  const adminUrl = `${resolveAppUrl().replace(/\/$/, "")}/admin/ai-tokens`;
  const format = (value: number) => value.toLocaleString("ru-RU");
  return [
    "Оплачены AI-токены, ждут запуска AI-студии",
    "",
    `Артист: ${payload.artistName}`,
    `Заказ: ${payload.orderTitle}`,
    `Токенов: ${format(payload.tokens)}`,
    "",
    `Всего ждут: ${format(payload.waitingTokens)} токенов у ${format(payload.waitingArtists)} артистов.`,
    "Токены начислятся всем автоматически, когда AI-студия будет запущена.",
    "",
    "Открыть:",
    adminUrl
  ].join("\n");
}

export async function notifyAdminAiTokensWaiting(
  payload: TelegramAiTokensWaitingNotificationPayload
): Promise<boolean> {
  return sendTelegramMessage(buildAiTokensWaitingTelegramText(payload));
}

export interface TelegramPartnerApplicationPayload {
  brand: string;
  specialty: string;
  contactLabel: string;
  contact: string;
  link: string | null;
  description: string;
}

export function buildPartnerApplicationTelegramText(payload: TelegramPartnerApplicationPayload): string {
  const adminUrl = `${resolveAppUrl().replace(/\/$/, "")}/admin/partners/applications`;
  const description = payload.description.length > 600 ? `${payload.description.slice(0, 600)}…` : payload.description;
  return [
    "Заявка на партнёрство без регистрации",
    "",
    `Бренд: ${payload.brand}`,
    `Специализация: ${payload.specialty}`,
    `${payload.contactLabel}: ${payload.contact}`,
    ...(payload.link ? [`Работы: ${payload.link}`] : []),
    "",
    description,
    "",
    "Открыть заявки:",
    adminUrl
  ].join("\n");
}

/** A guest sent the /partners form: the team answers through the contact they left. */
export async function notifyAdminPartnerApplication(payload: TelegramPartnerApplicationPayload): Promise<boolean> {
  return sendTelegramMessage(buildPartnerApplicationTelegramText(payload));
}

/** A partner asked for API access, or paid for it: the admin decides in /admin/partners/api. */
export function buildPartnerApiTelegramText(payload: { kind: "applied" | "paid"; brandName: string; email: string; project?: string; planTitle?: string; amountRub?: number }): string {
  const adminUrl = `${resolveAppUrl().replace(/\/$/, "")}/admin/partners/api`;
  if (payload.kind === "paid") {
    return [
      "Партнёр оплатил доступ к API",
      "",
      `Партнёр: ${payload.brandName}`,
      `Email: ${payload.email}`,
      `Тариф: ${payload.planTitle ?? "—"}`,
      `Сумма: ${(payload.amountRub ?? 0).toLocaleString("ru-RU")} ₽`,
      "",
      adminUrl
    ].join("\n");
  }
  const project = (payload.project ?? "").length > 600 ? `${payload.project!.slice(0, 600)}…` : payload.project ?? "";
  return [
    "Заявка на API и White Label",
    "",
    `Партнёр: ${payload.brandName}`,
    `Email: ${payload.email}`,
    ...(payload.planTitle ? [`Тариф: ${payload.planTitle}`] : []),
    "",
    project,
    "",
    "Рассмотреть заявку:",
    adminUrl
  ].join("\n");
}

export async function notifyAdminPartnerApi(payload: Parameters<typeof buildPartnerApiTelegramText>[0]): Promise<boolean> {
  return sendTelegramMessage(buildPartnerApiTelegramText(payload));
}

export interface TelegramExpenseRequestPayload {
  artistName: string;
  kind: string;
  amount: number;
  purpose: string;
  owed: number;
  /** Recommended from his last two quarters, without this request; null when he has no reports. */
  recommended?: number | null;
}

/** An artist asks us to pay an expense; the admin decides in /admin/expense-requests. */
export function buildExpenseRequestedTelegramText(payload: TelegramExpenseRequestPayload): string {
  const rub = (value: number) => `${value.toLocaleString("ru-RU", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ₽`;
  return [
    "Новая заявка на оплату расходов",
    "",
    `Артист: ${payload.artistName}`,
    payload.kind,
    `Сумма: ${rub(payload.amount)}`,
    `На что: ${payload.purpose}`,
    payload.owed > 0 ? `Уже должен по расходам: ${rub(payload.owed)}` : "Долгов по расходам нет",
    payload.recommended === null || payload.recommended === undefined
      ? "Отчётов пока нет — рекомендовать нечего"
      : `Рекомендовано до ${rub(payload.recommended)}${payload.amount > payload.recommended ? " — просит больше" : ""}`,
    "",
    "Открыть:",
    `${resolveAppUrl().replace(/\/$/, "")}/admin/expense-requests`
  ].join("\n");
}

export async function notifyAdminExpenseRequested(payload: TelegramExpenseRequestPayload): Promise<boolean> {
  return sendTelegramMessage(buildExpenseRequestedTelegramText(payload));
}

/** The artist says the money we sent for his request did not arrive. */
export async function notifyAdminExpenseNotReceived(payload: { artistName: string; amount: number; phone: string; bankName: string; operationId: string; note: string }): Promise<boolean> {
  const rub = `${payload.amount.toLocaleString("ru-RU", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ₽`;
  return sendTelegramMessage(
    [
      "Артист пишет: деньги по заявке не пришли",
      "",
      `Артист: ${payload.artistName}`,
      `Сумма: ${rub}`,
      `Куда: ${payload.phone} (${payload.bankName})`,
      `Операция: ${payload.operationId}`,
      `Что пишет: ${payload.note}`,
      "",
      "Чек и номер операции — в заявке:",
      `${resolveAppUrl().replace(/\/$/, "")}/admin/expense-requests`
    ].join("\n")
  );
}

/** A new catalog transfer request in the admin queue, or one the artist corrected and sent again. */
export async function notifyAdminCatalogTransferRequested(payload: { event: "new" | "corrected" | "signed"; artistName: string; previousDistributor: string; releases: number; tracks: number; contractNumber?: string }): Promise<boolean> {
  return sendTelegramMessage(
    [
      { new: "Новая заявка на перенос каталога", corrected: "Заявка на перенос каталога исправлена", signed: "Артист подписал договор на перенос" }[payload.event],
      "",
      `Артист: ${payload.artistName}`,
      `Откуда: ${payload.previousDistributor}`,
      `Релизов: ${payload.releases}, треков: ${payload.tracks}`,
      ...(payload.contractNumber ? [`Договор на перенос № ${payload.contractNumber}: подписан артистом`] : []),
      "",
      "Проверить, скачать таблицу и договор для Звонка:",
      `${resolveAppUrl().replace(/\/$/, "")}/admin/catalog-transfers`
    ].join("\n")
  );
}
