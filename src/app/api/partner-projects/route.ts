import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import { partnerWorkspaceEnabled, projectsAction } from "@/lib/partner-project-schema";
import { createProject, joinProject, listProjects } from "@/lib/partner-projects";
import { ShowcaseError } from "@/lib/partner-showcase";
import { enforceRateLimit } from "@/lib/rate-limit";

const headers = { "Cache-Control": "private, no-store" };

export async function GET() {
  if (!partnerWorkspaceEnabled()) return new Response(null, { status: 404 });
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Войдите в аккаунт." }, { status: 401, headers });
  try {
    return NextResponse.json(await listProjects(session.user.id), { headers });
  } catch (error) {
    return responseError(error);
  }
}

function responseError(error: unknown) {
  if (error instanceof ShowcaseError) {
    return NextResponse.json({ error: error.message }, { status: error.status, headers });
  }
  console.error("[partner-projects] collection failed", error instanceof Error ? error.name : "UnknownError");
  return NextResponse.json({ error: "Не удалось открыть рабочие проекты." }, { status: 500, headers });
}

export async function POST(request: Request) {
  if (!partnerWorkspaceEnabled()) return new Response(null, { status: 404 });
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Войдите в аккаунт." }, { status: 401, headers });
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return NextResponse.json({ error: "Ожидается JSON." }, { status: 415, headers });
  }
  const limited = enforceRateLimit({ key: `partner-projects:${session.user.id}`, limit: 30, windowMs: 60_000 });
  if (limited) return limited;
  const parsed = projectsAction.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Проверьте поля проекта." }, { status: 400, headers });
  try {
    const data = parsed.data;
    const result = data.action === "create"
      ? await createProject(session.user.id, data)
      : await joinProject(session.user.id, data.token);
    return NextResponse.json(result, { headers });
  } catch (error) {
    return responseError(error);
  }
}
