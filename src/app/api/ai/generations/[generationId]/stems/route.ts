import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { buildSongView } from "@/lib/ai-song-details";
import { splitSongIntoStems } from "@/lib/ai-song-extras";
import { stemsTokenCost } from "@/lib/ai-studio-fal-models";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { enforceRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

/** «Разделить на дорожки»: the owner pays and gets vocals, drums, bass and the rest. */
export async function POST(_request: Request, context: { params: { generationId: string } }) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const generationId = context.params.generationId;
  if (!UUID_PATTERN.test(generationId)) return NextResponse.json({ error: "Песня не найдена." }, { status: 404 });
  const limited = enforceRateLimit({ key: `ai-song-stems:${session.user.id}`, limit: 5, windowMs: 60_000 });
  if (limited) return limited;

  const result = await splitSongIntoStems({ prisma, userId: session.user.id, generationId });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });

  const record = await prisma.ai_generations.findFirst({
    where: { id: generationId, user_id: session.user.id },
    select: { id: true, prompt: true, parameters: true }
  });
  const song = record ? buildSongView({ id: record.id, prompt: record.prompt, parameters: record.parameters, stemsTokenCost }) : null;
  return NextResponse.json({ ok: true, song, newBalance: result.newBalance });
}
