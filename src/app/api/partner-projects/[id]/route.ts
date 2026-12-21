import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { z } from "zod";

import { authOptions } from "@/lib/auth";
import { answerLabelRelease, createReleaseDraftFromProject, offerLabelRelease } from "@/lib/partner-project-release";
import { partnerWorkspaceEnabled, projectAction } from "@/lib/partner-project-schema";
import { PartnerProjectStorageError } from "@/lib/partner-project-storage";
import { changeProject, finishProjectFile, prepareProjectFile, readProject, renameProjectFile, resendProjectInvitation } from "@/lib/partner-projects";
import { ShowcaseError } from "@/lib/partner-showcase";
import { enforceRateLimit } from "@/lib/rate-limit";

const headers = { "Cache-Control": "private, no-store" };
const uuid = z.string().uuid();
type Route = { params: { id: string } };

function responseError(error: unknown) {
  if (error instanceof ShowcaseError || error instanceof PartnerProjectStorageError) {
    return NextResponse.json({ error: error.message }, { status: error.status, headers });
  }
  console.error("[partner-projects] detail failed", error instanceof Error ? error.name : "UnknownError");
  return NextResponse.json({ error: "Не удалось выполнить действие в проекте." }, { status: 500, headers });
}

export async function GET(request: Request, { params }: Route) {
  if (!partnerWorkspaceEnabled()) return new Response(null, { status: 404 });
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Войдите в аккаунт." }, { status: 401, headers });
  if (!uuid.safeParse(params.id).success) return new Response(null, { status: 404, headers });
  const before = new URL(request.url).searchParams.get("before") ?? undefined;
  if (!uuid.optional().safeParse(before).success) {
    return NextResponse.json({ error: "Страница переписки недоступна." }, { status: 400, headers });
  }
  try {
    return NextResponse.json(await readProject(params.id, session.user.id, before), { headers });
  } catch (error) {
    return responseError(error);
  }
}

export async function POST(request: Request, { params }: Route) {
  if (!partnerWorkspaceEnabled()) return new Response(null, { status: 404 });
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Войдите в аккаунт." }, { status: 401, headers });
  if (!uuid.safeParse(params.id).success) return new Response(null, { status: 404, headers });
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return NextResponse.json({ error: "Ожидается JSON." }, { status: 415, headers });
  }
  const userId = session.user.id;
  const limited = enforceRateLimit({ key: `partner-project:${userId}`, limit: 90, windowMs: 60_000 });
  if (limited) return limited;
  const parsed = projectAction.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Проверьте параметры действия." }, { status: 400, headers });
  const data = parsed.data;
  const id = params.id;
  try {
    switch (data.action) {
      case "release": {
        const releaseId = await createReleaseDraftFromProject(id, userId);
        return NextResponse.json({ ok: true, releaseId }, { headers });
      }
      case "label_offer":
        return NextResponse.json(await offerLabelRelease(id, userId), { headers });
      case "label_answer":
        return NextResponse.json(await answerLabelRelease(id, userId, data.accept), { headers });
      case "review": {
        const outcome = await changeProject(id, userId, data);
        if (data.decision !== "approve") return NextResponse.json(outcome, { headers });
        // The approved master goes into the client's drafts at once, ready for «Быстрый выпуск».
        const releaseId = await createReleaseDraftFromProject(id, userId).catch((error: unknown) => {
          console.warn("[partner-projects] draft after approval not created", error instanceof Error ? error.message : "unknown");
          return null;
        });
        return NextResponse.json({ ...outcome, releaseId }, { headers });
      }
      case "invite_again":
        return NextResponse.json(await resendProjectInvitation(id, userId), { headers });
      case "upload":
        return NextResponse.json(await prepareProjectFile(id, userId, data), { headers });
      case "finish_upload":
        return NextResponse.json(await finishProjectFile(id, userId, data.fileId), { headers });
      case "rename_file":
        return NextResponse.json(await renameProjectFile(id, userId, data.fileId, data.label), { headers });
      default:
        return NextResponse.json(await changeProject(id, userId, data), { headers });
    }
  } catch (error) {
    return responseError(error);
  }
}
