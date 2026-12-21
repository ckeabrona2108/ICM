import type { PrismaClient } from "@prisma/client";
import { z } from "zod";

import { getAiStudioModelCatalog } from "@/lib/ai-studio-model-service";
import { callFalEndpoint, submitFalQueueRequest } from "@/lib/fal";
import { isAnyPrismaTableMissingError } from "@/lib/prisma-errors";
import { getAiTokenBalance, refundAiTokensForGeneration, spendAiTokensForGeneration } from "@/lib/ai-token-service";
import { resolveAiStudioGenerationCostTokens } from "@/lib/ai-studio";
import {
  REFERENCE_SONG_MAX_LYRICS,
  audioModelTakesReference,
  buildStudioModelInput,
  imageModelCanEdit,
  readSongParameters,
  referenceSongLyrics,
  videoModelTakesImage
} from "@/lib/ai-studio-fal-models";
import { buildAiResultFileUrl, copyAiResultToStorage, readAiResultStorageKey } from "@/lib/ai-result-storage";
import { createPresignedDownload } from "@/lib/s3";
import { AI_QUEUE_STATUS_PROCESSING, type StoredFalQueue } from "@/lib/ai-generation-queue";

export const aiStudioReferenceFileSchema = z.object({
  name: z.string().trim().min(1, "Reference file name is required."),
  kind: z.enum(["image", "audio"]),
  size: z.number().int().min(0),
  uploadId: z.string().trim().optional(),
  storageKey: z.string().trim().optional(),
  url: z.string().trim().optional(),
  /** «Изменить»: the photo is the artist's own earlier result. */
  generationId: z.string().trim().optional()
});

export const aiStudioGenerateRequestSchema = z.object({
  section: z.enum(["chat", "image", "video", "audio"]),
  prompt: z.string().trim().min(6, "Prompt is required.").max(5000),
  modelId: z.string().trim().min(1, "Model is required."),
  parameters: z.record(z.string()).default({}),
  referenceFiles: z.array(aiStudioReferenceFileSchema).max(8).default([]),
  mode: z.string().trim().optional(),
  priority: z.string().trim().optional(),
  earlyAccess: z.boolean().default(false)
});

export type AiStudioGenerateRequest = z.infer<typeof aiStudioGenerateRequestSchema>;

export interface AiStudioGenerateGeneration {
  id: string;
  section: string;
  modelCode: string;
  prompt: string;
  status: string;
  costTokens: number;
  resultUrl: string | null;
  createdAt: string;
}

export interface AiStudioGenerateSuccess {
  ok: true;
  newBalance: number;
  transactionId: string;
  previewUrl?: string | null;
  generation: AiStudioGenerateGeneration | null;
  assistantText?: string | null;
}

export interface AiStudioGenerateFailure {
  ok: false;
  error: string;
}

type AiGenerationRecord = {
  id: string;
  section: string;
  model_code: string;
  prompt: string;
  status: string;
  cost_tokens: number;
  result_url: string | null;
  created_at: Date;
};

type AiStudioGenerationBootstrapClient = Pick<PrismaClient, "$executeRawUnsafe">;

async function ensureAiGenerationStorageSchema(prisma: AiStudioGenerationBootstrapClient): Promise<void> {
  if (typeof prisma.$executeRawUnsafe !== "function") {
    return;
  }

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "icecream"."ai_generations" (
      "id" UUID NOT NULL DEFAULT gen_random_uuid(),
      "user_id" UUID NOT NULL,
      "ai_model_id" UUID,
      "section" TEXT NOT NULL,
      "model_code" TEXT NOT NULL,
      "prompt" TEXT NOT NULL,
      "input_files" JSONB,
      "parameters" JSONB,
      "cost_tokens" INTEGER NOT NULL DEFAULT 0,
      "status" TEXT NOT NULL DEFAULT 'queued',
      "result_url" TEXT,
      "error_message" TEXT,
      "created_at" TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updated_at" TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "ai_generations_pkey" PRIMARY KEY ("id"),
      CONSTRAINT "ai_generations_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "icecream"."user"("id") ON DELETE CASCADE ON UPDATE CASCADE
    )
  `);

  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "ai_generations_user_id_created_at_idx"
    ON "icecream"."ai_generations"("user_id", "created_at")
  `);

  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "ai_generations_section_status_idx"
    ON "icecream"."ai_generations"("section", "status")
  `);
}

function isGenerationStorageError(error: unknown): boolean {
  if (isAnyPrismaTableMissingError(error, ["ai_generations"])) {
    return true;
  }
  const message = error instanceof Error ? error.message : String(error ?? "");
  return /relation .*ai_generations.* does not exist|table .*ai_generations.* does not exist|column .*ai_model_id.* does not exist/i.test(
    message
  );
}

function encodeDataUrl(text: string, mime = "text/plain;charset=utf-8"): string {
  return `data:${mime},${encodeURIComponent(text)}`;
}

function parseDurationSeconds(value: string | undefined): number | null {
  if (!value) return null;
  const match = value.match(/(\d+(?:[.,]\d+)?)/u);
  if (!match) return null;
  const duration = Number(match[1].replace(",", "."));
  return Number.isFinite(duration) && duration > 0 ? duration : null;
}

export function mapSectionFalInput(params: {
  section: "image" | "video" | "audio";
  prompt: string;
  modelName: string;
  parameters?: Record<string, string>;
}): Record<string, unknown> {
  const result: Record<string, unknown> = {
    prompt: params.prompt
  };
  const parameters = params.parameters ?? {};

  if (params.section === "image") {
    if (parameters.Style) result.style = parameters.Style;
    if (parameters.Quality) result.quality = parameters.Quality;
    if (parameters.Format) result.aspect_ratio = parameters.Format;
    result.num_images = 1;
    result.output_format = "png";
    result.safety_tolerance = "4";
    return result;
  }

  if (params.section === "video") {
    if (parameters.Duration) result.duration = parseDurationSeconds(parameters.Duration) ?? parameters.Duration;
    if (parameters.Quality) result.resolution = parameters.Quality;
    if (parameters.Format) result.aspect_ratio = parameters.Format;
    result.sync_mode = false;
    result.limit_generations = true;
    return result;
  }

  // Music models read one free-text prompt, so the user's style tags and "no vocals" go into it.
  const style = parameters.Style?.trim();
  const instrumental = parameters.Type === "Инструментал";
  result.prompt = [params.prompt.trim(), style ? `Style: ${style}` : "", instrumental ? "Instrumental, no vocals" : ""]
    .filter(Boolean)
    .join(". ");
  if (parameters.Type) result.type = parameters.Type;
  if (style) result.style = style;
  if (parameters.Length) result.length = parameters.Length;
  result.model = params.modelName;
  return result;
}

export function buildChatAssistantText(prompt: string): string {
  const normalized = prompt.trim().toLowerCase();
  if (/кто ты|who are you|что ты такое|ты кто/u.test(normalized)) {
    return "Я ICECREAMMUSIC AI Агент. Я помогаю с чатом, обложками, видео, музыкой, референсами и токенами внутри AI Студии.";
  }
  if (!normalized) {
    return "Напишите задачу, и я помогу разобрать её по шагам или собрать готовый промпт для генерации.";
  }

  const wantsActionPlan =
    /(?:нужн|надо|сделай|помоги|придумай|опиши|объясни|разбер|улучши|сгенерируй|настрой|собер)/u.test(normalized) ||
    normalized.includes("?");

  if (/обложк|cover|арт|art|poster|visual|визуал/u.test(normalized)) {
    return [
      "Понял задачу по визуалу.",
      "Я помогу собрать композицию, стиль, цветовой акцент и короткий промпт для генерации.",
      "Если нужно, могу сразу предложить минимал, cinematic или promo-вариант."
    ].join(" ");
  }

  if (/музык|трек|песня|сведение|bpm|beat|lyrics|лирик/u.test(normalized)) {
    return [
      "Понял задачу по музыке.",
      "Я помогу с идеей трека, структурой, настроением, BPM и текстовым промптом для генерации.",
      "Если хочешь, могу сразу предложить куплет, припев и аранжировочную схему."
    ].join(" ");
  }

  if (/видео|reel|тизер|clip|ролик|монтаж/u.test(normalized)) {
    return [
      "Понял задачу по видео.",
      "Я помогу сформировать сцену, движение, длительность, темп монтажа и визуальный стиль.",
      "Если нужно, сделаю короткий бриф под вертикальный или горизонтальный формат."
    ].join(" ");
  }

  if (wantsActionPlan) {
    return [
      "Понял задачу.",
      "Вот как я бы это разложил: сначала цель, затем формат, затем ограничения и финальный результат.",
      "Если хочешь, я сразу соберу это в готовый промпт или пошаговый план."
    ].join(" ");
  }

  return [
    "Понял.",
    "Я могу помочь уточнить задачу, предложить вариант ответа или превратить запрос в рабочий промпт.",
    "Напишите, что именно нужно получить в финале."
  ].join(" ");
}

const REFERENCE_LINK_SECONDS = 60 * 60;

/**
 * Links fal can download for the photos attached to an image request. Only the artist's own
 * uploads and own results count: the storage key is looked up by id, never taken from the browser.
 */
async function resolveReferenceImageUrls(params: {
  prisma: PrismaClient;
  userId: string;
  referenceFiles: AiStudioGenerateRequest["referenceFiles"];
  /** Photos by default; "audio" resolves the reference track of a song. */
  kind?: "image" | "audio";
}): Promise<string[]> {
  const kind = params.kind ?? "image";
  const urls: string[] = [];
  for (const file of params.referenceFiles) {
    if (file.kind !== kind) continue;
    let storageKey: string | null = null;
    if (file.generationId) {
      const generation = await params.prisma.ai_generations
        .findFirst({
          where: { id: file.generationId, user_id: params.userId, section: kind },
          select: { parameters: true }
        })
        .catch(() => null);
      storageKey = generation ? readAiResultStorageKey(generation.parameters) : null;
    } else if (file.uploadId) {
      const upload = await params.prisma.ai_uploads
        .findFirst({ where: { id: file.uploadId, user_id: params.userId }, select: { storage_key: true } })
        .catch(() => null);
      storageKey = upload?.storage_key ?? null;
    }
    if (!storageKey) continue;
    const link = await createPresignedDownload({ key: storageKey, expiresIn: REFERENCE_LINK_SECONDS }).catch(() => null);
    if (link && !link.mock && /^https:\/\//u.test(link.url)) urls.push(link.url);
  }
  return urls;
}

function buildFalRequest(params: {
  section: "image" | "video" | "audio";
  prompt: string;
  modelName: string;
  modelId: string;
  parameters?: Record<string, string>;
  imageUrls?: string[];
}): { falInput: Record<string, unknown>; endpointId: string } {
  const catalogRequest = buildStudioModelInput({
    modelId: params.modelId,
    prompt: params.prompt,
    parameters: params.parameters,
    imageUrls: params.imageUrls
  });
  const falInput =
    catalogRequest?.input ??
    mapSectionFalInput({
      section: params.section,
      prompt: params.prompt,
      modelName: params.modelName,
      parameters: params.parameters
    });
  return { falInput, endpointId: catalogRequest?.endpointId ?? params.modelId };
}

async function buildMediaPreview(params: {
  section: "image" | "video" | "audio";
  prompt: string;
  modelName: string;
  modelId: string;
  parameters?: Record<string, string>;
  imageUrls?: string[];
}): Promise<{ resultUrl: string; assistantText: string | null }> {
  // Catalog models get an input built for their own schema; anything else keeps the generic mapping.
  const { falInput, endpointId } = buildFalRequest(params);
  // New video/music models often take minutes; images with high quality up to a minute.
  const timeoutMs = params.section === "video" ? 240_000 : params.section === "audio" ? 150_000 : 90_000;

  try {
    const result = await callFalEndpoint({
      modelId: endpointId,
      input: falInput,
      timeoutMs
    });

    if (result.resultUrl) {
      return {
        resultUrl: result.resultUrl,
        assistantText: null
      };
    }
  } catch (error) {
    console.error("[ai-generation] fal_media_error", {
      section: params.section,
      modelId: params.modelId,
      error: error instanceof Error ? error.message : String(error ?? "unknown")
    });
    throw error instanceof Error ? error : new Error("Не удалось получить результат генерации.");
  }

  throw new Error("Модель не вернула медиафайл. Попробуйте другой запрос или другую модель.");
}

export async function createAiStudioGeneration(params: {
  prisma: PrismaClient;
  userId: string;
  request: AiStudioGenerateRequest;
}): Promise<AiStudioGenerateSuccess | AiStudioGenerateFailure> {
  const catalog = await getAiStudioModelCatalog();
  const models = catalog.sections[params.request.section] ?? [];
  const selectedModel =
    params.request.section === "chat"
      ? {
          id: params.request.modelId,
          label: params.request.modelId,
          priceTokens: params.request.priority === "Priority" ? 35 : 25
        }
      : models.find((item) => item.id === params.request.modelId);

  if (!selectedModel) {
    return { ok: false as const, error: "Модель не найдена." };
  }

  // Video takes one photo, the first frame of the clip. Anything a model would ignore is refused,
  // so the artist never pays for a reference the model does not see.
  if (params.request.section === "video" && params.request.referenceFiles.length > 0) {
    if (params.request.referenceFiles.some((file) => file.kind !== "image")) {
      return { ok: false as const, error: "К видео можно прикрепить только фото. Уберите аудиофайл." };
    }
    if (params.request.referenceFiles.length > 1) {
      return { ok: false as const, error: "К видео можно прикрепить одно фото: оно станет первым кадром. Оставьте одно." };
    }
    if (!videoModelTakesImage(selectedModel.id)) {
      return { ok: false as const, error: "Эта модель не оживляет фото. Выберите другую модель видео." };
    }
  }
  // Songs: one reference track, sung with the artist's own words, by the one model that takes it.
  const audioReferences = params.request.section === "audio" ? params.request.referenceFiles : [];
  if (params.request.section === "audio") {
    const takesReference = audioModelTakesReference(selectedModel.id);
    if (audioReferences.length > 0) {
      if (audioReferences.some((file) => file.kind !== "audio")) {
        return { ok: false as const, error: "К песне можно прикрепить только трек — MP3 или WAV." };
      }
      if (audioReferences.length > 1) {
        return { ok: false as const, error: "Прикрепите один трек-референс." };
      }
      if (!/\.(mp3|wav)$/iu.test(audioReferences[0].name)) {
        return { ok: false as const, error: "Референс нужен в MP3 или WAV и длиннее 15 секунд." };
      }
      if (!takesReference) {
        return { ok: false as const, error: "Песню по треку делает модель «MiniMax по референсу» — выберите её." };
      }
    } else if (takesReference) {
      return { ok: false as const, error: "Прикрепите свой трек как референс — MP3 или WAV длиннее 15 секунд." };
    }
    if (takesReference) {
      const song = readSongParameters(params.request.parameters);
      const words = referenceSongLyrics(params.request.prompt);
      if (!song.lyricsMode || !words) {
        return { ok: false as const, error: "Для песни по референсу впишите свои слова во вкладке «Свой текст»." };
      }
      if (words.length > REFERENCE_SONG_MAX_LYRICS) {
        return {
          ok: false as const,
          error: `По референсу модель споёт до ${REFERENCE_SONG_MAX_LYRICS} символов текста — сейчас ${words.length}. Оставьте куплет и припев.`
        };
      }
    }
  }
  const imageReferences =
    params.request.section === "image" || params.request.section === "video"
      ? params.request.referenceFiles.filter((file) => file.kind === "image")
      : [];
  if (params.request.section === "image" && imageReferences.length > 0 && !imageModelCanEdit(selectedModel.id)) {
    return {
      ok: false as const,
      error: "Эта модель не работает с фото. Выберите Nano Banana, Seedream, GPT Image или Ideogram."
    };
  }

  const costTokens = resolveAiStudioGenerationCostTokens({
    section: params.request.section,
    modelCode: selectedModel.id,
    modelPriceTokens: selectedModel.priceTokens ?? 0,
    parameters: params.request.parameters,
    referenceImageCount: imageReferences.length
  });
  if (costTokens <= 0) {
    return { ok: false as const, error: "Неверная стоимость модели." };
  }

  // fal.ai bills us as soon as it runs, so a user who cannot pay must never reach it.
  const balance = await getAiTokenBalance(params.prisma, params.userId).catch(() => null);
  if (balance === null) {
    return { ok: false as const, error: "Не удалось проверить баланс токенов. Попробуйте ещё раз." };
  }
  if (balance < costTokens) {
    return { ok: false as const, error: `Недостаточно токенов: нужно ${costTokens}.` };
  }

  await ensureAiGenerationStorageSchema(params.prisma);

  // Checked before paying: a photo we cannot hand to the model must not cost the artist tokens.
  // For a song the same list carries the reference track's link.
  let imageUrls: string[] = [];
  if (audioReferences.length > 0) {
    imageUrls = await resolveReferenceImageUrls({
      prisma: params.prisma,
      userId: params.userId,
      referenceFiles: audioReferences,
      kind: "audio"
    });
    if (imageUrls.length === 0) {
      return { ok: false as const, error: "Не удалось открыть прикреплённый трек. Загрузите его ещё раз." };
    }
  }
  if (imageReferences.length > 0) {
    imageUrls = await resolveReferenceImageUrls({
      prisma: params.prisma,
      userId: params.userId,
      referenceFiles: imageReferences
    });
    if (imageUrls.length === 0) {
      return { ok: false as const, error: "Не удалось открыть прикреплённое фото. Загрузите его ещё раз." };
    }
  }

  // Like Suno: songs, pictures and videos run in the fal.ai queue, so closing the page does not lose them.
  if (params.request.section !== "chat") {
    const queued = await startQueuedMediaGeneration({
      prisma: params.prisma,
      userId: params.userId,
      request: params.request,
      modelId: selectedModel.id,
      modelName: selectedModel.label,
      costTokens,
      section: params.request.section,
      imageUrls
    });
    // null: the generations table is unavailable, so fall back to waiting for fal in the request.
    if (queued) return queued;
  }

  const storedParameters = {
    ...params.request.parameters,
    mode: params.request.mode ?? null,
    priority: params.request.priority ?? null,
    earlyAccess: params.request.earlyAccess
  };
  let generationRecord: AiGenerationRecord | null = null;

  try {
    generationRecord = await params.prisma.ai_generations.create({
      data: {
        user_id: params.userId,
        ai_model_id: null,
        section: params.request.section,
        model_code: selectedModel.id,
        prompt: params.request.prompt,
        input_files: params.request.referenceFiles.length > 0 ? params.request.referenceFiles : undefined,
        parameters: storedParameters,
        cost_tokens: costTokens,
        status: "queued"
      }
    });
  } catch (error) {
    if (!isGenerationStorageError(error)) {
      throw error;
    }
  }
  // Media is paid before the model runs, so without a record to refund against nothing is started.
  if (!generationRecord && params.request.section !== "chat") {
    return { ok: false as const, error: "Студия временно недоступна. Попробуйте позже." };
  }

  const spendResult = await spendAiTokensForGeneration({
    prisma: params.prisma,
    userId: params.userId,
    amount: costTokens,
    generationId: generationRecord?.id ?? "00000000-0000-0000-0000-000000000000",
    section: params.request.section,
    modelCode: selectedModel.id,
    modelName: selectedModel.label,
    prompt: params.request.prompt,
    metadata: {
      parameters: params.request.parameters,
      referenceFiles: params.request.referenceFiles,
      mode: params.request.mode ?? null,
      priority: params.request.priority ?? null,
      earlyAccess: params.request.earlyAccess
    }
  });

  if (!spendResult.ok) {
    if (generationRecord) {
      await params.prisma.ai_generations
        .delete({
          where: { id: generationRecord.id }
        })
        .catch(() => null);
    }
    return { ok: false as const, error: spendResult.error };
  }

  // The artist has paid; only now the model runs (fal bills us per call). If it fails, the tokens go back.
  let preview: { resultUrl: string; assistantText: string | null };
  try {
    preview =
      params.request.section === "chat"
        ? {
            resultUrl: encodeDataUrl(buildChatAssistantText(params.request.prompt)),
            assistantText: buildChatAssistantText(params.request.prompt)
          }
        : await buildMediaPreview({
            section: params.request.section,
            prompt: params.request.prompt,
            modelName: selectedModel.label,
            modelId: selectedModel.id,
            parameters: params.request.parameters,
            imageUrls
          });
  } catch (error) {
    const reason = error instanceof Error ? error.message : "Генерация не удалась.";
    if (generationRecord) {
      await refundAiTokensForGeneration({
        prisma: params.prisma,
        userId: params.userId,
        amount: costTokens,
        generationId: generationRecord.id,
        modelCode: selectedModel.id,
        reason
      }).catch((refundError: unknown) => {
        console.error("[ai-generation] refund_failed", { generationId: generationRecord?.id, refundError });
      });
      await params.prisma.ai_generations
        .update({ where: { id: generationRecord.id }, data: { status: "failed", error_message: reason.slice(0, 500) } })
        .catch(() => null);
    }
    return { ok: false as const, error: `${reason} Токены вернулись на баланс.` };
  }

  // Paid for: keep our own copy, so the studio shows and downloads it from our site, not fal's CDN.
  let resultUrl = preview.resultUrl;
  let resultStorageKey: string | null = null;
  if (generationRecord && params.request.section !== "chat") {
    const copy = await copyAiResultToStorage({
      userId: params.userId,
      generationId: generationRecord.id,
      section: params.request.section,
      sourceUrl: preview.resultUrl
    });
    if (copy) {
      resultStorageKey = copy.storageKey;
      resultUrl = buildAiResultFileUrl(generationRecord.id);
    }
  }

  if (generationRecord) {
    try {
      generationRecord = await params.prisma.ai_generations.update({
        where: { id: generationRecord.id },
        data: {
          status: "completed",
          result_url: resultUrl,
          error_message: null,
          ...(resultStorageKey
            ? { parameters: { ...storedParameters, resultStorageKey, sourceUrl: preview.resultUrl } }
            : {})
        }
      });
    } catch (error) {
      if (!isGenerationStorageError(error)) {
        throw error;
      }
    }
  }

  return {
    ok: true as const,
    newBalance: spendResult.newBalance,
    transactionId: spendResult.transactionId,
    previewUrl: resultUrl,
    assistantText: preview.assistantText,
    generation: generationRecord
      ? {
          id: generationRecord.id,
          section: generationRecord.section,
          modelCode: generationRecord.model_code,
          prompt: generationRecord.prompt,
          status: generationRecord.status,
          costTokens: generationRecord.cost_tokens,
          resultUrl: generationRecord.result_url,
          createdAt: generationRecord.created_at.toISOString()
        }
      : null
  };
}

function toGenerationResponse(record: AiGenerationRecord): AiStudioGenerateGeneration {
  return {
    id: record.id,
    section: record.section,
    modelCode: record.model_code,
    prompt: record.prompt,
    status: record.status,
    costTokens: record.cost_tokens,
    resultUrl: record.result_url,
    createdAt: record.created_at.toISOString()
  };
}

/**
 * Media: pay, put the request in the fal.ai queue and answer at once with a "processing" generation.
 * The result is picked up by GET /api/ai/generations/<id>/status or by the in-app timer, so the
 * artist can close the page and find the result later.
 */
async function startQueuedMediaGeneration(params: {
  prisma: PrismaClient;
  userId: string;
  request: AiStudioGenerateRequest;
  modelId: string;
  modelName: string;
  costTokens: number;
  section: "image" | "video" | "audio";
  imageUrls: string[];
}): Promise<AiStudioGenerateSuccess | AiStudioGenerateFailure | null> {
  const storedParameters = {
    ...params.request.parameters,
    mode: params.request.mode ?? null,
    priority: params.request.priority ?? null,
    earlyAccess: params.request.earlyAccess
  };

  let record: AiGenerationRecord;
  try {
    record = await params.prisma.ai_generations.create({
      data: {
        user_id: params.userId,
        ai_model_id: null,
        section: params.section,
        model_code: params.modelId,
        prompt: params.request.prompt,
        input_files: params.request.referenceFiles.length > 0 ? params.request.referenceFiles : undefined,
        parameters: storedParameters,
        cost_tokens: params.costTokens,
        status: "queued"
      }
    });
  } catch (error) {
    if (isGenerationStorageError(error)) return null;
    throw error;
  }

  const spendResult = await spendAiTokensForGeneration({
    prisma: params.prisma,
    userId: params.userId,
    amount: params.costTokens,
    generationId: record.id,
    section: params.section,
    modelCode: params.modelId,
    modelName: params.modelName,
    prompt: params.request.prompt,
    metadata: {
      parameters: params.request.parameters,
      referenceFiles: params.request.referenceFiles,
      mode: params.request.mode ?? null,
      priority: params.request.priority ?? null,
      earlyAccess: params.request.earlyAccess,
      queued: true
    }
  });
  if (!spendResult.ok) {
    await params.prisma.ai_generations.delete({ where: { id: record.id } }).catch(() => null);
    return { ok: false as const, error: spendResult.error };
  }

  const { falInput, endpointId } = buildFalRequest({
    section: params.section,
    prompt: params.request.prompt,
    modelName: params.modelName,
    modelId: params.modelId,
    parameters: params.request.parameters,
    imageUrls: params.imageUrls
  });

  let falQueue: StoredFalQueue;
  try {
    const submission = await submitFalQueueRequest({ modelId: endpointId, input: falInput });
    falQueue = { ...submission, endpointId, submittedAt: new Date().toISOString() };
  } catch (error) {
    console.error("[ai-generation] fal_queue_submit_error", {
      modelId: params.modelId,
      error: error instanceof Error ? error.message : String(error ?? "unknown")
    });
    await params.prisma.ai_generations
      .update({ where: { id: record.id }, data: { status: "failed", error_message: "Не удалось запустить генерацию." } })
      .catch(() => null);
    const refund = await refundAiTokensForGeneration({
      prisma: params.prisma,
      userId: params.userId,
      amount: params.costTokens,
      generationId: record.id,
      modelCode: params.modelId,
      reason: "queue_submit_failed"
    });
    if (!refund.ok) {
      console.error("[ai-generation] queue_refund_error", { generationId: record.id, error: refund.error });
    }
    return {
      ok: false as const,
      error: refund.ok
        ? "Не удалось запустить генерацию. Токены вернули на баланс, попробуйте ещё раз."
        : "Не удалось запустить генерацию. Напишите в поддержку, вернём токены."
    };
  }

  const processing = await params.prisma.ai_generations.update({
    where: { id: record.id },
    data: {
      status: AI_QUEUE_STATUS_PROCESSING,
      parameters: { ...storedParameters, falQueue }
    }
  });

  return {
    ok: true as const,
    newBalance: spendResult.newBalance,
    transactionId: spendResult.transactionId,
    previewUrl: null,
    assistantText: null,
    generation: toGenerationResponse(processing)
  };
}
