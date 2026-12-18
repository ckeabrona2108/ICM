import { z } from "zod";

import { issueProjectInvite } from "@/lib/connect/links";
import { requirePartner } from "@/lib/partner-studio-auth";
import { enforceRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "private, no-store" };
const schema = z.object({
  channel: z.enum(["telegram", "vk"]),
  title: z.string().trim().min(1).max(120),
  description: z.string().trim().max(3500).default(""),
  deadline: z.string().date().nullable().default(null)
});

/** A one-time link to the partner's bot that opens a project for whoever follows it. */
export async function POST(request: Request) {
  if (process.env.PARTNERS_V2_ENABLED !== "true") return new Response(null, { status: 404 });
  const auth = await requirePartner("Партнёрский кабинет недоступен.");
  if ("error" in auth) return auth.error;
  const limited = enforceRateLimit({ key: "connect-invite:" + auth.partner.id, limit: 30, windowMs: 60000 });
  if (limited) return limited;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Проверьте название проекта." }, { status: 400, headers });
  const { channel, ...project } = parsed.data;
  const invite = await issueProjectInvite(auth.partner.id, channel, project);
  if (!invite) {
    return Response.json({ error: channel === "vk" ? "Сначала подключите сообщество VK в «Чатах с клиентами»." : "Сначала подключите Telegram-бота в «Чатах с клиентами»." }, { status: 409, headers });
  }
  return Response.json(invite, { headers });
}
