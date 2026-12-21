import { createHash } from "node:crypto";

import { Prisma, type PrismaClient } from "@prisma/client";

import { extractChatText } from "@/lib/ai-chat-llm";
import { CHAT_ROUTER_ENDPOINT } from "@/lib/ai-studio-fal-models";
import { ASSISTANT_LLM_MODEL } from "@/lib/artist-assistant";
import { callFalEndpoint, hasFalApiKey } from "@/lib/fal";
import { getActivePartnerAccount } from "@/lib/partner-account";
import {
  LYRICS_CHECK_SYSTEM_PROMPT,
  LYRICS_LAYOUT_SYSTEM_PROMPT,
  LYRICS_REWRITE_SYSTEM_PROMPT,
  acceptLyricsLayout,
  applyLyricsFormatFixes,
  applyTypoFixes,
  buildLyricsCheckPrompt,
  buildLyricsRewritePrompt,
  findLyricsFormatIssues,
  normalizeLyricsForHash,
  parseLyricsAiAnswer,
  parseLyricsRewriteAnswer,
  type LyricsCheckResult,
  type LyricsLineEdit
} from "@/lib/lyrics-check";

/** AI uses a month without a subscription (partners have no limit). The artist never sees the counter, only the date to come back. */
export const LYRICS_FREE_MONTHLY_LIMIT = 5;

const MOSCOW_OFFSET_MS = 3 * 60 * 60 * 1000;
const RU_MONTHS_GENITIVE = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];

export type LyricsAction = "check" | "layout";
type StoredAction = LyricsAction | "edit";
export type LyricsCheckSource = "artist" | "admin";

export function lyricsHash(lyrics: string): string {
  return createHash("sha256").update(normalizeLyricsForHash(lyrics)).digest("hex");
}

/** Start of the current month and of the next one, by Moscow time, as UTC instants. */
export function moscowMonthBounds(now: Date = new Date()): { start: Date; next: Date } {
  const msk = new Date(now.getTime() + MOSCOW_OFFSET_MS);
  const start = Date.UTC(msk.getUTCFullYear(), msk.getUTCMonth(), 1) - MOSCOW_OFFSET_MS;
  const next = Date.UTC(msk.getUTCFullYear(), msk.getUTCMonth() + 1, 1) - MOSCOW_OFFSET_MS;
  return { start: new Date(start), next: new Date(next) };
}

export function formatRetryDate(next: Date): string {
  const msk = new Date(next.getTime() + MOSCOW_OFFSET_MS);
  return `${msk.getUTCDate()} ${RU_MONTHS_GENITIVE[msk.getUTCMonth()]}`;
}

let storageReady: Promise<void> | null = null;

/** Own small table, made on first use like the AI chat tables: no migration needed. */
export function ensureLyricsCheckStorage(prisma: PrismaClient): Promise<void> {
  storageReady ??= (async () => {
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "icecream"."lyrics_checks" (
        "id" UUID NOT NULL DEFAULT gen_random_uuid(),
        "user_id" UUID NOT NULL,
        "source" TEXT NOT NULL DEFAULT 'artist',
        "action" TEXT NOT NULL,
        "lyrics_hash" TEXT NOT NULL,
        "lyrics" TEXT NOT NULL,
        "result" JSONB NOT NULL,
        "explicit" BOOLEAN NOT NULL DEFAULT false,
        "drugs" BOOLEAN NOT NULL DEFAULT false,
        "counted" BOOLEAN NOT NULL DEFAULT true,
        "created_at" TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "lyrics_checks_pkey" PRIMARY KEY ("id"),
        CONSTRAINT "lyrics_checks_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "icecream"."user"("id") ON DELETE CASCADE ON UPDATE CASCADE
      )
    `);
    await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "lyrics_checks_hash_idx" ON "icecream"."lyrics_checks" ("lyrics_hash", "action", "created_at")`);
    await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "lyrics_checks_user_idx" ON "icecream"."lyrics_checks" ("user_id", "created_at")`);
  })().catch((error) => {
    storageReady = null;
    throw error;
  });
  return storageReady;
}

async function hasActiveSubscription(prisma: PrismaClient, userId: string): Promise<boolean> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { isSubscribed: true, expiresAt: true } });
  if (!user?.isSubscribed) return false;
  return !user.expiresAt || user.expiresAt.getTime() > Date.now();
}

/**
 * null when the artist may use AI now; otherwise the date (e.g. «1 января») to come back.
 * A subscription or an active partner account means no limit: partners check their clients' texts.
 */
export async function lyricsLimitRetryDate(prisma: PrismaClient, userId: string, now: Date = new Date()): Promise<string | null> {
  if (await hasActiveSubscription(prisma, userId)) return null;
  if (await getActivePartnerAccount(prisma, userId)) return null;
  const { start, next } = moscowMonthBounds(now);
  const rows = await prisma.$queryRaw<Array<{ used: number }>>(Prisma.sql`
    SELECT COUNT(*)::int AS used FROM "icecream"."lyrics_checks"
    WHERE "user_id" = CAST(${userId} AS uuid) AND "source" = 'artist' AND "counted" = true AND "created_at" >= ${start}
  `);
  return (rows[0]?.used ?? 0) >= LYRICS_FREE_MONTHLY_LIMIT ? formatRetryDate(next) : null;
}

/** The same text already checked: by this artist (their own result) or, for the admin, by anyone. */
export async function findSavedLyricsResult<T>(
  prisma: PrismaClient,
  params: { hash: string; action: StoredAction; userId?: string }
): Promise<{ result: T; createdAt: Date; source: LyricsCheckSource } | null> {
  const rows = await prisma.$queryRaw<Array<{ result: T; created_at: Date; source: LyricsCheckSource }>>(Prisma.sql`
    SELECT "result", "created_at", "source" FROM "icecream"."lyrics_checks"
    WHERE "lyrics_hash" = ${params.hash} AND "action" = ${params.action}
      ${params.userId ? Prisma.sql`AND "user_id" = CAST(${params.userId} AS uuid)` : Prisma.empty}
    ORDER BY "created_at" DESC LIMIT 1
  `);
  return rows[0] ? { result: rows[0].result, createdAt: rows[0].created_at, source: rows[0].source } : null;
}

async function saveLyricsResult(
  prisma: PrismaClient,
  row: { userId: string; source: LyricsCheckSource; action: StoredAction; lyrics: string; result: unknown; explicit?: boolean; drugs?: boolean; counted: boolean }
): Promise<void> {
  await prisma.$executeRaw(Prisma.sql`
    INSERT INTO "icecream"."lyrics_checks" ("user_id", "source", "action", "lyrics_hash", "lyrics", "result", "explicit", "drugs", "counted")
    VALUES (CAST(${row.userId} AS uuid), ${row.source}, ${row.action}, ${lyricsHash(row.lyrics)}, ${row.lyrics},
      CAST(${JSON.stringify(row.result)} AS jsonb), ${row.explicit ?? false}, ${row.drugs ?? false}, ${row.counted})
  `);
}

/** Format rules plus one AI pass. Never throws: without AI it returns the format part only. */
export async function computeLyricsCheck(lyrics: string, language: string | null): Promise<LyricsCheckResult> {
  const formatIssues = findLyricsFormatIssues(lyrics);
  let ai: ReturnType<typeof parseLyricsAiAnswer> = null;
  if (hasFalApiKey()) {
    try {
      const { output } = await callFalEndpoint({
        modelId: CHAT_ROUTER_ENDPOINT,
        input: {
          model: ASSISTANT_LLM_MODEL,
          system_prompt: LYRICS_CHECK_SYSTEM_PROMPT,
          prompt: buildLyricsCheckPrompt(lyrics, language),
          max_tokens: 1500,
          temperature: 0
        },
        timeoutMs: 45_000
      });
      const raw = extractChatText(output);
      ai = raw ? parseLyricsAiAnswer(raw, lyrics) : null;
    } catch (error) {
      console.error("[lyrics-check] model_error", { error: error instanceof Error ? error.message : String(error ?? "unknown") });
    }
  }
  // Typos are fixed on the artist's own lines first, then the format rules tidy the whole text.
  // Drug lines are not changed here: the artist picks those one by one, since the audio changes too.
  const typoFixed = ai ? applyTypoFixes(lyrics, ai.issues.filter((issue) => issue.kind === "typo")) : lyrics;
  const corrected = applyLyricsFormatFixes(typoFixed);
  return {
    issues: [...formatIssues, ...(ai?.issues ?? [])].sort((a, b) => (a.line ?? 0) - (b.line ?? 0)),
    explicit: ai?.explicit ?? false,
    drugs: ai?.drugs ?? false,
    corrected: corrected !== lyrics.replace(/\s+$/u, "") ? corrected : null,
    aiChecked: Boolean(ai)
  };
}

export async function computeLyricsLayout(lyrics: string): Promise<string | null> {
  if (!hasFalApiKey()) return null;
  const { output } = await callFalEndpoint({
    modelId: CHAT_ROUTER_ENDPOINT,
    input: {
      model: ASSISTANT_LLM_MODEL,
      system_prompt: LYRICS_LAYOUT_SYSTEM_PROMPT,
      prompt: lyrics,
      max_tokens: Math.min(4000, Math.ceil(lyrics.length / 2) + 400),
      temperature: 0
    },
    timeoutMs: 60_000
  });
  const raw = extractChatText(output);
  return raw ? acceptLyricsLayout(lyrics, raw) : null;
}

export type LyricsRunOutcome<T> =
  | { ok: true; data: T; reused: boolean }
  | { ok: false; status: number; error: string };

/**
 * The artist's check or layout: a text checked before comes back from storage for free;
 * a new one counts toward the month (unless subscribed) and is saved for the admin.
 */
export async function runArtistLyricsAction(
  prisma: PrismaClient,
  params: { userId: string; action: LyricsAction; lyrics: string; language: string | null }
): Promise<LyricsRunOutcome<LyricsCheckResult | { lyrics: string }>> {
  await ensureLyricsCheckStorage(prisma);
  const hash = lyricsHash(params.lyrics);
  const saved = await findSavedLyricsResult<LyricsCheckResult | { lyrics: string }>(prisma, { hash, action: params.action, userId: params.userId });
  if (saved && (params.action === "layout" || (saved.result as LyricsCheckResult).aiChecked)) {
    return { ok: true, data: saved.result, reused: true };
  }

  const retry = await lyricsLimitRetryDate(prisma, params.userId);
  if (retry) {
    return {
      ok: false,
      status: 429,
      error: `Извините, в этом месяце AI-проверки текста закончились. Повторить можно с ${retry} — или сразу с подпиской.`
    };
  }

  if (params.action === "layout") {
    let laidOut: string | null = null;
    try {
      laidOut = await computeLyricsLayout(params.lyrics);
    } catch (error) {
      console.error("[lyrics-check] layout_error", { error: error instanceof Error ? error.message : String(error ?? "unknown") });
      return { ok: false, status: 502, error: "Разбивка сейчас не ответила. Попробуйте ещё раз чуть позже." };
    }
    if (!laidOut) {
      return { ok: false, status: 422, error: "Не получилось аккуратно разбить текст. Попробуйте ещё раз или расставьте строки вручную." };
    }
    await saveLyricsResult(prisma, { userId: params.userId, source: "artist", action: "layout", lyrics: params.lyrics, result: { lyrics: laidOut }, counted: true });
    return { ok: true, data: { lyrics: laidOut }, reused: false };
  }

  const result = await computeLyricsCheck(params.lyrics, params.language);
  // Only a real AI answer uses up a check; the free format rules never count.
  await saveLyricsResult(prisma, {
    userId: params.userId,
    source: "artist",
    action: "check",
    lyrics: params.lyrics,
    result,
    explicit: result.explicit,
    drugs: result.drugs,
    counted: result.aiChecked
  });
  return { ok: true, data: result, reused: false };
}

/** «Другие варианты» for one drug line. Free: it is part of a check already made. */
export async function computeLyricsRewrite(params: { lineText: string; mention: string; before?: string; after?: string }): Promise<string[]> {
  if (!hasFalApiKey()) return [];
  const { output } = await callFalEndpoint({
    modelId: CHAT_ROUTER_ENDPOINT,
    input: {
      model: ASSISTANT_LLM_MODEL,
      system_prompt: LYRICS_REWRITE_SYSTEM_PROMPT,
      prompt: buildLyricsRewritePrompt(params),
      max_tokens: 400,
      temperature: 0.8
    },
    timeoutMs: 30_000
  });
  const raw = extractChatText(output);
  return raw ? parseLyricsRewriteAnswer(raw, params.lineText, params.mention) : [];
}

/** What the moderator sees for a text the artist changed after a drug finding. */
export interface LyricsEditTrail {
  /** The text as it was before the first change. */
  original: string;
  edits: LyricsLineEdit[];
  /** The audio file in the release when the last line was changed. */
  audioKey: string | null;
}

function splitLines(value: string): string[] {
  return value.replace(/\r\n?/gu, "\n").split("\n");
}

/**
 * Keeps the trail of drug lines the artist replaced. `after` must be `before` with only that line
 * changed; earlier changes of the same text carry over, so the first original is never lost.
 */
export async function recordLyricsLineEdit(
  prisma: PrismaClient,
  params: { userId: string; before: string; after: string; line: number; from: string; to: string; mention: string; audioKey: string | null }
): Promise<boolean> {
  const before = splitLines(params.before);
  const after = splitLines(params.after);
  const index = params.line - 1;
  if (index < 0 || before.length !== after.length || before[index]?.trim() !== params.from.trim() || after[index]?.trim() !== params.to.trim()) return false;
  if (before.some((value, i) => i !== index && value !== after[i])) return false;
  await ensureLyricsCheckStorage(prisma);
  const previous = await findSavedLyricsResult<LyricsEditTrail>(prisma, { hash: lyricsHash(params.before), action: "edit", userId: params.userId });
  const trail: LyricsEditTrail = {
    original: previous?.result.original ?? params.before,
    edits: [
      ...(previous?.result.edits ?? []),
      { line: params.line, from: params.from.trim(), to: params.to.trim(), mention: params.mention.trim().slice(0, 60), at: new Date().toISOString() }
    ].slice(-30),
    audioKey: params.audioKey
  };
  await saveLyricsResult(prisma, { userId: params.userId, source: "artist", action: "edit", lyrics: params.after, result: trail, drugs: false, counted: false });
  return true;
}

/** The same file or not: keys may come with or without a bucket or URL prefix. */
function sameAudio(a: string | null, b: string | null): boolean {
  if (!a || !b) return false;
  const tail = (value: string) => value.split("?")[0].replace(/^https?:\/\/[^/]+\//u, "").replace(/^\/+/u, "");
  const x = tail(a);
  const y = tail(b);
  return x === y || x.endsWith(`/${y}`) || y.endsWith(`/${x}`);
}

export interface AdminTrackLyricsReport {
  trackId: string;
  title: string;
  hasLyrics: boolean;
  report: LyricsCheckResult | null;
  checkedAt: string | null;
  checkedBy: LyricsCheckSource | null;
  explicitMarked: boolean;
  /** Drug lines the artist replaced, with the original text; null when nothing was changed. */
  edits: (LyricsEditTrail & { audioReplaced: boolean | null }) | null;
}

function asObject(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

/** The wizard's tracks as sent: the audio file key lives there, not in the track table. */
function readSubmissionTracks(roles: unknown): unknown[] {
  const tracks = asObject(asObject(roles)?.submissionData)?.tracks;
  return Array.isArray(tracks) ? tracks : [];
}

function submissionAudioKey(track: unknown): string | null {
  const data = asObject(track);
  for (const candidate of [data?.audioUpload, data?.audioFile]) {
    const ref = asObject(candidate);
    const key = typeof ref?.storageKey === "string" ? ref.storageKey : typeof ref?.url === "string" ? ref.url : null;
    if (key?.trim()) return key.trim();
  }
  return null;
}

/** For the moderator: the latest AI report for each track's current text, whoever ran it. */
export async function getReleaseLyricsReports(prisma: PrismaClient, releaseId: string): Promise<AdminTrackLyricsReport[]> {
  await ensureLyricsCheckStorage(prisma);
  const [tracks, release] = await Promise.all([
    prisma.track.findMany({
      where: { releaseId },
      orderBy: { index: "asc" },
      select: { id: true, title: true, text: true, explicit: true, index: true }
    }),
    prisma.release.findUnique({ where: { id: releaseId }, select: { roles: true } })
  ]);
  const submissionTracks = readSubmissionTracks(release?.roles);
  return Promise.all(
    tracks.map(async (track) => {
      const lyrics = track.text?.trim() ?? "";
      const saved = lyrics ? await findSavedLyricsResult<LyricsCheckResult>(prisma, { hash: lyricsHash(lyrics), action: "check" }) : null;
      const trail = lyrics ? await findSavedLyricsResult<LyricsEditTrail>(prisma, { hash: lyricsHash(lyrics), action: "edit" }) : null;
      const audioKey = submissionAudioKey(submissionTracks[track.index - 1]);
      return {
        trackId: track.id,
        title: track.title,
        hasLyrics: Boolean(lyrics),
        report: saved?.result ?? null,
        checkedAt: saved?.createdAt.toISOString() ?? null,
        checkedBy: saved?.source ?? null,
        explicitMarked: track.explicit,
        edits: trail
          ? { ...trail.result, audioReplaced: trail.result.audioKey && audioKey ? !sameAudio(trail.result.audioKey, audioKey) : null }
          : null
      };
    })
  );
}

/** The moderator checks a track's text: no monthly limit, saved like any other check. */
export async function runAdminTrackLyricsCheck(
  prisma: PrismaClient,
  params: { adminId: string; releaseId: string; trackId: string }
): Promise<LyricsCheckResult | null> {
  await ensureLyricsCheckStorage(prisma);
  const track = await prisma.track.findFirst({
    where: { id: params.trackId, releaseId: params.releaseId },
    select: { text: true, language: true }
  });
  const lyrics = track?.text?.trim() ?? "";
  if (!lyrics) return null;
  const result = await computeLyricsCheck(lyrics, track?.language ?? null);
  await saveLyricsResult(prisma, {
    userId: params.adminId,
    source: "admin",
    action: "check",
    lyrics,
    result,
    explicit: result.explicit,
    drugs: result.drugs,
    counted: false
  });
  return result;
}
