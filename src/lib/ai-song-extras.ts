import { randomUUID } from "node:crypto";

import type { PrismaClient } from "@prisma/client";

import { copyAiResultToStorage, readAiResultStorageKey } from "@/lib/ai-result-storage";
import {
  buildSongCoverPrompt,
  buildSongTitle,
  readModelLyricSections,
  readStoredSongDetails,
  songSecondsForStems,
  splitOwnLyrics,
  SONG_STEM_LABELS,
  type StoredSongDetails
} from "@/lib/ai-song-details";
import { SONG_COVER_MODEL_ID, SONG_STEMS_MODEL_ID, stemsTokenCost } from "@/lib/ai-studio-fal-models";
import { refundAiTokensForGeneration, spendAiTokensForGeneration } from "@/lib/ai-token-service";
import { callFalEndpoint } from "@/lib/fal";
import { createPresignedDownload } from "@/lib/s3";

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function readDurationMs(output: unknown): number | null {
  const record = asRecord(output);
  const candidates = [record.duration, asRecord(record.audio).duration, asRecord(record.audio_file).duration];
  for (const value of candidates) {
    const number = typeof value === "string" ? Number(value) : value;
    if (typeof number === "number" && Number.isFinite(number) && number > 0) {
      // Mureka reports milliseconds; a bare number under 1 000 is seconds.
      return number < 1000 ? Math.round(number * 1000) : Math.round(number);
    }
  }
  return null;
}

/**
 * When a song is ready: its lyrics (with timings if the model gave them), a title and its own
 * cover. The cover is paid inside the song price; if it fails the song simply has none.
 */
export async function buildSongExtras(params: {
  userId: string;
  generationId: string;
  prompt: string;
  parameters: unknown;
  output: unknown;
}): Promise<StoredSongDetails> {
  const parameters = asRecord(params.parameters);
  const lyricsMode = parameters.Mode === "lyrics";
  const style = typeof parameters.Style === "string" ? parameters.Style : "";
  const durationMs = readDurationMs(params.output);
  const modelSections = readModelLyricSections(params.output, durationMs);
  const sections = modelSections.length > 0 ? modelSections : lyricsMode ? splitOwnLyrics(params.prompt) : [];
  const title = buildSongTitle({ sections, prompt: lyricsMode ? "" : params.prompt, style });

  let coverStorageKey: string | undefined;
  try {
    const cover = await callFalEndpoint({
      modelId: SONG_COVER_MODEL_ID,
      input: {
        prompt: buildSongCoverPrompt({ title, style, prompt: lyricsMode ? "" : params.prompt }),
        image_size: "square_hd",
        num_images: 1
      },
      timeoutMs: 45_000
    });
    if (cover.resultUrl) {
      const copy = await copyAiResultToStorage({
        userId: params.userId,
        generationId: `${params.generationId}-cover`,
        section: "image",
        sourceUrl: cover.resultUrl
      });
      coverStorageKey = copy?.storageKey;
    }
  } catch (error) {
    console.error("[ai-song] cover_failed", {
      generationId: params.generationId,
      error: error instanceof Error ? error.message : String(error ?? "unknown")
    });
  }

  return {
    title,
    sections: modelSections.length > 0 ? modelSections : undefined,
    durationMs,
    ...(coverStorageKey ? { coverStorageKey } : {})
  };
}

const STEMS_STUCK_MS = 10 * 60 * 1000;

export type SplitStemsResult =
  | { ok: true; stems: Record<string, string>; newBalance: number | null }
  | { ok: false; error: string; status: number };

/**
 * «Разделить на дорожки»: pay, let Demucs split the stored song, keep each stem in our storage.
 * A failure gives the tokens back. Owner only; a song is split once, later calls return the stems.
 */
export async function splitSongIntoStems(params: {
  prisma: PrismaClient;
  userId: string;
  generationId: string;
}): Promise<SplitStemsResult> {
  const record = await params.prisma.ai_generations.findFirst({
    where: { id: params.generationId, user_id: params.userId, section: "audio", status: "completed" },
    select: { id: true, model_code: true, prompt: true, parameters: true }
  });
  if (!record) return { ok: false, error: "Песня не найдена.", status: 404 };

  const stored = readStoredSongDetails(record.parameters);
  if (stored.stems && Object.keys(stored.stems).length > 0) {
    return { ok: true, stems: stored.stems, newBalance: null };
  }
  const sourceKey = readAiResultStorageKey(record.parameters);
  if (!sourceKey) return { ok: false, error: "Файл песни недоступен.", status: 409 };

  const parameters = asRecord(record.parameters);
  const song = asRecord(parameters.song);
  const startedAt = typeof song.stemsStartedAt === "string" ? Date.parse(song.stemsStartedAt) : NaN;
  if (Number.isFinite(startedAt) && Date.now() - startedAt < STEMS_STUCK_MS) {
    return { ok: false, error: "Дорожки уже делятся, подождите минуту.", status: 409 };
  }

  const seconds = songSecondsForStems(stored.durationMs ?? null, typeof parameters.Length === "string" ? parameters.Length : undefined);
  const costTokens = stemsTokenCost(seconds);
  // Its own ledger id: a failed try refunds only itself and the next try can pay again.
  const chargeId = randomUUID();

  await params.prisma.ai_generations.update({
    where: { id: record.id },
    data: { parameters: { ...parameters, song: { ...song, stemsStartedAt: new Date().toISOString() } } as object }
  });

  const spend = await spendAiTokensForGeneration({
    prisma: params.prisma,
    userId: params.userId,
    amount: costTokens,
    generationId: chargeId,
    section: "audio",
    modelCode: SONG_STEMS_MODEL_ID,
    modelName: "Дорожки",
    prompt: record.prompt,
    metadata: { kind: "stems", songGenerationId: record.id, seconds }
  });
  if (!spend.ok) {
    await clearStemsStart(params.prisma, record.id);
    return { ok: false, error: spend.error, status: 402 };
  }

  try {
    const link = await createPresignedDownload({ key: sourceKey, expiresIn: 60 * 60 });
    const result = await callFalEndpoint({
      modelId: SONG_STEMS_MODEL_ID,
      input: { audio_url: link.url },
      timeoutMs: 240_000
    });
    const output = asRecord(result.output);
    const stems: Record<string, string> = {};
    for (const name of Object.keys(SONG_STEM_LABELS)) {
      const value = output[name];
      const url = typeof value === "string" ? value : asRecord(value).url;
      if (typeof url !== "string" || !url) continue;
      const copy = await copyAiResultToStorage({
        userId: params.userId,
        generationId: `${record.id}-stem-${name}`,
        section: "audio",
        sourceUrl: url
      });
      if (copy) stems[name] = copy.storageKey;
    }
    if (Object.keys(stems).length === 0) throw new Error("no_stems_in_result");

    const fresh = await params.prisma.ai_generations.findUnique({ where: { id: record.id }, select: { parameters: true } });
    const freshParameters = asRecord(fresh?.parameters);
    const freshSong = asRecord(freshParameters.song);
    delete freshSong.stemsStartedAt;
    await params.prisma.ai_generations.update({
      where: { id: record.id },
      data: { parameters: { ...freshParameters, song: { ...freshSong, stems } } as object }
    });
    return { ok: true, stems, newBalance: spend.newBalance };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error ?? "unknown");
    console.error("[ai-song] stems_failed", { generationId: record.id, reason });
    await refundAiTokensForGeneration({
      prisma: params.prisma,
      userId: params.userId,
      amount: costTokens,
      generationId: chargeId,
      modelCode: SONG_STEMS_MODEL_ID,
      reason: `stems: ${reason}`
    }).catch(() => null);
    await clearStemsStart(params.prisma, record.id);
    return { ok: false, error: "Не удалось разделить песню. Токены вернулись на баланс.", status: 502 };
  }
}

async function clearStemsStart(prisma: PrismaClient, generationId: string) {
  const fresh = await prisma.ai_generations.findUnique({ where: { id: generationId }, select: { parameters: true } }).catch(() => null);
  if (!fresh) return;
  const parameters = asRecord(fresh.parameters);
  const song = asRecord(parameters.song);
  delete song.stemsStartedAt;
  await prisma.ai_generations
    .update({ where: { id: generationId }, data: { parameters: { ...parameters, song } as object } })
    .catch(() => null);
}

/** «Переименовать»: the artist's own title for a song. */
export async function renameSong(params: {
  prisma: PrismaClient;
  userId: string;
  generationId: string;
  title: string;
}): Promise<boolean> {
  const record = await params.prisma.ai_generations.findFirst({
    where: { id: params.generationId, user_id: params.userId, section: "audio" },
    select: { parameters: true }
  });
  if (!record) return false;
  const parameters = asRecord(record.parameters);
  await params.prisma.ai_generations.update({
    where: { id: params.generationId },
    data: { parameters: { ...parameters, song: { ...asRecord(parameters.song), title: params.title } } as object }
  });
  return true;
}
