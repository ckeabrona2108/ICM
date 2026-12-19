import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import { ApplicationError, CONTACT_LABELS, createGuestApplication, guestApplicationSchema } from "@/lib/partner-guest-applications";
import { enforceRateLimit, getRequestIp } from "@/lib/rate-limit";
import { notifyAdminPartnerApplication } from "@/lib/telegram-notifier";

const MAX_BODY_BYTES = 8_192;
const NO_STORE = { "Cache-Control": "no-store" };

/** Partnership application from someone without an account. Signed-in users apply through support instead. */
export async function POST(request: Request) {
  const limited = enforceRateLimit({ key: `partner-application:${getRequestIp(request)}`, limit: 5, windowMs: 60 * 60 * 1000 });
  if (limited) return limited;

  const session = await getServerSession(authOptions);
  if (session?.user?.id) {
    return NextResponse.json({ error: "Вы вошли в аккаунт: отправьте заявку через форму на странице." }, { status: 409, headers: NO_STORE });
  }

  const text = await request.text().catch(() => "");
  if (text.length > MAX_BODY_BYTES) return NextResponse.json({ error: "Заявка слишком длинная." }, { status: 413, headers: NO_STORE });
  let body: unknown = null;
  try {
    body = JSON.parse(text);
  } catch {
    body = null;
  }
  const parsed = guestApplicationSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Проверьте обязательные поля и подтвердите согласие на обработку данных." }, { status: 400, headers: NO_STORE });
  }

  try {
    const application = await createGuestApplication(parsed.data);
    if (application) {
      await notifyAdminPartnerApplication({
        brand: application.brand,
        specialty: application.specialty,
        contactLabel: CONTACT_LABELS[application.contactKind],
        contact: application.contact,
        link: application.link,
        description: application.description
      }).catch((error) => console.error("[partner-application] telegram notify failed", error));
    }
    return NextResponse.json({ ok: true }, { headers: NO_STORE });
  } catch (error) {
    if (error instanceof ApplicationError) return NextResponse.json({ error: error.message }, { status: error.status, headers: NO_STORE });
    console.error("[partner-application] save failed", error);
    return NextResponse.json({ error: "Не удалось отправить заявку. Попробуйте позже." }, { status: 500, headers: NO_STORE });
  }
}
