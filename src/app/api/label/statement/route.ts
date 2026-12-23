import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import { getActivePartnerById } from "@/lib/partner-account";
import { getPartnerPlatformMember } from "@/lib/partner-platform";
import { statementFileName, statementPdfFor } from "@/lib/partner-platform-statement";
import { prisma } from "@/lib/prisma";
import { enforceRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/** ?reportId&role: the artist's own quarter statement as a PDF under his label's name. */
export async function GET(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const member = await getPartnerPlatformMember(prisma, session.user.id);
  if (!member) return NextResponse.json({ error: "Вы не артист лейбла." }, { status: 403 });
  const limited = enforceRateLimit({ key: `label-statement:${session.user.id}`, limit: 30, windowMs: 10 * 60 * 1000 });
  if (limited) return limited;
  const partner = await getActivePartnerById(prisma, member.partnerId);
  if (!partner) return NextResponse.json({ error: "Лейбл недоступен." }, { status: 404 });
  const url = new URL(request.url);
  const reportId = url.searchParams.get("reportId") ?? "";
  const role = url.searchParams.get("role") === "participant" ? "participant" : "owner";
  const result = reportId ? await statementPdfFor(prisma, { partner, reportId, partyKey: session.user.id, role }) : null;
  if (!result) return NextResponse.json({ error: "Отчёт не найден." }, { status: 404 });
  return new Response(new Uint8Array(result.pdf), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(statementFileName(result.line))}`, "Cache-Control": "no-store" }
  });
}
