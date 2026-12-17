import { requirePartner } from "@/lib/partner-studio-auth";
import { prisma } from "@/lib/prisma";
import { enforceRateLimit } from "@/lib/rate-limit";
import { brandBot, maxAvatarBytes } from "@/lib/connect/bot-profile";
import { activeConnection, ProviderError } from "@/lib/connect/providers";

const fail = (error: string, status = 400) => Response.json({ error }, { status });

/** The studio's Telegram bot gets the studio logo as its avatar, plus a description. Body: the JPEG itself. */
export async function POST(request: Request) {
  const auth = await requirePartner();
  if ("error" in auth) return auth.error;
  const partner = auth.partner;
  const limited = enforceRateLimit({ key: "connect-bot-profile:" + partner.id, limit: 5, windowMs: 10 * 60_000 });
  if (limited) return limited;
  if (request.headers.get("content-type")?.split(";")[0] !== "image/jpeg") return fail("Нужна картинка JPG.", 415);
  const declared = Number(request.headers.get("content-length"));
  if (declared > maxAvatarBytes) return fail("Картинка больше 2 МБ.", 413);

  const [channel] = await prisma.$queryRaw<{ id: string }[]>`
    SELECT id FROM icecream.connect_channels
    WHERE partner_id=${partner.id}::uuid AND channel='telegram' AND status IN ('connected','verifying')
    ORDER BY updated_at DESC LIMIT 1`;
  const row = channel ? await activeConnection(channel.id) : null;
  if (!row) return fail("Сначала подключите Telegram-бота.", 404);

  const chunks: Buffer[] = [];
  let size = 0;
  const reader = request.body?.getReader();
  if (!reader) return fail("Пустая картинка.");
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxAvatarBytes) {
      void reader.cancel().catch(() => null);
      return fail("Картинка больше 2 МБ.", 413);
    }
    chunks.push(Buffer.from(value));
  }
  try {
    await brandBot(row, partner.brandName, Buffer.concat(chunks), auth.userId);
    await prisma.$executeRaw`INSERT INTO icecream.connect_channel_audit(channel_id,actor,action)
      VALUES(${row.id}::uuid,${auth.userId},'bot_profile')`;
    return Response.json({ ok: true }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return fail(error instanceof ProviderError ? error.message : "Не удалось обновить бота. Повторите попытку.", 502);
  }
}
