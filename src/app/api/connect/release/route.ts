import { getServerSession } from "next-auth";
import { NextRequest, NextResponse } from "next/server";
import { authOptions } from "@/lib/auth";
import { boundedJson } from "@/lib/connect/provider-events";
import { claimRelease } from "@/lib/connect/release";
import { inviteDigest, releaseCookie } from "@/lib/connect/release-token";

export async function POST(request: NextRequest) {
  const fail = () => NextResponse.json({ error: "Приглашение недоступно. Запросите новую ссылку у партнёра." }, { status: 400 });
  if (request.headers.get("origin") !== process.env.PARTNER_CONNECT_ORIGIN?.replace(/\/$/u, "") ||
      (process.env.PARTNER_CONNECT_TELEGRAM_ENABLED !== "true" && process.env.PARTNER_CONNECT_VK_ENABLED !== "true")) return fail();
  const body = await boundedJson(request, 1024);
  if (!body || typeof body !== "object" || !("action" in body)) return fail();
  const { action } = body;
  const secret = "secret" in body && typeof body.secret === "string" ? body.secret : request.cookies.get(releaseCookie)?.value;
  if (!secret || !inviteDigest(secret) || (action !== "challenge" && action !== "draft" && action !== "status")) return fail();
  const session = await getServerSession(authOptions);
  const result = session ? await claimRelease(secret, session.user.id, action) : { login: true };
  if (!result) return fail();
  const response = NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  if ("secret" in body) response.cookies.set(releaseCookie, secret, {
    httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 72 * 3600
  });
  return response;
}
