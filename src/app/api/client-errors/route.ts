import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

function clip(value: unknown, max: number): string | null {
  return typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null;
}

/**
 * The error screens send what broke here, so it shows up in the server log
 * (`docker logs icecream_frontend_new | grep client-error`) instead of staying in the visitor's browser.
 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return new NextResponse(null, { status: 204 });

  console.error("[client-error]", JSON.stringify({
    boundary: clip(body.boundary, 20),
    message: clip(body.message, 500),
    digest: clip(body.digest, 40),
    url: clip(body.url, 300),
    stack: clip(body.stack, 1500),
    userAgent: clip(request.headers.get("user-agent"), 200)
  }));
  return new NextResponse(null, { status: 204 });
}
