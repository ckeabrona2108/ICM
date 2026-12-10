import { timingSafeEqual } from "node:crypto";

import { NextResponse } from "next/server";

import { handleAppBotUpdate, type TelegramUpdate } from "@/lib/telegram-app-bot";
import { answerAppBotCallback, appBotDeps } from "@/lib/telegram-app-bot-server";
import { getTelegramAppBotConfig } from "@/lib/telegram-mini-app";

export const dynamic = "force-dynamic";

function sameSecret(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

// Webhook of the cabinet bot (TELEGRAM_APP_BOT_TOKEN). Telegram sends the secret set with
// setWebhook in X-Telegram-Bot-Api-Secret-Token. The reply is the response body, so nothing here
// calls api.telegram.org. Errors still answer 200: Telegram would otherwise resend the update.
export async function POST(request: Request) {
  const config = getTelegramAppBotConfig();
  if (!config?.webhookSecret) return new NextResponse("not configured", { status: 503 });
  if (!sameSecret(request.headers.get("x-telegram-bot-api-secret-token") ?? "", config.webhookSecret)) {
    return new NextResponse("forbidden", { status: 403 });
  }

  const update = (await request.json().catch(() => null)) as TelegramUpdate | null;
  if (!update || typeof update !== "object") return NextResponse.json({});

  const callbackId = update.callback_query?.id;
  if (callbackId) void answerAppBotCallback(config.botToken, callbackId);

  try {
    const reply = await handleAppBotUpdate(update, appBotDeps);
    return NextResponse.json(reply ?? {});
  } catch (error) {
    console.error("[telegram-app-bot] update failed", { updateId: update.update_id, error });
    return NextResponse.json({});
  }
}
