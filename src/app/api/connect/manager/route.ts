import { enforceRateLimit, getRequestIp } from "@/lib/rate-limit";
import { managerUpdate, managerSecret } from "@/lib/connect/managed";
import { boundedJson, matchesSecret } from "@/lib/connect/provider-events";

export const dynamic = "force-dynamic";

/** Webhook of the platform's manager bot (Telegram Managed Bots): pairing messages and `managed_bot` updates. */
export async function POST(request: Request) {
  const secret = managerSecret();
  if (!secret || !matchesSecret(request.headers.get("x-telegram-bot-api-secret-token"), secret)) {
    return new Response(null, { status: 403 });
  }
  const limited = enforceRateLimit({ key: "connect-manager:" + getRequestIp(request), limit: 600, windowMs: 60000 });
  if (limited) return limited;
  const data = await boundedJson(request, 64 * 1024);
  if (!data) return new Response(null, { status: 400 });
  try {
    await managerUpdate(data);
  } catch {
    // Telegram retries a failed delivery; a broken update must not block the queue.
  }
  return new Response("ok");
}
