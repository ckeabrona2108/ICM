import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import { beatSalesForRequests, createBeatSale, resolveBeatOffer } from "@/lib/beat-store";
import { issueLink } from "@/lib/connect/links";
import { partnerVisitorDigest } from "@/lib/partner-analytics";
import { sendPartnerNotification } from "@/lib/partner-notifications";
import { publicPartnerRequestSchema } from "@/lib/partner-request-schema";
import { confirmPartnerRequest, startPartnerRequest } from "@/lib/partner-requests";
import { ShowcaseError } from "@/lib/partner-showcase";
import { enforceRateLimit, getRequestIp } from "@/lib/rate-limit";

const MAX_BODY_BYTES = 16_384;
const NO_STORE = { "Cache-Control": "no-store" };

async function readBody(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) return null;
  let bytes = 0;
  let text = "";
  const decoder = new TextDecoder();
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > MAX_BODY_BYTES) {
      await reader.cancel().catch(() => undefined);
      throw new ShowcaseError(413, "Заявка слишком длинная.");
    }
    text += decoder.decode(value, { stream: true });
  }
  try {
    return JSON.parse(text + decoder.decode()) as unknown;
  } catch {
    return null;
  }
}

export async function POST(request: Request) {
  if (process.env.PARTNERS_V2_ENABLED !== "true" || process.env.PARTNER_REQUESTS_ENABLED !== "true") {
    return new Response(null, { status: 404 });
  }
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    return NextResponse.json({ error: "Ожидается JSON." }, { status: 415, headers: NO_STORE });
  }
  const ip = getRequestIp(request);
  const rate = enforceRateLimit({ key: `partner-request:${ip}`, limit: 30, windowMs: 15 * 60_000 });
  if (rate) return rate;
  try {
    const input = publicPartnerRequestSchema.safeParse(await readBody(request));
    if (!input.success) {
      return NextResponse.json({ error: "Проверьте поля и подтвердите согласие на обработку данных." }, {
        status: 400, headers: NO_STORE
      });
    }
    if (input.data.action === "start") {
      const beat = input.data.beat;
      const offer = beat ? await resolveBeatOffer(input.data.partnerSlug, beat.itemId, beat.license) : null;
      const started = await startPartnerRequest(input.data, ip, undefined, partnerVisitorDigest(request));
      // A filled honeypot gets a request id but no request: it gets no order either.
      const order = offer && !input.data.website ? await createBeatSale(started.requestId, offer) : null;
      return NextResponse.json({ ...started, ...(order ?? {}) }, { status: 202, headers: NO_STORE });
    }
    const session = await getServerSession(authOptions);
    const result = await confirmPartnerRequest(input.data.requestId, input.data.code, session?.user.id);
    // A duplicate confirmation points at an older request. Never reissue its link.
    const channel = input.data.channel;
    const link = channel && result.requestId === input.data.requestId
      ? await issueLink(result.requestId, channel).catch(() => {
        console.error("[partner/requests] channel link unavailable");
        return null;
      })
      : null;
    if (result.notifyUserId) {
      const sale = (await beatSalesForRequests([result.requestId])).get(result.requestId);
      await sendPartnerNotification({
        id: result.requestId, userId: result.notifyUserId, kind: "partner_request_confirmed",
        title: sale ? "Хотят купить бит" : "Новая заявка",
        message: sale
          ? `«${sale.beatTitle}» — ${sale.license.title}, ${sale.license.amount} ₽. Получите оплату и нажмите в заявке «Оплачено — выдать файлы».`
          : "Подтверждённая заявка доступна в партнёрском кабинете.",
        href: "/dashboard/partner/requests"
      });
    }
    return NextResponse.json({
      confirmed: true,
      ...(link ? { link: { url: link.url, code: channel === "vk" ? link.code : undefined } } : {})
    }, { headers: NO_STORE });
  } catch (error) {
    if (error instanceof ShowcaseError) {
      return NextResponse.json({ error: error.message }, { status: error.status, headers: NO_STORE });
    }
    console.error("[partner/requests] public flow failed", error instanceof Error ? error.name : "UnknownError");
    return NextResponse.json({ error: "Не удалось обработать заявку." }, { status: 500, headers: NO_STORE });
  }
}
