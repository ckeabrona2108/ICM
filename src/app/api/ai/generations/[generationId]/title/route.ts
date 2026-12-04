import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { z } from "zod";

import { SONG_TITLE_MAX } from "@/lib/ai-song-details";
import { renameSong } from "@/lib/ai-song-extras";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;
const bodySchema = z.object({ title: z.string().trim().min(1, "Введите название.").max(SONG_TITLE_MAX) });

/** «Переименовать» a song: the owner's own title. */
export async function PATCH(request: Request, context: { params: { generationId: string } }) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const generationId = context.params.generationId;
  if (!UUID_PATTERN.test(generationId)) return NextResponse.json({ error: "Песня не найдена." }, { status: 404 });
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Неверное название." }, { status: 400 });
  }
  const ok = await renameSong({ prisma, userId: session.user.id, generationId, title: parsed.data.title });
  if (!ok) return NextResponse.json({ error: "Песня не найдена." }, { status: 404 });
  return NextResponse.json({ ok: true, title: parsed.data.title });
}
