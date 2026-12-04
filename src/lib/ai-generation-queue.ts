import type { PrismaClient } from "@prisma/client";

import { buildAiResultFileUrl, copyAiResultToStorage } from "@/lib/ai-result-storage";
import { buildSongView, type SongView } from "@/lib/ai-song-details";
import { buildSongExtras } from "@/lib/ai-song-extras";
import { stemsTokenCost } from "@/lib/ai-studio-fal-models";
import { refundAiTokensForGeneration } from "@/lib/ai-token-service";
import { cancelFalQueueRequest, checkFalQueueRequest, type FalQueueSubmission } from "@/lib/fal";

/**
 * Videos go through the fal.ai queue: the request returns at once, and the result is picked up
 * later, by the studio page asking for the status or by the in-app timer. Tokens are paid up front
 * and given back if fal fails or never finishes.
 */

export const AI_QUEUE_STATUS_PROCESSING = "processing";
const AI_QUEUE_STATUS_SAVING = "saving";
const QUEUE_TIMEOUT_MS = 60 * 60 * 1000;
const SAVING_STUCK_MS = 10 * 60 * 1000;
export const AI_QUEUE_FAILED_MESSAGE = "Генерация не удалась. Токены вернули на баланс.";

export type StoredFalQueue = FalQueueSubmission & { submittedAt: string; endpointId: string };

type QueueRecord = {
  id: string;
  user_id: string;
  section: string;
  model_code: string;
  prompt: string;
  status: string;
  cost_tokens: number;
  result_url: string | null;
  error_message: string | null;
  parameters: unknown;
};

export type QueuedGenerationState =
  | { status: "processing" }
  | { status: "completed"; resultUrl: string | null; song?: SongView }
  | { status: "failed"; error: string; newBalance: number | null }
  | { status: "missing" };

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

export function readStoredFalQueue(parameters: unknown): StoredFalQueue | null {
  const queue = asRecord(asRecord(parameters).falQueue);
  const { requestId, statusUrl, responseUrl, submittedAt, endpointId } = queue;
  if (
    typeof requestId !== "string" ||
    typeof statusUrl !== "string" ||
    typeof responseUrl !== "string" ||
    typeof submittedAt !== "string"
  ) {
    return null;
  }
  return { requestId, statusUrl, responseUrl, submittedAt, endpointId: typeof endpointId === "string" ? endpointId : "" };
}

export function isFalQueueExpired(queue: Pick<StoredFalQueue, "submittedAt">, now: number = Date.now()): boolean {
  const submitted = Date.parse(queue.submittedAt);
  return Number.isFinite(submitted) && now - submitted > QUEUE_TIMEOUT_MS;
}

function songViewFor(record: Pick<QueueRecord, "id" | "section" | "prompt">, parameters: unknown): { song?: SongView } {
  if (record.section !== "audio") return {};
  return { song: buildSongView({ id: record.id, prompt: record.prompt, parameters, stemsTokenCost }) };
}

/** Marks the generation failed once and gives its tokens back. */
async function failQueuedGeneration(
  prisma: PrismaClient,
  record: QueueRecord,
  reason: string
): Promise<QueuedGenerationState> {
  const claimed = await prisma.ai_generations.updateMany({
    where: { id: record.id, status: { in: [AI_QUEUE_STATUS_PROCESSING, AI_QUEUE_STATUS_SAVING] } },
    data: { status: "failed", error_message: AI_QUEUE_FAILED_MESSAGE }
  });
  if (claimed.count === 0) {
    return { status: "failed", error: record.error_message ?? AI_QUEUE_FAILED_MESSAGE, newBalance: null };
  }

  console.warn("[ai-generation-queue] failed", { generationId: record.id, modelCode: record.model_code, reason });
  const refund =
    record.cost_tokens > 0
      ? await refundAiTokensForGeneration({
          prisma,
          userId: record.user_id,
          amount: record.cost_tokens,
          generationId: record.id,
          modelCode: record.model_code,
          reason
        })
      : null;
  if (refund && !refund.ok) {
    console.error("[ai-generation-queue] refund failed", { generationId: record.id, error: refund.error });
  }
  return { status: "failed", error: AI_QUEUE_FAILED_MESSAGE, newBalance: refund?.ok ? refund.newBalance : null };
}

/** One step for a queued generation: still running, saved to our storage, or failed and refunded. */
export async function advanceQueuedAiGeneration(params: {
  prisma: PrismaClient;
  generationId: string;
  userId?: string;
  now?: number;
}): Promise<QueuedGenerationState> {
  const record = (await params.prisma.ai_generations.findFirst({
    where: { id: params.generationId, ...(params.userId ? { user_id: params.userId } : {}) },
    select: {
      id: true,
      user_id: true,
      section: true,
      model_code: true,
      prompt: true,
      status: true,
      cost_tokens: true,
      result_url: true,
      error_message: true,
      parameters: true
    }
  })) as QueueRecord | null;
  if (!record) return { status: "missing" };
  if (record.status === "completed") {
    return { status: "completed", resultUrl: record.result_url, ...songViewFor(record, record.parameters) };
  }
  if (record.status === "failed") {
    return { status: "failed", error: record.error_message ?? AI_QUEUE_FAILED_MESSAGE, newBalance: null };
  }
  if (record.status !== AI_QUEUE_STATUS_PROCESSING) return { status: "processing" };

  const queue = readStoredFalQueue(record.parameters);
  if (!queue) return failQueuedGeneration(params.prisma, record, "no_queue_info");

  const check = await checkFalQueueRequest(queue).catch(() => ({ state: "pending" as const }));
  if (check.state === "pending") {
    if (!isFalQueueExpired(queue, params.now)) return { status: "processing" };
    await cancelFalQueueRequest({ responseUrl: queue.responseUrl });
    return failQueuedGeneration(params.prisma, record, "timeout");
  }
  if (check.state === "failed") return failQueuedGeneration(params.prisma, record, check.reason);

  // Finished: only one caller copies the file.
  const claimed = await params.prisma.ai_generations.updateMany({
    where: { id: record.id, status: AI_QUEUE_STATUS_PROCESSING },
    data: { status: AI_QUEUE_STATUS_SAVING }
  });
  if (claimed.count === 0) return { status: "processing" };

  const sourceUrl = check.resultUrl as string;
  try {
    const copy = await copyAiResultToStorage({
      userId: record.user_id,
      generationId: record.id,
      section: record.section,
      sourceUrl
    });
    const resultUrl = copy ? buildAiResultFileUrl(record.id) : sourceUrl;
    // Songs, like Suno: title, lyrics with timings and their own cover (never blocks the song).
    const song =
      record.section === "audio"
        ? await buildSongExtras({
            userId: record.user_id,
            generationId: record.id,
            prompt: record.prompt,
            parameters: record.parameters,
            output: check.output
          }).catch(() => null)
        : null;
    await params.prisma.ai_generations.update({
      where: { id: record.id },
      data: {
        status: "completed",
        result_url: resultUrl,
        error_message: null,
        parameters: {
          ...asRecord(record.parameters),
          sourceUrl,
          ...(copy ? { resultStorageKey: copy.storageKey } : {}),
          ...(song ? { song } : {})
        } as object
      }
    });
    return {
      status: "completed",
      resultUrl,
      ...songViewFor(record, { ...asRecord(record.parameters), ...(song ? { song } : {}) })
    };
  } catch (error) {
    await params.prisma.ai_generations
      .updateMany({ where: { id: record.id, status: AI_QUEUE_STATUS_SAVING }, data: { status: AI_QUEUE_STATUS_PROCESSING } })
      .catch(() => null);
    console.error("[ai-generation-queue] save failed", {
      generationId: record.id,
      error: error instanceof Error ? error.message : String(error)
    });
    return { status: "processing" };
  }
}

/** Timer pass: finishes generations whose page was closed, oldest first. */
export async function sweepQueuedAiGenerations(prisma: PrismaClient, limit = 20) {
  // A save that died with the process goes back to the queue check.
  await prisma.ai_generations.updateMany({
    where: { status: AI_QUEUE_STATUS_SAVING, updated_at: { lt: new Date(Date.now() - SAVING_STUCK_MS) } },
    data: { status: AI_QUEUE_STATUS_PROCESSING }
  });
  const pending = await prisma.ai_generations.findMany({
    where: { status: AI_QUEUE_STATUS_PROCESSING },
    orderBy: { created_at: "asc" },
    take: limit,
    select: { id: true }
  });
  const results: Record<string, number> = {};
  for (const item of pending) {
    const state = await advanceQueuedAiGeneration({ prisma, generationId: item.id }).catch(() => ({ status: "processing" as const }));
    results[state.status] = (results[state.status] ?? 0) + 1;
  }
  return { checked: pending.length, results };
}
