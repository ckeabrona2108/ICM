import { NextResponse } from "next/server";
import { z } from "zod";

import {
  BEAT_FILE_KINDS,
  checkLocalUploadToken,
  finishBeatUpload,
  listBeatFilesForPartner,
  removeBeatUpload,
  saveLocalBeatUpload,
  startBeatUpload
} from "@/lib/beat-store";
import { PartnerProjectStorageError } from "@/lib/partner-project-storage";
import { ShowcaseError } from "@/lib/partner-showcase";
import { requirePartner } from "@/lib/partner-studio-auth";

export const dynamic = "force-dynamic";
const NO_STORE = { "Cache-Control": "no-store" };

const kind = z.enum(BEAT_FILE_KINDS);
const beatId = z.string().uuid();
const mutationSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start"), beatId, kind, fileName: z.string().min(1).max(180), sizeBytes: z.number().int().positive() }),
  z.object({ action: z.literal("finish"), beatId, kind, fileId: z.string().uuid(), fileName: z.string().min(1).max(180), sizeBytes: z.number().int().positive() }),
  z.object({ action: z.literal("remove"), beatId, kind })
]);

function failure(error: unknown) {
  if (error instanceof ShowcaseError || error instanceof PartnerProjectStorageError) {
    return NextResponse.json({ error: error.message }, { status: error.status, headers: NO_STORE });
  }
  console.error("[partner/beats] file action failed", error instanceof Error ? error.name : "UnknownError");
  return NextResponse.json({ error: "Не удалось сохранить файл. Попробуйте ещё раз." }, { status: 500, headers: NO_STORE });
}

/** File names and sizes of the partner's beats for the cabinet. */
export async function GET(request: Request) {
  if (process.env.PARTNERS_V2_ENABLED !== "true") return new Response(null, { status: 404 });
  const auth = await requirePartner("Партнёрский кабинет недоступен.");
  if ("error" in auth) return auth.error;
  const ids = (new URL(request.url).searchParams.get("ids") ?? "").split(",").filter((id) => beatId.safeParse(id).success).slice(0, 60);
  return NextResponse.json({ beats: await listBeatFilesForPartner(auth.partner.id, ids) }, { headers: NO_STORE });
}

export async function POST(request: Request) {
  if (process.env.PARTNERS_V2_ENABLED !== "true") return new Response(null, { status: 404 });
  const auth = await requirePartner("Партнёрский кабинет недоступен.");
  if ("error" in auth) return auth.error;
  const parsed = mutationSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Проверьте файл." }, { status: 400, headers: NO_STORE });
  try {
    const input = parsed.data;
    if (input.action === "start") return NextResponse.json(await startBeatUpload(auth.partner.id, input), { headers: NO_STORE });
    if (input.action === "finish") return NextResponse.json({ file: await finishBeatUpload(auth.partner.id, input) }, { headers: NO_STORE });
    await removeBeatUpload(auth.partner.id, input.beatId, input.kind);
    return NextResponse.json({ ok: true }, { headers: NO_STORE });
  } catch (error) {
    return failure(error);
  }
}

/** The disposable test environment only: the file comes here instead of the private bucket. */
export async function PUT(request: Request) {
  if (process.env.PARTNERS_V2_ENABLED !== "true" || process.env.E2E_DISPOSABLE_STORAGE !== "1") return new Response(null, { status: 404 });
  const auth = await requirePartner("Партнёрский кабинет недоступен.");
  if ("error" in auth) return auth.error;
  const query = new URL(request.url).searchParams;
  const key = query.get("key") ?? "";
  if (!checkLocalUploadToken(key, query.get("token") ?? "")) return new Response(null, { status: 403 });
  try {
    await saveLocalBeatUpload(key, new Uint8Array(await request.arrayBuffer()));
    return new Response(null, { status: 200 });
  } catch (error) {
    return failure(error);
  }
}
