import { NextResponse } from "next/server";

import { connectPartnerCashier, disconnectPartnerCashier } from "@/lib/partner-platform-cashier";
import { requirePlatformPartner } from "@/lib/partner-platform-auth";
import {
  PartnerPlatformError,
  requestPartnerPlatformDomain,
  savePartnerPlatformContract,
  savePartnerPlatformLook,
  savePartnerPlatformMail,
  savePartnerPlatformPrices
} from "@/lib/partner-platform";
import { checkAndConnectPartnerDomain } from "@/lib/partner-domain-connect";
import { sendLabelTestMail } from "@/lib/partner-platform-mail";
import { prisma } from "@/lib/prisma";
import { enforceRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/** { section, ... }: the partner's contract, prices, cashier, sign-in look or domain. */
export async function PATCH(request: Request) {
  const context = await requirePlatformPartner();
  if (context instanceof Response) return context;
  const { partner, userId } = context;
  const limited = enforceRateLimit({ key: `partner-platform:settings:${partner.id}`, limit: 30, windowMs: 10 * 60 * 1000 });
  if (limited) return limited;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const base = { partnerId: partner.id, userId };
  try {
    switch (body?.section) {
      case "contract":
        return NextResponse.json({
          ok: true,
          contract: await savePartnerPlatformContract(prisma, {
            ...base,
            brandName: partner.brandName,
            source: body.source,
            title: body.title,
            text: body.text,
            terms: body.terms,
            template: body.template,
            file: body.file
          })
        });
      case "prices":
        return NextResponse.json({ ok: true, prices: await savePartnerPlatformPrices(prisma, { ...base, prices: body.prices }) });
      case "look":
        return NextResponse.json({ ok: true, look: await savePartnerPlatformLook(prisma, { ...base, look: body.look }) });
      case "accent": {
        // The brand colour of the platform: buttons, the letter tile, highlights.
        const color = typeof body.accentColor === "string" ? body.accentColor.trim() : "";
        if (!/^#[0-9a-f]{6}$/iu.test(color)) return NextResponse.json({ error: "Цвет — в виде #A78BFA." }, { status: 400 });
        await prisma.$executeRawUnsafe(`UPDATE icecream.partner_accounts SET accent_color = $2, updated_at = now() WHERE id = $1::uuid`, partner.id, color.toLowerCase());
        return NextResponse.json({ ok: true, accentColor: color.toLowerCase() });
      }
      case "domain": {
        const domain = await requestPartnerPlatformDomain(prisma, { ...base, host: body.host ?? null });
        // Most partners add the DNS record first: check right away.
        if (!domain) return NextResponse.json({ ok: true, domain });
        const checked = await checkAndConnectPartnerDomain(prisma, base);
        return NextResponse.json({ ok: true, domain: checked.domain, message: checked.message });
      }
      case "domain_check": {
        const checked = await checkAndConnectPartnerDomain(prisma, base);
        return NextResponse.json({ ok: true, domain: checked.domain, message: checked.message });
      }
      case "mail":
        return NextResponse.json({ ok: true, mail: await savePartnerPlatformMail(prisma, { ...base, mail: body.mail }) });
      case "mail_test": {
        const to = typeof body.to === "string" && body.to.includes("@") ? body.to.trim().slice(0, 200) : "";
        if (!to) return NextResponse.json({ error: "Впишите, куда прислать тестовое письмо." }, { status: 400 });
        try {
          await sendLabelTestMail({ partnerId: partner.id, brandName: partner.brandName, to });
        } catch (error) {
          console.error("[partner-platform] test mail failed", { partnerId: partner.id, error });
          return NextResponse.json({ error: "Почта не отправила письмо: проверьте сервер, порт, логин и пароль приложения." }, { status: 400 });
        }
        return NextResponse.json({ ok: true });
      }
      case "cashier":
        await connectPartnerCashier(prisma, {
          ...base,
          provider: body.provider,
          login: body.login,
          secret: body.secret,
          secret2: body.secret2,
          instructions: body.instructions
        });
        return NextResponse.json({ ok: true });
      case "cashier_off":
        await disconnectPartnerCashier(prisma, base);
        // Paid releases stop being sold: prices go back to free only if the partner sets them.
        return NextResponse.json({ ok: true });
      default:
        return NextResponse.json({ error: "Неизвестный раздел настроек." }, { status: 400 });
    }
  } catch (error) {
    if (error instanceof PartnerPlatformError) return NextResponse.json({ error: error.message }, { status: 400 });
    console.error("[partner-platform] settings failed", { partnerId: partner.id, section: body?.section, error });
    return NextResponse.json({ error: "Не удалось сохранить. Попробуйте ещё раз." }, { status: 500 });
  }
}
