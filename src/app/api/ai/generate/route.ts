import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import {
  aiStudioGenerateRequestSchema,
  createAiStudioGeneration
} from "@/lib/ai-generation-service";
import { getAiStudioSystemStatus } from "@/lib/ai-studio-activation";
import { AI_GENERATION_FALLBACK_ERROR, toPublicAiError } from "@/lib/ai-public-error";
import { prisma } from "@/lib/prisma";
import { enforceRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const limited = enforceRateLimit({
    key: `ai:generate:${session.user.id}`,
    limit: 20,
    windowMs: 60_000
  });
  if (limited) return limited;

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = aiStudioGenerateRequestSchema.safeParse(payload);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid request payload" },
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
    const result = await createAiStudioGeneration({
      prisma,
      userId: session.user.id,
      request: parsed.data
    });

    if (!result.ok) {
      return NextResponse.json({ error: toPublicAiError(result.error, AI_GENERATION_FALLBACK_ERROR) }, { status: 400 });
    }

    return NextResponse.json(
      {
        success: true,
        newBalance: result.newBalance,
        transactionId: result.transactionId,
        assistantText: result.assistantText ?? null,
        previewUrl: result.previewUrl ?? null,
        generation: result.generation
      },
      {
        status: 200,
        headers: {
          "Cache-Control": "no-store"
        }
      }
    );
  } catch (error) {
    console.error("[ai-generate] failed", { error: error instanceof Error ? error.message : String(error ?? "unknown") });
    return NextResponse.json({ error: toPublicAiError(error, AI_GENERATION_FALLBACK_ERROR) }, { status: 500 });
  }
}
