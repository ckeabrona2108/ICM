import { CHAT_MAX_PROMPT_CHARS } from "@/lib/ai-studio-fal-models";
import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { getAiStudioSystemStatus } from "@/lib/ai-studio-activation";
import { authOptions } from "@/lib/auth";
import { getAiChatThread, sendAiChatMessage } from "@/lib/ai-chat-service";
import { AI_CHAT_FALLBACK_ERROR, toPublicAiError } from "@/lib/ai-public-error";
import { prisma } from "@/lib/prisma";
import { enforceRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/** Loads one chat thread so the studio can open it without a full page navigation. */
export async function GET(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const threadId = new URL(request.url).searchParams.get("threadId")?.trim();
  if (!threadId) {
    return NextResponse.json({ error: "threadId is required" }, { status: 400 });
  }
  const thread = await getAiChatThread(prisma, session.user.id, threadId);
  if (!thread) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  return NextResponse.json({ thread });
}

export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const limited = enforceRateLimit({
    key: `ai:chat:${session.user.id}`,
    limit: 30,
    windowMs: 60_000
  });
  if (limited) return limited;

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const body = payload as { threadId?: string | null; modelId?: string; prompt?: string };
  if (!body.prompt || !body.modelId) {
    return NextResponse.json({ error: "Invalid request payload" }, { status: 400 });
  }
  if (body.prompt.length > CHAT_MAX_PROMPT_CHARS) {
    return NextResponse.json(
      { error: `Сообщение слишком длинное: до ${CHAT_MAX_PROMPT_CHARS.toLocaleString("ru-RU")} символов. Разбейте его на части.` },
      { status: 400 }
    );
  }

  const aiStudioStatus = await getAiStudioSystemStatus(prisma);
  if (aiStudioStatus !== "active") {
    return NextResponse.json(
      {
        error: "AI Studio preparing",
        code: "AI_STUDIO_PREPARING",
        aiStudioStatus
      },
      { status: 423 }
    );
  }

  try {
    const result = await sendAiChatMessage({
      prisma,
      userId: session.user.id,
      threadId: body.threadId ?? null,
      modelCode: body.modelId,
      prompt: body.prompt
    });

    if (!result.ok) {
      return NextResponse.json({ error: toPublicAiError(result.error, AI_CHAT_FALLBACK_ERROR) }, { status: 400 });
    }

    return NextResponse.json(
      {
        success: true,
        newBalance: result.newBalance,
        transactionId: result.transactionId,
        thread: result.thread,
        userMessage: result.userMessage,
        assistantMessage: result.assistantMessage
      },
      {
        status: 200,
        headers: {
          "Cache-Control": "no-store"
        }
      }
    );
  } catch (error) {
    console.error("[ai-chat] failed", { error: error instanceof Error ? error.message : String(error ?? "unknown") });
    return NextResponse.json({ error: toPublicAiError(error, AI_CHAT_FALLBACK_ERROR) }, { status: 500 });
  }
}
