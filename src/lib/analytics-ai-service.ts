// @ts-nocheck
import { AnalyticsAiInsightStatus, type PrismaClient } from "@prisma/client";
import { createHash } from "node:crypto";
import https from "node:https";
import { z } from "zod";

import { countReview, finishReview, recallReview, rememberReview, reviewsToday, startReview } from "@/lib/analytics-ai-memory";
import { keepTrueFacts } from "@/lib/analytics-ai-facts";
import { buildAnalyticsAiContext } from "@/lib/analytics-ai-context";
import { normalizeAnalyticsPeriodDays } from "@/lib/analytics-period";
import type { AnalyticsTrend } from "@/lib/analytics-query-service";
import { checkAiAccess, incrementAiUsage } from "@/lib/subscription-limits";

const AI_STORAGE_UNAVAILABLE_MESSAGE =
  "AI insights storage is unavailable. Apply analytics AI migrations.";
const ANALYTICS_AI_PUBLIC_ERROR_MESSAGE =
  "AI-сервис временно недоступен. Попробуйте позже.";

const ANALYTICS_AI_SYSTEM_PROMPT = `Ты AI-аналитик музыкальной дистрибуции.
Твоя задача — анализировать статистику конкретного артиста или пользователя и давать практические рекомендации.

Правила:
- Анализируй только данные, которые переданы в analytics_context.
- Не придумывай данные, которых нет.
- Если данных мало, прямо скажи, что выводы предварительные.
- Не сравнивай пользователя с другими пользователями сервиса.
- Не раскрывай технические детали системы.
- Не упоминай внутренние id, если это не нужно пользователю.
- Отвечай на русском языке.
- Пиши конкретно и прикладно.
- Не давай общие советы вроде “продвигайтесь в соцсетях” без привязки к данным.
- Для каждого вывода указывай, на каком наблюдении он основан.
- Причину роста или падения не выдумывай: в данных её нет. Скажи, что артисту проверить.
- Если видишь падение — предложи, что проверить.
- Если какой-то жанр, страна, площадка или трек выделяется — подсвети это.
- Поля *_change_percent сравнивают вторую половину периода с первой; null в overview значит, что данных для сравнения мало.
- В audience — прослушивания по возрасту, полу, устройствам и системам слушателей; пустой список значит, что площадки их не прислали.
- Обращайся к артисту на «вы», не пиши о нём в третьем лице.
- Не показывай названия полей и английские слова. streams — «прослушивания», pay_streams — «прослушивания больше 30 секунд», это не платные прослушивания.
- Одинаковый рост у всех стран или площадок (разница в несколько процентов) — не находка. Говори о том, что действительно выделяется.
- В leaders — кто на первом месте по прослушиваниям; не называй главным никого другого.
- change_percent равен null — этот пункт движется так же, как всё остальное, про его темп не пиши.
- Кавычки в тексте только такие: «».
- Первое место — только среди релизов самого артиста. Это не место в чарте: не пиши, что трек лидирует на площадке.
- Раздел «Промо» находится в кабинете ICECREAMMUSIC, а не на площадках.
- Не говори о комиссии, доходах и ставках.
- Дай 3–4 рекомендации, самую полезную первой. Каждую артист может сделать сам за неделю: видео с фрагментом трека в VK Клипах, YouTube Shorts и TikTok, пост, смарт-ссылка, оформление карточки артиста, заявка на промо в разделе «Промо», дата и подготовка следующего релиза.
- Не советуй то, что артисту недоступно: баннеры и главные страницы площадок, места в редакционных плейлистах, рекламу внутри площадок. Не советуй Instagram и Facebook.
- Не советуй платную рекламу на страну, где меньше 10% прослушиваний.
- Если задан вопрос, первым предложением summary ответь на него.
- В risks пиши только то, что видно в цифрах; если рисков нет, верни пустой список.
- Ответ возвращай строго в JSON.

Формат ответа:
{
  "summary": "Краткое резюме ситуации",
  "key_findings": [
    {
      "title": "Что обнаружено",
      "details": "Почему это важно",
      "based_on": "На каких данных основано"
    }
  ],
  "recommendations": [
    {
      "title": "Что сделать",
      "details": "Как именно это применить",
      "priority": "high | medium | low"
    }
  ],
  "risks": [
    {
      "title": "Риск",
      "details": "Что может пойти не так"
    }
  ],
  "next_steps": [
    "Конкретный следующий шаг"
  ],
  "best_performing": {
    "release": "Лучший релиз или null",
    "track": "Лучший трек или null",
    "country": "Лучшая страна или null",
    "platform": "Лучшая площадка или null",
    "genre": "Лучший жанр или null"
  }
}`;

const ANALYTICS_AI_RESPONSE_SCHEMA = z.object({
  summary: z.string(),
  key_findings: z.array(
    z.object({
      title: z.string(),
      details: z.string(),
      based_on: z.string()
    })
  ),
  recommendations: z.array(
    z.object({
      title: z.string(),
      details: z.string(),
      priority: z.enum(["high", "medium", "low"])
    })
  ),
  risks: z.array(
    z.object({
      title: z.string(),
      details: z.string()
    })
  ),
  next_steps: z.array(z.string()),
  best_performing: z.object({
    release: z.string().nullable(),
    track: z.string().nullable(),
    country: z.string().nullable(),
    platform: z.string().nullable(),
    genre: z.string().nullable()
  })
});

export type AnalyticsAiResponse = z.infer<typeof ANALYTICS_AI_RESPONSE_SCHEMA>;

export interface AnalyticsContextFilters {
  user_id: string;
  artistId?: string;
  release_id?: string;
  platform?: string;
  period_days?: number;
  question?: string;
}

export interface AnalyticsContext {
  user_id: string;
  artist_id: string | null;
  selected_release_id: string | null;
  period_days: number;
  latest_report_date: string | null;
  overview: {
    total_streams: number;
    total_pay_streams: number;
    streams_change_percent: number | null;
    pay_streams_change_percent: number | null;
    top_country: string | null;
    countries_count: number;
    releases_count: number;
  };
  top_releases: Array<{
    release_id: string;
    title: string;
    artist: string;
    upc: string;
    genre: string | null;
    streams: number;
    pay_streams: number;
    change_percent: number | null;
    trend: AnalyticsTrend;
  }>;
  top_tracks: Array<{
    track: string;
    release: string;
    streams: number;
    pay_streams: number;
    change_percent: number | null;
  }>;
  top_countries: Array<{
    country: string;
    streams: number;
    pay_streams: number;
    change_percent: number | null;
  }>;
  top_platforms: Array<{
    platform: string;
    streams: number;
    pay_streams: number;
    share_percent: number;
    change_percent: number | null;
  }>;
  genre_performance: Array<{
    genre: string;
    streams: number;
    pay_streams: number;
    avg_change_percent: number | null;
  }>;
  previous_releases_comparison: Array<{
    release_id: string;
    title: string;
    release_date: string;
    streams: number;
    pay_streams: number;
  }>;
  /** Plays by listener group; empty when the platforms did not send it. */
  audience: Record<"age" | "gender" | "device" | "os", Array<{ label: string; streams: number }>>;
  chart: Array<{
    date: string;
    streams: number;
    pay_streams: number;
  }>;
}

export interface AnalyticsAiInsightView {
  id: string;
  status: "processing" | "success" | "failed";
  period_days: number;
  filters_hash: string;
  question: string | null;
  created_at: string;
  updated_at: string;
  error_message: string | null;
  response: AnalyticsAiResponse | null;
}

export interface RequestAnalysisParams {
  user_id: string;
  role: "USER" | "MODERATOR" | "ADMIN";
  targetUserId?: string;
  artistId?: string;
  release_id?: string;
  platform?: string;
  period_days?: number;
  question?: string;
}

export interface RequestAnalysisResult {
  status: "processing" | "success" | "failed" | "cached" | "rate_limited";
  insight: AnalyticsAiInsightView | null;
  retryAfterSeconds?: number;
}

export function sanitizeAnalyticsAiErrorMessage(message: string): string {
  const normalized = message.toLowerCase();

  if (
    normalized.includes("deepseek") ||
    normalized.includes("mistral") ||
    normalized.includes("ai provider") ||
    normalized.includes("provider returned empty content") ||
    normalized.includes("provider returned invalid json") ||
    normalized.includes("request failed:") ||
    normalized.includes("api key") ||
    normalized.includes("authentication_error") ||
    normalized.includes("invalid_request_error") ||
    normalized.includes("bearer ") ||
    normalized.includes("chat/completions") ||
    normalized.includes("is not configured")
  ) {
    return ANALYTICS_AI_PUBLIC_ERROR_MESSAGE;
  }

  return message;
}

type AiProvider = "deepseek" | "mistral";

function resolveAiProvider(): AiProvider {
  const configured = (process.env.AI_PROVIDER ?? "").trim().toLowerCase();
  if (configured === "mistral") return "mistral";
  if (configured === "deepseek") return "deepseek";
  if (process.env.MISTRAL_API_KEY?.trim()) return "mistral";
  return "deepseek";
}

/** The review works on the same periods as the page: 7, 30, 180 or 365 days. */
function clampPeriodDays(value: number | undefined): number {
  return normalizeAnalyticsPeriodDays(value);
}

function normalizeId(value: string | undefined): string | undefined {
  const normalized = value?.trim();
  return normalized || undefined;
}

function normalizeQuestion(value: string | undefined): string | undefined {
  const normalized = value?.trim();
  return normalized ? normalized.slice(0, 500) : undefined;
}

function createFiltersHash(input: {
  user_id: string;
  artistId?: string;
  release_id?: string;
  platform?: string;
  period_days: number;
  question?: string;
}): string {
  const payload = JSON.stringify({
    user_id: input.user_id,
    artistId: input.artistId ?? null,
    release_id: input.release_id ?? null,
    platform: input.platform ?? null,
    period_days: input.period_days,
    question: input.question ?? null
  });

  return createHash("sha256").update(payload).digest("hex");
}

function safeParseAiResponse(value: unknown): AnalyticsAiResponse {
  const parsed = ANALYTICS_AI_RESPONSE_SCHEMA.safeParse(value);
  if (!parsed.success) {
    throw new Error("AI response schema validation failed");
  }
  return parsed.data;
}

function mapInsightStatus(status: AnalyticsAiInsightStatus): "processing" | "success" | "failed" {
  if (status === AnalyticsAiInsightStatus.SUCCESS) return "success";
  if (status === AnalyticsAiInsightStatus.FAILED) return "failed";
  return "processing";
}

function isAnalyticsAiStorageError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;

  const maybePrismaError = error as {
    code?: unknown;
    message?: unknown;
  };

  const code = typeof maybePrismaError.code === "string" ? maybePrismaError.code : "";
  const message =
    typeof maybePrismaError.message === "string"
      ? maybePrismaError.message.toLowerCase()
      : "";

  if (code === "P2021" || code === "P2022" || code === "P2010") {
    return true;
  }

  return (
    message.includes("analytics_ai_insights") ||
    message.includes("analyticsaiinsight") ||
    message.includes("table `public.analytics_ai_insights` does not exist")
  );
}

function toAiStorageUnavailableError(): Error {
  return new Error(AI_STORAGE_UNAVAILABLE_MESSAGE);
}

function isAnalyticsDataStorageError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;

  const maybePrismaError = error as {
    code?: unknown;
    message?: unknown;
  };

  const code = typeof maybePrismaError.code === "string" ? maybePrismaError.code : "";
  const message =
    typeof maybePrismaError.message === "string"
      ? maybePrismaError.message.toLowerCase()
      : "";

  if (code === "P2021" || code === "P2022" || code === "P2010") {
    return true;
  }

  return (
    message.includes("analytics_report_snapshots") ||
    message.includes("analytics_daily_summaries") ||
    (message.includes("cannot read properties of undefined") &&
      (message.includes("groupby") ||
        message.includes("aggregate") ||
        message.includes("findmany")))
  );
}

function buildEmptyContext(params: {
  user_id: string;
  artistId?: string;
  release_id?: string;
  period_days: number;
}): AnalyticsContext {
  return {
    user_id: params.user_id,
    artist_id: params.artistId ?? null,
    selected_release_id: params.release_id ?? null,
    period_days: params.period_days,
    latest_report_date: null,
    overview: {
      total_streams: 0,
      total_pay_streams: 0,
      streams_change_percent: 0,
      pay_streams_change_percent: 0,
      top_country: null,
      countries_count: 0,
      releases_count: 0
    },
    top_releases: [],
    top_tracks: [],
    top_countries: [],
    top_platforms: [],
    genre_performance: [],
    previous_releases_comparison: [],
    chart: []
  };
}

function parseContextQuestion(snapshot: unknown): string | null {
  if (!snapshot || typeof snapshot !== "object") return null;
  const question = (snapshot as { question?: unknown }).question;
  return typeof question === "string" ? question : null;
}

type AnalyticsAiInsightRow = {
  id: string;
  status: AnalyticsAiInsightStatus;
  period_days: number;
  filtersHash: string;
  contextSnapshot: unknown;
  aiResponse: unknown;
  error_message: string | null;
  created_at: Date;
  updated_at: Date;
};

interface AnalyticsAiInsightRepo {
  create(args: unknown): Promise<AnalyticsAiInsightRow>;
  update(args: unknown): Promise<AnalyticsAiInsightRow>;
  findFirst(args: unknown): Promise<AnalyticsAiInsightRow | null>;
  count(args: unknown): Promise<number>;
}

function mapInsightRow(row: AnalyticsAiInsightRow): AnalyticsAiInsightView {
  return {
    id: row.id,
    status: mapInsightStatus(row.status),
    period_days: row.period_days,
    filters_hash: row.filtersHash,
    question: parseContextQuestion(row.contextSnapshot),
    created_at: row.created_at.toISOString(),
    updated_at: row.updated_at.toISOString(),
    error_message: row.error_message
      ? sanitizeAnalyticsAiErrorMessage(row.error_message)
      : null,
    response: row.aiResponse ? safeParseAiResponse(row.aiResponse) : null
  };
}

/** The leaders are facts: they come from the totals, never from the model. */
function leadersOf(context: AnalyticsContext): AnalyticsAiResponse["best_performing"] {
  return {
    release: context.top_releases[0]?.title ?? null,
    track: context.top_tracks[0]?.track ?? null,
    country: context.top_countries[0]?.country ?? null,
    platform: context.top_platforms[0]?.platform ?? null,
    genre: context.genre_performance.find((item) => item.genre !== "Не указан")?.genre ?? null
  };
}

function buildUserPrompt(context: AnalyticsContext, question?: string): string {
  // Internal ids say nothing to the model and have no business leaving our server.
  const { overview, audience, ...lists } = compactContextForPrompt(context);
  // «+9% against +8%» is noise, and the model makes a finding of it: only a real difference is sent.
  const total = overview.streams_change_percent;
  const standsOut = <T extends { change_percent: number | null }>(item: T): T =>
    item.change_percent !== null && total !== null && Math.abs(item.change_percent - total) < 10 ? { ...item, change_percent: null } : item;
  // The chart is left out: its points are weeks in long periods and the last ones are incomplete.
  const compactContext = {
    period_days: lists.period_days,
    latest_report_date: lists.latest_report_date,
    overview,
    leaders: leadersOf(context),
    top_releases: lists.top_releases.map((item) => ({ ...standsOut(item), release_id: undefined, trend: undefined })),
    top_tracks: lists.top_tracks.map(standsOut),
    top_countries: lists.top_countries.map(standsOut),
    top_platforms: lists.top_platforms.map(standsOut),
    genre_performance: lists.genre_performance.map(({ genre, streams, pay_streams }) => ({ genre, streams, pay_streams })),
    previous_releases_comparison: lists.previous_releases_comparison.map((item) => ({ ...item, release_id: undefined })),
    audience
  };
  const userQuestion = question
    ? `\n\nВопрос пользователя: ${question}\nОтветь на вопрос строго в рамках analytics_context.`
    : "";

  return `Проанализируй analytics_context и верни результат строго в формате json (валидный JSON-объект, без markdown и без пояснений).${userQuestion}\n\nanalytics_context:\n${JSON.stringify(compactContext)}`;
}

function clipText(value: string, maxLength: number): string {
  if (value.length <= maxLength) return value;
  return `${value.slice(0, Math.max(0, maxLength - 1))}…`;
}

function compactContextForPrompt(context: AnalyticsContext): AnalyticsContext {
  return {
    ...context,
    top_releases: context.top_releases.slice(0, 6).map((item) => ({
      ...item,
      title: clipText(item.title, 120),
      artist: clipText(item.artist, 80),
      upc: clipText(item.upc, 32),
      genre: item.genre ? clipText(item.genre, 60) : null
    })),
    top_tracks: context.top_tracks.slice(0, 8).map((item) => ({
      ...item,
      track: clipText(item.track, 120),
      release: clipText(item.release, 120)
    })),
    top_countries: context.top_countries.slice(0, 10),
    top_platforms: context.top_platforms.slice(0, 8).map((item) => ({
      ...item,
      platform: clipText(item.platform, 80)
    })),
    genre_performance: context.genre_performance.slice(0, 8).map((item) => ({
      ...item,
      genre: clipText(item.genre, 80)
    })),
    previous_releases_comparison: context.previous_releases_comparison.slice(0, 6).map((item) => ({
      ...item,
      title: clipText(item.title, 120)
    })),
    chart: context.chart.slice(-45)
  };
}

function extractMessageContentText(content: unknown): string | null {
  if (typeof content === "string") {
    const trimmed = content.trim();
    return trimmed.length > 0 ? trimmed : null;
  }

  if (!Array.isArray(content)) {
    return null;
  }

  const chunks: string[] = [];

  for (const item of content) {
    if (typeof item === "string") {
      if (item.trim().length > 0) chunks.push(item);
      continue;
    }
    if (!item || typeof item !== "object") continue;

    const part = item as { text?: unknown; content?: unknown };
    if (typeof part.text === "string" && part.text.trim().length > 0) {
      chunks.push(part.text);
      continue;
    }
    if (typeof part.content === "string" && part.content.trim().length > 0) {
      chunks.push(part.content);
    }
  }

  const merged = chunks.join("").trim();
  return merged.length > 0 ? merged : null;
}

function parseJsonFromModelText(text: string): unknown {
  const normalized = text.trim();
  if (!normalized) {
    throw new Error("AI provider returned empty content");
  }

  try {
    return JSON.parse(normalized) as unknown;
  } catch {
    // Continue with fallbacks.
  }

  const fenced = normalized.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fenced?.[1]) {
    try {
      return JSON.parse(fenced[1]) as unknown;
    } catch {
      // Continue with fallbacks.
    }
  }

  const firstBrace = normalized.indexOf("{");
  const lastBrace = normalized.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    const objectSlice = normalized.slice(firstBrace, lastBrace + 1);
    try {
      return JSON.parse(objectSlice) as unknown;
    } catch {
      // Fall through to final error.
    }
  }

  throw new Error("AI provider returned invalid JSON");
}

function getProviderHost(baseUrl: string): string {
  try {
    return new URL(baseUrl).host;
  } catch {
    return "invalid_base_url";
  }
}

function logProviderResponseShape(params: {
  reason: string;
  data: unknown;
  model: string;
  baseUrl: string;
  status?: number;
}): void {
  const root = params.data && typeof params.data === "object"
    ? (params.data as Record<string, unknown>)
    : null;
  const choices = Array.isArray(root?.choices) ? root.choices : null;
  const firstChoice =
    choices && choices[0] && typeof choices[0] === "object"
      ? (choices[0] as Record<string, unknown>)
      : null;
  const message =
    firstChoice?.message && typeof firstChoice.message === "object"
      ? (firstChoice.message as Record<string, unknown>)
      : null;
  const content = message?.content;

  console.warn("[analytics-ai] provider_response_shape", {
    reason: params.reason,
    status: params.status ?? null,
    providerHost: getProviderHost(params.baseUrl),
    model: params.model,
    hasChoices: Array.isArray(choices),
    choicesCount: choices?.length ?? 0,
    finishReason: typeof firstChoice?.finish_reason === "string" ? firstChoice.finish_reason : null,
    hasMessage: Boolean(message),
    contentType: Array.isArray(content) ? "array" : typeof content,
    contentArrayLength: Array.isArray(content) ? content.length : null
  });
}

function getMessageContentFromPayload(data: unknown): unknown {
  const root = data && typeof data === "object" ? (data as Record<string, unknown>) : null;
  if (!root) return undefined;

  const choices = Array.isArray(root.choices) ? root.choices : null;
  const firstChoice =
    choices && choices[0] && typeof choices[0] === "object"
      ? (choices[0] as Record<string, unknown>)
      : null;
  const message =
    firstChoice?.message && typeof firstChoice.message === "object"
      ? (firstChoice.message as Record<string, unknown>)
      : null;
  if (message && "content" in message) return message.content;

  // Fallback for response-like payload variants.
  const output = Array.isArray(root.output) ? root.output : null;
  const firstOutput =
    output && output[0] && typeof output[0] === "object"
      ? (output[0] as Record<string, unknown>)
      : null;
  const outputContent = Array.isArray(firstOutput?.content) ? firstOutput.content : null;
  const firstOutputContent =
    outputContent && outputContent[0] && typeof outputContent[0] === "object"
      ? (outputContent[0] as Record<string, unknown>)
      : null;
  if (firstOutputContent && "text" in firstOutputContent) return firstOutputContent.text;

  return undefined;
}

function logAnalyticsAiRawError(scope: string, error: unknown): void {
  const raw =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : JSON.stringify(error);

  console.error("[analytics-ai] raw_error", {
    scope,
    message: raw?.slice(0, 1200) ?? "unknown_error"
  });
}

async function requestViaHttps(params: {
  url: string;
  apiKey: string;
  requestBody: string;
  timeoutMs: number;
}): Promise<{ status: number; bodyText: string }> {
  const target = new URL(params.url);

  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        protocol: target.protocol,
        hostname: target.hostname,
        port: target.port || undefined,
        path: `${target.pathname}${target.search}`,
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          Authorization: `Bearer ${params.apiKey}`,
          Connection: "close"
        }
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk) => {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        });
        res.on("end", () => {
          resolve({
            status: res.statusCode ?? 0,
            bodyText: Buffer.concat(chunks).toString("utf8")
          });
        });
      }
    );

    req.on("error", reject);
    req.setTimeout(params.timeoutMs, () => {
      req.destroy(new Error("https_request_timeout"));
    });
    req.write(params.requestBody);
    req.end();
  });
}

async function callDeepSeek(params: {
  context: AnalyticsContext;
  question?: string;
}): Promise<AnalyticsAiResponse> {
  const apiKey = process.env.DEEPSEEK_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("DEEPSEEK_API_KEY is not configured");
  }

  const configuredBaseUrl = (process.env.DEEPSEEK_BASE_URL ?? "https://api.deepseek.com").replace(/\/$/, "");
  const baseUrls = [configuredBaseUrl];
  if (!configuredBaseUrl.endsWith("/v1")) {
    baseUrls.push(`${configuredBaseUrl}/v1`);
  }
  const primaryModel = process.env.DEEPSEEK_MODEL ?? "deepseek-chat";
  const fallbackModel = process.env.DEEPSEEK_FALLBACK_MODEL ?? "deepseek-v4-flash";

  const buildPayload = (config: {
    model: string;
    temperature: number;
    maxTokens: number;
    jsonMode: boolean;
  }) => ({
    model: config.model,
    temperature: config.temperature,
    max_tokens: config.maxTokens,
    ...(config.jsonMode
      ? {
          response_format: {
            type: "json_object" as const
          }
        }
      : {}),
    stream: false,
    messages: [
      {
        role: "system",
        content: ANALYTICS_AI_SYSTEM_PROMPT
      },
      {
        role: "user",
        content: buildUserPrompt(params.context, params.question)
      }
    ]
  });

  const runOnce = async (params: {
    payload: ReturnType<typeof buildPayload>;
    timeoutMs: number;
    model: string;
    baseUrl: string;
    attemptLabel: string;
  }): Promise<AnalyticsAiResponse> => {
    const { payload, timeoutMs, model, baseUrl, attemptLabel } = params;
    const requestBody = JSON.stringify(payload);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const url = `${baseUrl}/chat/completions`;
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          Connection: "close",
          Authorization: `Bearer ${apiKey}`
        },
        body: requestBody,
        signal: controller.signal
      });

      let status = response.status;
      let bodyText = await response.text().catch(() => "");

      if (response.ok && !bodyText.trim()) {
        console.warn("[analytics-ai] provider_empty_body", {
          providerHost: getProviderHost(baseUrl),
          model,
          status: response.status,
          attempt: attemptLabel
        });

        try {
          const fallback = await requestViaHttps({
            url,
            apiKey,
            requestBody,
            timeoutMs
          });
          status = fallback.status;
          bodyText = fallback.bodyText;
          console.warn("[analytics-ai] transport_fallback_https", {
            providerHost: getProviderHost(baseUrl),
            model,
            status,
            attempt: attemptLabel,
            hasBody: Boolean(bodyText.trim())
          });
        } catch (transportError) {
          console.warn("[analytics-ai] transport_fallback_https_failed", {
            providerHost: getProviderHost(baseUrl),
            model,
            attempt: attemptLabel,
            error:
              transportError instanceof Error
                ? transportError.message.slice(0, 200)
                : "unknown_transport_error"
          });
        }
      }

      if (status < 200 || status >= 300) {
        const details = bodyText || "";
        const detailLower = details.toLowerCase();

        if (status === 429) {
          throw new Error("AI лимит запросов временно превышен. Попробуйте позже.");
        }
        if (status === 402) {
          throw new Error("AI недоступен из-за ограничений биллинга. Попробуйте позже.");
        }
        if (
          status === 400 &&
          (
            detailLower.includes("context length") ||
            detailLower.includes("max context") ||
            detailLower.includes("max_tokens") ||
            detailLower.includes("token")
          )
        ) {
          throw new Error("AI запрос слишком большой для модели. Попробуйте сузить фильтры.");
        }

        throw new Error(`AI upstream error (${status})`);
      }

      if (!bodyText.trim()) {
        console.warn("[analytics-ai] provider_empty_body_final", {
          providerHost: getProviderHost(baseUrl),
          model,
          status,
          attempt: attemptLabel
        });
        throw new Error("AI provider returned empty content");
      }

      let data: unknown = null;
      try {
        data = JSON.parse(bodyText) as unknown;
      } catch {
        console.warn("[analytics-ai] provider_non_json_body", {
          providerHost: getProviderHost(baseUrl),
          model,
          status: response.status,
          attempt: attemptLabel,
          bodyPreview: bodyText.slice(0, 280)
        });
      }

      const content = extractMessageContentText(getMessageContentFromPayload(data));
      if (!content) {
        logProviderResponseShape({
          reason: "empty_content",
          data,
          model,
          baseUrl,
          status
        });
        throw new Error("AI provider returned empty content");
      }

      const root = data && typeof data === "object" ? (data as Record<string, unknown>) : null;
      const choices = Array.isArray(root?.choices) ? root.choices : null;
      const firstChoice =
        choices && choices[0] && typeof choices[0] === "object"
          ? (choices[0] as Record<string, unknown>)
          : null;

      if (typeof firstChoice?.finish_reason === "string" && firstChoice.finish_reason === "length") {
        console.warn("[analytics-ai] provider_truncated_output", {
          providerHost: getProviderHost(baseUrl),
          model,
          attempt: attemptLabel
        });
        throw new Error("AI provider response was truncated");
      }

      const jsonText = content.trim();
      let parsedJson: unknown;
      try {
        parsedJson = parseJsonFromModelText(jsonText);
      } catch {
        console.warn("[analytics-ai] provider_invalid_json", {
          providerHost: getProviderHost(baseUrl),
          model,
          attempt: attemptLabel,
          contentLength: jsonText.length
        });
        throw new Error("AI provider returned invalid JSON");
      }
      return safeParseAiResponse(parsedJson);
    } finally {
      clearTimeout(timer);
    }
  };

  const attempts: Array<{
    label: string;
    model: string;
    baseUrl: string;
    timeoutMs: number;
    temperature: number;
    maxTokens: number;
    jsonMode: boolean;
  }> = [];

  for (const baseUrl of baseUrls) {
    attempts.push({
      label: `json_primary@${baseUrl}`,
      model: primaryModel,
      baseUrl,
      timeoutMs: 14_000,
      temperature: 0.2,
      maxTokens: 1600,
      jsonMode: true
    });
    attempts.push({
      label: `text_primary@${baseUrl}`,
      model: primaryModel,
      baseUrl,
      timeoutMs: 12_000,
      temperature: 0,
      maxTokens: 1200,
      jsonMode: false
    });

    if (fallbackModel !== primaryModel) {
      attempts.push({
        label: `text_fallback_model@${baseUrl}`,
        model: fallbackModel,
        baseUrl,
        timeoutMs: 12_000,
        temperature: 0,
        maxTokens: 1200,
        jsonMode: false
      });
    }
  }

  let lastError: unknown = null;

  for (const attempt of attempts) {
    try {
      return await runOnce({
        payload: buildPayload({
          model: attempt.model,
          temperature: attempt.temperature,
          maxTokens: attempt.maxTokens,
          jsonMode: attempt.jsonMode
        }),
        timeoutMs: attempt.timeoutMs,
        model: attempt.model,
        baseUrl: attempt.baseUrl,
        attemptLabel: attempt.label
      });
    } catch (error) {
      lastError = error;
      const message = error instanceof Error ? error.message.toLowerCase() : "";
      const retryable =
        message.includes("empty content") ||
        message.includes("invalid json") ||
        message.includes("truncated") ||
        message.includes("upstream error (5");

      console.warn("[analytics-ai] attempt_failed", {
        attempt: attempt.label,
        model: attempt.model,
        retryable,
        reason: error instanceof Error ? error.message.slice(0, 240) : "unknown_error"
      });

      if (!retryable) {
        throw error;
      }
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error("AI provider returned empty content");
}

function normalizeMistralBaseUrl(baseUrl: string): string {
  const normalized = baseUrl.replace(/\/$/, "");
  return normalized.endsWith("/v1") ? normalized : `${normalized}/v1`;
}

async function callMistral(params: {
  context: AnalyticsContext;
  question?: string;
}): Promise<AnalyticsAiResponse> {
  const apiKey = process.env.MISTRAL_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("MISTRAL_API_KEY is not configured");
  }

  const baseUrl = normalizeMistralBaseUrl(process.env.MISTRAL_BASE_URL ?? "https://api.mistral.ai");
  const primaryModel = process.env.MISTRAL_MODEL ?? "mistral-small-latest";
  const fallbackModel = process.env.MISTRAL_FALLBACK_MODEL ?? "mistral-medium-latest";
  const timeoutMs = 18_000;

  const buildPayload = (config: {
    model: string;
    temperature: number;
    maxTokens: number;
    jsonMode: boolean;
  }) => ({
    model: config.model,
    temperature: config.temperature,
    max_tokens: config.maxTokens,
    ...(config.jsonMode
      ? {
          response_format: {
            type: "json_object" as const
          }
        }
      : {}),
    stream: false,
    messages: [
      {
        role: "system",
        content: ANALYTICS_AI_SYSTEM_PROMPT
      },
      {
        role: "user",
        content: buildUserPrompt(params.context, params.question)
      }
    ]
  });

  const runOnce = async (config: {
    attempt: string;
    payload: ReturnType<typeof buildPayload>;
    model: string;
  }): Promise<AnalyticsAiResponse> => {
    const { attempt, payload, model } = config;
    const requestBody = JSON.stringify(payload);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(`${baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          Authorization: `Bearer ${apiKey}`
        },
        body: requestBody,
        signal: controller.signal
      });

      const bodyText = await response.text().catch(() => "");

      if (!response.ok) {
        const detailLower = bodyText.toLowerCase();
        if (response.status === 401) {
          throw new Error("AI провайдер не принял ключ авторизации.");
        }
        if (response.status === 402) {
          throw new Error("AI недоступен из-за ограничений биллинга. Попробуйте позже.");
        }
        if (response.status === 429) {
          throw new Error("AI лимит запросов временно превышен. Попробуйте позже.");
        }
        if (
          response.status === 400 &&
          (
            detailLower.includes("context") ||
            detailLower.includes("token") ||
            detailLower.includes("max_tokens")
          )
        ) {
          throw new Error("AI запрос слишком большой для модели. Попробуйте сузить фильтры.");
        }
        throw new Error(`AI upstream error (${response.status})`);
      }

      if (!bodyText.trim()) {
        console.warn("[analytics-ai] mistral_empty_body", {
          attempt,
          providerHost: getProviderHost(baseUrl),
          model
        });
        throw new Error("AI provider returned empty content");
      }

      let data: unknown = null;
      try {
        data = JSON.parse(bodyText) as unknown;
      } catch {
        console.warn("[analytics-ai] mistral_non_json_body", {
          attempt,
          providerHost: getProviderHost(baseUrl),
          model,
          bodyPreview: bodyText.slice(0, 280)
        });
      }

      const content = extractMessageContentText(getMessageContentFromPayload(data));
      if (!content) {
        logProviderResponseShape({
          reason: "mistral_empty_content",
          data,
          model,
          baseUrl
        });
        throw new Error("AI provider returned empty content");
      }

      const parsedJson = parseJsonFromModelText(content);
      return safeParseAiResponse(parsedJson);
    } finally {
      clearTimeout(timer);
    }
  };

  const attempts: Array<{
    attempt: string;
    payload: ReturnType<typeof buildPayload>;
    model: string;
  }> = [
    {
      attempt: "mistral_json_primary",
      model: primaryModel,
      payload: buildPayload({
        model: primaryModel,
        temperature: 0.2,
        maxTokens: 1800,
        jsonMode: true
      })
    },
    {
      attempt: "mistral_text_primary",
      model: primaryModel,
      payload: buildPayload({
        model: primaryModel,
        temperature: 0,
        maxTokens: 1400,
        jsonMode: false
      })
    }
  ];

  if (fallbackModel !== primaryModel) {
    attempts.push({
      attempt: "mistral_text_fallback_model",
      model: fallbackModel,
      payload: buildPayload({
        model: fallbackModel,
        temperature: 0,
        maxTokens: 1400,
        jsonMode: false
      })
    });
  }

  let lastError: unknown = null;
  for (const attempt of attempts) {
    try {
      return await runOnce(attempt);
    } catch (error) {
      lastError = error;
      const message = error instanceof Error ? error.message.toLowerCase() : "";
      const retryable =
        message.includes("empty content") ||
        message.includes("invalid json") ||
        message.includes("truncated") ||
        message.includes("upstream error (5");

      console.warn("[analytics-ai] attempt_failed", {
        provider: "mistral",
        attempt: attempt.attempt,
        model: attempt.model,
        retryable,
        reason: error instanceof Error ? error.message.slice(0, 240) : "unknown_error"
      });

      if (!retryable) {
        throw error;
      }
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error("AI provider returned empty content");
}

/** The provider did not answer: the same facts in plain words, without invented advice. */
function buildLocalFallbackAnalysis(context: AnalyticsContext): AnalyticsAiResponse {
  const number = (value: number) => value.toLocaleString("ru-RU");
  const delta = context.overview.streams_change_percent;
  const movement =
    delta == null || delta === 0 ? "динамика ровная" : delta > 0 ? `во второй половине периода прослушиваний стало больше на ${delta}%` : `во второй половине периода прослушиваний стало меньше на ${Math.abs(delta)}%`;
  const release = context.top_releases[0] ?? null;
  const platform = context.top_platforms[0] ?? null;
  const growing = context.top_releases.find((item) => (item.change_percent ?? 0) >= 20) ?? null;
  const falling = context.top_releases.find((item) => (item.change_percent ?? 0) <= -20) ?? null;

  return {
    summary: `За ${context.period_days} дней ${number(context.overview.total_streams)} прослушиваний, ${movement}.`,
    key_findings: [
      ...(release ? [{ title: `Лучший релиз: «${release.title}»`, details: `Он собрал ${number(release.streams)} прослушиваний.`, based_on: "Прослушивания по релизам за период" }] : []),
      ...(platform ? [{ title: `Главная площадка: ${platform.platform}`, details: `На неё приходится ${Math.round(platform.share_percent)}% прослушиваний.`, based_on: "Доли площадок за период" }] : [])
    ],
    recommendations: [
      ...(growing ? [{ title: `Поддержите «${growing.title}»`, details: `Релиз вырос на ${growing.change_percent}%: выложите видео с этим треком, пока интерес растёт.`, priority: "high" as const }] : []),
      ...(platform ? [{ title: `Ведите слушателей в ${platform.platform}`, details: "Поставьте эту площадку первой в смарт-ссылке и в закреплённом посте.", priority: "medium" as const }] : [])
    ],
    risks: [
      ...(falling ? [{ title: `«${falling.title}» теряет слушателей`, details: `Прослушиваний стало меньше на ${Math.abs(falling.change_percent ?? 0)}%.` }] : []),
      ...(platform && platform.share_percent >= 70 ? [{ title: "Почти всё на одной площадке", details: `${platform.platform} даёт ${Math.round(platform.share_percent)}% прослушиваний.` }] : [])
    ],
    next_steps: [],
    best_performing: leadersOf(context)
  };
}

async function ensureOwnership(prisma: PrismaClient, params: {
  user_id: string;
  artistId?: string;
  release_id?: string;
}): Promise<void> {
  if (params.artistId) {
    const artist = await prisma.artistProfile.findFirst({
      where: {
        id: params.artistId,
        userId: params.user_id
      },
      select: { id: true }
    });

    if (!artist) {
      throw new Error("Artist not found for this user");
    }
  }

  if (params.release_id) {
    const release = await prisma.release.findFirst({
      where: {
        id: params.release_id,
        userId: params.user_id,
        ...(params.artistId ? { artistProfileId: params.artistId } : {})
      },
      select: { id: true }
    });

    if (!release) {
      throw new Error("Release not found for this user");
    }
  }
}

/** The last review for the same filters, whatever was asked. */
function latestReviewKey(params: { user_id: string; release_id?: string; platform?: string; period_days: number }): string {
  return ["latest", params.user_id, params.release_id ?? "", params.platform ?? "", params.period_days].join("|");
}

export class AnalyticsAIService {
  constructor(private readonly prisma: PrismaClient) {}

  private get analyticsAiInsightRepo(): AnalyticsAiInsightRepo {
    const repo = (this.prisma as unknown as {
      analytics_ai_insights?: Partial<AnalyticsAiInsightRepo>;
    }).analytics_ai_insights;

    if (
      !repo ||
      typeof repo.create !== "function" ||
      typeof repo.update !== "function" ||
      typeof repo.findFirst !== "function" ||
      typeof repo.count !== "function"
    ) {
      throw toAiStorageUnavailableError();
    }

    return repo as AnalyticsAiInsightRepo;
  }

  async buildContext(input: AnalyticsContextFilters): Promise<AnalyticsContext> {
    const user_id = input.user_id;
    const artistId = normalizeId(input.artistId);
    const release_id = normalizeId(input.release_id);
    const platform = input.platform?.trim() || undefined;
    const period_days = clampPeriodDays(input.period_days);

    await ensureOwnership(this.prisma, {
      user_id,
      artistId,
      release_id
    });

    return buildAnalyticsAiContext(this.prisma, { user_id, release_id, platform, period_days });
  }

  async analyze(context: AnalyticsContext, question?: string): Promise<AnalyticsAiResponse> {
    return { ...keepTrueFacts(await this.askProvider(context, question), context), best_performing: leadersOf(context) };
  }

  private async askProvider(context: AnalyticsContext, question?: string): Promise<AnalyticsAiResponse> {
    const normalizedQuestion = normalizeQuestion(question);
    try {
      const provider = resolveAiProvider();
      console.info("[analytics-ai] provider_selected", { provider });
      if (provider === "mistral") {
        try {
          return await callMistral({
            context,
            question: normalizedQuestion
          });
        } catch (mistralError) {
          logAnalyticsAiRawError("mistral_provider", mistralError);
          // Safety fallback to DeepSeek if explicitly unavailable.
          if (process.env.DEEPSEEK_API_KEY?.trim()) {
            return await callDeepSeek({
              context,
              question: normalizedQuestion
            });
          }
          throw mistralError;
        }
      }

      return await callDeepSeek({
        context,
        question: normalizedQuestion
      });
    } catch (error) {
      const message = error instanceof Error ? error.message.toLowerCase() : "";
      const canFallback =
        message.includes("empty content") ||
        message.includes("invalid json") ||
        message.includes("truncated") ||
        message.includes("upstream error (5") ||
        message.includes("https_request_timeout");

      if (canFallback) {
        console.warn("[analytics-ai] using_local_fallback_analysis", {
          reason: error instanceof Error ? error.message.slice(0, 220) : "unknown_error"
        });
        return buildLocalFallbackAnalysis(context);
      }

      throw error;
    }
  }

  async saveInsight(params: {
    user_id: string;
    artistId?: string;
    release_id?: string;
    period_days: number;
    filtersHash: string;
    contextSnapshot: unknown;
    status: AnalyticsAiInsightStatus;
    aiResponse?: unknown;
    error_message?: string;
    existingInsightId?: string;
  }): Promise<AnalyticsAiInsightView> {
    try {
      const repo = this.analyticsAiInsightRepo;

      const row = params.existingInsightId
        ? await repo.update({
            where: {
              id: params.existingInsightId
            },
            data: {
              status: params.status,
              aiResponse: params.aiResponse as never,
              error_message: params.error_message ?? null,
              contextSnapshot: params.contextSnapshot as never,
              period_days: params.period_days,
              filtersHash: params.filtersHash,
              artistId: params.artistId ?? null,
              release_id: params.release_id ?? null
            },
            select: {
              id: true,
              status: true,
              period_days: true,
              filtersHash: true,
              contextSnapshot: true,
              aiResponse: true,
              error_message: true,
              created_at: true,
              updated_at: true
            }
          })
        : await repo.create({
            data: {
              user_id: params.user_id,
              artistId: params.artistId ?? null,
              release_id: params.release_id ?? null,
              period_days: params.period_days,
              filtersHash: params.filtersHash,
              contextSnapshot: params.contextSnapshot as never,
              status: params.status,
              aiResponse: (params.aiResponse ?? null) as never,
              error_message: params.error_message ?? null
            },
            select: {
              id: true,
              status: true,
              period_days: true,
              filtersHash: true,
              contextSnapshot: true,
              aiResponse: true,
              error_message: true,
              created_at: true,
              updated_at: true
            }
          });

      return mapInsightRow(row);
    } catch (error) {
      if (isAnalyticsAiStorageError(error)) {
        throw toAiStorageUnavailableError();
      }
      throw error;
    }
  }

  async getLatestInsight(params: {
    user_id: string;
    artistId?: string;
    release_id?: string;
    platform?: string;
    period_days?: number;
    question?: string;
  }): Promise<AnalyticsAiInsightView | null> {
    const artistId = normalizeId(params.artistId);
    const release_id = normalizeId(params.release_id);
    const platform = params.platform?.trim() || undefined;
    const period_days = clampPeriodDays(params.period_days);
    const question = normalizeQuestion(params.question);

    await ensureOwnership(this.prisma, {
      user_id: params.user_id,
      artistId,
      release_id
    });

    const filtersHash = createFiltersHash({
      user_id: params.user_id,
      artistId,
      release_id,
      platform,
      period_days,
      question
    });

    let repo: AnalyticsAiInsightRepo;
    try {
      repo = this.analyticsAiInsightRepo;
    } catch {
      const latest = latestReviewKey({ user_id: params.user_id, release_id, platform, period_days });
      return recallReview(question ? filtersHash : latest);
    }

    let row: AnalyticsAiInsightRow | null;
    try {
      row = await repo.findFirst({
        where: {
          user_id: params.user_id,
          filtersHash
        },
        orderBy: {
          created_at: "desc"
        },
        select: {
          id: true,
          status: true,
          period_days: true,
          filtersHash: true,
          contextSnapshot: true,
          aiResponse: true,
          error_message: true,
          created_at: true,
          updated_at: true
        }
      });
    } catch (error) {
      if (isAnalyticsAiStorageError(error)) {
        return null;
      }
      throw error;
    }

    if (!row && !question) {
      try {
        row = await repo.findFirst({
          where: {
            user_id: params.user_id,
            artistId: artistId ?? null,
            release_id: release_id ?? null,
            period_days
          },
          orderBy: {
            created_at: "desc"
          },
          select: {
            id: true,
            status: true,
            period_days: true,
            filtersHash: true,
            contextSnapshot: true,
            aiResponse: true,
            error_message: true,
            created_at: true,
            updated_at: true
          }
        });
      } catch (error) {
        if (isAnalyticsAiStorageError(error)) {
          return null;
        }
        throw error;
      }
    }

    return row ? mapInsightRow(row) : null;
  }

  async requestAnalysis(params: RequestAnalysisParams): Promise<RequestAnalysisResult> {
    const user_id = params.role === "ADMIN" && params.targetUserId ? params.targetUserId : params.user_id;
    const artistId = normalizeId(params.artistId);
    const release_id = normalizeId(params.release_id);
    const platform = params.platform?.trim() || undefined;
    const period_days = clampPeriodDays(params.period_days);
    const question = normalizeQuestion(params.question);

    await ensureOwnership(this.prisma, {
      user_id,
      artistId,
      release_id
    });

    const filtersHash = createFiltersHash({
      user_id,
      artistId,
      release_id,
      platform,
      period_days,
      question
    });

    let repo: AnalyticsAiInsightRepo;
    try {
      repo = this.analyticsAiInsightRepo;
    } catch (error) {
      if (error instanceof Error && error.message.includes(AI_STORAGE_UNAVAILABLE_MESSAGE)) {
        return this.requestTransientAnalysis({
          user_id,
          artistId,
          release_id,
          platform,
          period_days,
          question,
          filtersHash
        });
      }
      throw error;
    }

    let processingRow: AnalyticsAiInsightRow | null;
    try {
      processingRow = await repo.findFirst({
        where: {
          user_id,
          status: AnalyticsAiInsightStatus.PROCESSING,
          // A review cut off by a restart must not block the button for good.
          created_at: { gte: new Date(Date.now() - 5 * 60 * 1000) }
        },
        orderBy: {
          created_at: "desc"
        },
        select: {
          id: true,
          status: true,
          period_days: true,
          filtersHash: true,
          contextSnapshot: true,
          aiResponse: true,
          error_message: true,
          created_at: true,
          updated_at: true
        }
      });
    } catch (error) {
      if (isAnalyticsAiStorageError(error)) {
        return this.requestTransientAnalysis({
          user_id,
          artistId,
          release_id,
          platform,
          period_days,
          question,
          filtersHash
        });
      }
      throw error;
    }

    if (processingRow) {
      return {
        status: "processing",
        insight: mapInsightRow(processingRow)
      };
    }

    let cachedRow: AnalyticsAiInsightRow | null;
    try {
      cachedRow = await repo.findFirst({
        where: {
          user_id,
          filtersHash,
          status: AnalyticsAiInsightStatus.SUCCESS,
          created_at: {
            gte: new Date(Date.now() - 6 * 60 * 60 * 1000)
          }
        },
        orderBy: {
          created_at: "desc"
        },
        select: {
          id: true,
          status: true,
          period_days: true,
          filtersHash: true,
          contextSnapshot: true,
          aiResponse: true,
          error_message: true,
          created_at: true,
          updated_at: true
        }
      });
    } catch (error) {
      if (isAnalyticsAiStorageError(error)) {
        return this.requestTransientAnalysis({
          user_id,
          artistId,
          release_id,
          platform,
          period_days,
          question,
          filtersHash
        });
      }
      throw error;
    }

    if (cachedRow) {
      return {
        status: "cached",
        insight: mapInsightRow(cachedRow)
      };
    }

    const aiAccess = await checkAiAccess(this.prisma, user_id);
    if (!aiAccess.allowed) {
      if (aiAccess.code === "ai_limit_reached") {
        return {
          status: "rate_limited",
          insight: null,
          retryAfterSeconds: 60 * 60
        };
      }
      throw new Error(aiAccess.reason ?? "Требуется подписка для AI.");
    }

    const context = await this.buildContext({
      user_id,
      artistId,
      release_id,
      platform,
      period_days,
      question
    });

    const contextSnapshot = {
      question: question ?? null,
      analytics_context: context
    };

    let processingInsight: AnalyticsAiInsightView;
    try {
      processingInsight = await this.saveInsight({
        user_id,
        artistId,
        release_id,
        period_days,
        filtersHash,
        contextSnapshot,
        status: AnalyticsAiInsightStatus.PROCESSING
      });
    } catch (error) {
      if (isAnalyticsAiStorageError(error)) {
        return this.requestTransientAnalysis({
          user_id,
          artistId,
          release_id,
          platform,
          period_days,
          question,
          filtersHash
        });
      }
      throw error;
    }

    try {
      await incrementAiUsage(this.prisma, user_id);

      console.info("[analytics-ai] request", {
        user_id,
        artistId: artistId ?? null,
        release_id: release_id ?? null,
        period_days,
        insightId: processingInsight.id,
        contextBytes: JSON.stringify(contextSnapshot).length
      });

      const aiResponse = await this.analyze(context, question);

      const successInsight = await this.saveInsight({
        user_id,
        artistId,
        release_id,
        period_days,
        filtersHash,
        contextSnapshot,
        status: AnalyticsAiInsightStatus.SUCCESS,
        aiResponse,
        existingInsightId: processingInsight.id
      });

      return {
        status: "success",
        insight: successInsight
      };
    } catch (error) {
      logAnalyticsAiRawError("requestAnalysis", error);
      const rawErrorMessage = error instanceof Error ? error.message.slice(0, 500) : "AI analyze failed";
      const error_message = sanitizeAnalyticsAiErrorMessage(rawErrorMessage);

      try {
        const failedInsight = await this.saveInsight({
          user_id,
          artistId,
          release_id,
          period_days,
          filtersHash,
          contextSnapshot,
          status: AnalyticsAiInsightStatus.FAILED,
          error_message,
          existingInsightId: processingInsight.id
        });

        return {
          status: "failed",
          insight: failedInsight
        };
      } catch (saveError) {
        if (isAnalyticsAiStorageError(saveError)) {
          return this.requestTransientAnalysis({
            user_id,
            artistId,
            release_id,
            platform,
            period_days,
            question,
            filtersHash
          });
        }
        throw saveError;
      }
    }
  }

  private async requestTransientAnalysis(params: {
    user_id: string;
    artistId?: string;
    release_id?: string;
    platform?: string;
    period_days: number;
    question?: string;
    filtersHash: string;
  }): Promise<RequestAnalysisResult> {
    const cached = recallReview(params.filtersHash);
    if (cached) return { status: "cached", insight: cached };

    // Every run is paid for: the plan and its limits are checked here too, not only with the table.
    const access = await checkAiAccess(this.prisma, params.user_id);
    if (!access.allowed && access.code !== "ai_limit_reached") {
      throw new Error(access.reason ?? "Требуется подписка для AI.");
    }
    const dayLimit = access.limits?.aiDayLimit ?? null;
    if (!access.allowed || (dayLimit !== null && reviewsToday(params.user_id) >= dayLimit)) {
      return { status: "rate_limited", insight: null, retryAfterSeconds: 60 * 60 };
    }
    if (!startReview(params.user_id)) {
      throw new Error("Разбор уже готовится. Подождите немного.");
    }
    try {
      return await this.runTransientAnalysis(params);
    } finally {
      finishReview(params.user_id);
    }
  }

  private async runTransientAnalysis(params: {
    user_id: string;
    artistId?: string;
    release_id?: string;
    platform?: string;
    period_days: number;
    question?: string;
    filtersHash: string;
  }): Promise<RequestAnalysisResult> {
    let context: AnalyticsContext;
    try {
      context = await this.buildContext({
        user_id: params.user_id,
        artistId: params.artistId,
        release_id: params.release_id,
        platform: params.platform,
        period_days: params.period_days,
        question: params.question
      });
    } catch (error) {
      if (isAnalyticsDataStorageError(error)) {
        context = buildEmptyContext({
          user_id: params.user_id,
          artistId: params.artistId,
          release_id: params.release_id,
          period_days: params.period_days
        });
      } else {
        throw error;
      }
    }

    const created_at = new Date().toISOString();
    const transientId = `transient-${Date.now()}`;

    try {
      countReview(params.user_id);
      await incrementAiUsage(this.prisma, params.user_id);
      const aiResponse = await this.analyze(context, params.question);
      const insight: AnalyticsAiInsightView = {
        id: transientId,
        status: "success",
        period_days: params.period_days,
        filters_hash: params.filtersHash,
        question: params.question ?? null,
        created_at: created_at,
        updated_at: created_at,
        error_message: null,
        response: aiResponse
      };
      // Under the page's own filters too, so reopening it shows the answer to a typed question.
      rememberReview([params.filtersHash, latestReviewKey(params)], insight);
      return { status: "success", insight };
    } catch (error) {
      logAnalyticsAiRawError("requestTransientAnalysis", error);
      const rawMessage = error instanceof Error ? error.message.slice(0, 500) : "AI analyze failed";
      const message = sanitizeAnalyticsAiErrorMessage(rawMessage);
      return {
        status: "failed",
        insight: {
          id: transientId,
          status: "failed",
          period_days: params.period_days,
          filters_hash: params.filtersHash,
          question: params.question ?? null,
          created_at: created_at,
          updated_at: created_at,
          error_message: message,
          response: null
        }
      };
    }
  }
}
