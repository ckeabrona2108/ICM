import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { advanceQueuedAiGeneration } from "@/lib/ai-generation-queue";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { enforceRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

/** Where a queued generation (video) stands; finishes it when fal.ai is done. Owner only. */
export async function GET(_request: Request, context: { params: { generationId: string } }) {
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const generationId = context.params.generationId;
  if (!UUID_PATTERN.test(generationId)) {
    return NextResponse.json({ status: "missing" }, { status: 404 });
  }
  const limited = enforceRateLimit({ key: `ai-generation-status:${session.user.id}`, limit: 60, windowMs: 60_000 });
  if (limited) return limited;

  try {
    const state = await advanceQueuedAiGeneration({ prisma, generationId, userId: session.user.id });
    return NextResponse.json(state, {
      status: state.status === "missing" ? 404 : 200,
      headers: { "Cache-Control": "no-store" }
    });
  } catch (error) {
    console.error("[ai-generation-status] error", {
      generationId,
      error: error instanceof Error ? error.message : String(error ?? "unknown")
    });
    // The page keeps asking; a temporary error is not a failed generation.
    return NextResponse.json({ status: "processing" }, { headers: { "Cache-Control": "no-store" } });
  }
}
