import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import { LYRICS_CHECK_MAX_CHARS } from "@/lib/lyrics-check";
import { computeLyricsRewrite, recordLyricsLineEdit, runArtistLyricsAction } from "@/lib/lyrics-check-service";
import { prisma } from "@/lib/prisma";
import { enforceRateLimit } from "@/lib/rate-limit";

/**
 * «Проверить текст» and «Разбить на строки» in the release wizard. Without a subscription an artist
 * gets a few AI uses a month (the counter is never shown, only the date to come back); the same
 * text checked again is free. Every check is kept so the moderator sees the AI report.
 */
export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  // Burst guard only; the monthly allowance lives in the service.
  const limited = enforceRateLimit({ key: `lyrics-check:${session.user.id}`, limit: 30, windowMs: 10 * 60_000 });
  if (limited) return limited;

  const payload = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const text = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/\r\n?/gu, "\n").slice(0, max) : "");

  // «Другие варианты» for a drug line: free, it belongs to a check already made.
  if (payload?.action === "rewrite") {
    const lineText = text(payload.lineText, 200).trim();
    const mention = text(payload.mention, 60).trim();
    if (!lineText) return NextResponse.json({ error: "Нет строки для замены." }, { status: 400 });
    try {
      const variants = await computeLyricsRewrite({ lineText, mention, before: text(payload.before, 200).trim(), after: text(payload.after, 200).trim() });
      return NextResponse.json({ variants });
    } catch {
      return NextResponse.json({ error: "Варианты сейчас не подобрались. Попробуйте ещё раз или впишите свой." }, { status: 502 });
    }
  }

  // The artist replaced a drug line: kept so the moderator sees the original text.
  if (payload?.action === "edit") {
    const saved = await recordLyricsLineEdit(prisma, {
      userId: session.user.id,
      before: text(payload.before, LYRICS_CHECK_MAX_CHARS),
      after: text(payload.after, LYRICS_CHECK_MAX_CHARS),
      line: typeof payload.line === "number" ? payload.line : 0,
      from: text(payload.from, 300),
      to: text(payload.to, 300),
      mention: text(payload.mention, 60),
      audioKey: text(payload.audioKey, 500).trim() || null
    });
    return NextResponse.json({ saved });
  }

  const lyrics = typeof payload?.lyrics === "string" ? payload.lyrics.replace(/\r\n?/gu, "\n") : "";
  const language = typeof payload?.language === "string" && payload.language.trim() ? payload.language.trim().slice(0, 40) : null;
  if (!lyrics.trim()) return NextResponse.json({ error: "Вставьте текст трека, чтобы проверить его." }, { status: 400 });
  if (lyrics.length > LYRICS_CHECK_MAX_CHARS) {
    return NextResponse.json({ error: `Текст длиннее ${LYRICS_CHECK_MAX_CHARS} символов — проверьте его частями.` }, { status: 400 });
  }

  const outcome = await runArtistLyricsAction(prisma, {
    userId: session.user.id,
    action: payload?.action === "layout" ? "layout" : "check",
    lyrics,
    language
  });
  if (!outcome.ok) return NextResponse.json({ error: outcome.error }, { status: outcome.status });
  return NextResponse.json(outcome.data);
}
