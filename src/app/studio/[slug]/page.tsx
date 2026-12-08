import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BadgePercent, Mic, Navigation, Sparkles } from "lucide-react";

import { StudioBookingForm } from "@/components/studio/studio-booking-form";
import { StudioCard } from "@/components/studio/studio-card";
import { StudioContactIcon } from "@/components/studio/studio-contact-icons";
import { getActivePartnerBySlug } from "@/lib/partner-account";
import { listFreeSlots, readStudioSettings, studioContactLinks } from "@/lib/partner-studio";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: { slug: string } }): Promise<Metadata> {
  const partner = await getActivePartnerBySlug(prisma, params.slug).catch(() => null);
  const settings = partner ? await readStudioSettings(prisma, partner.id).catch(() => null) : null;
  return {
    title: settings?.title ? `${settings.title} — запись на студию` : "Запись на студию",
    robots: { index: false, follow: false }
  };
}

/**
 * Public booking page of a partner's studio: <slug>.icecreammusic.net/studio (the middleware rewrites
 * it here). The studio card, what's inside, and a calendar of free windows; no account needed.
 */
export default async function StudioBookingPage({ params }: { params: { slug: string } }) {
  const partner = await getActivePartnerBySlug(prisma, params.slug).catch(() => null);
  if (!partner) notFound();
  const settings = await readStudioSettings(prisma, partner.id);
  const slots = settings.enabled ? await listFreeSlots(prisma, partner.id) : [];
  const accent = partner.accentColor;
  const contacts = studioContactLinks(settings.contacts);
  const hasAbout = settings.description || settings.equipment.length > 0 || settings.services.length > 0 || settings.discounts.length > 0;

  return (
    <main className="min-h-screen bg-[#0a0c15] text-white" style={{ background: `radial-gradient(80% 50% at 50% -10%, ${accent}30, transparent 60%), #0a0c15` }}>
      <div className="mx-auto max-w-[1120px] px-4 pb-16 pt-4 sm:px-6 sm:pt-8">
        <StudioCard settings={settings} brandName={partner.brandName} logoUrl={partner.logoUrl} accent={accent} fallbackCover={partner.coverUrl} large>
          <div className="mt-6 flex flex-wrap gap-2">
            {settings.mapUrl ? (
              <a
                href={settings.mapUrl}
                target="_blank"
                rel="noreferrer noopener"
                className="inline-flex h-10 items-center gap-2 rounded-xl border border-white/20 bg-white/[0.1] px-4 text-[13.5px] font-semibold text-white backdrop-blur hover:bg-white/[0.16]"
              >
                <Navigation className="h-4 w-4" />
                Как добраться
              </a>
            ) : null}
            {contacts.map((contact) => (
              <a
                key={contact.kind}
                href={contact.href}
                target={contact.href.startsWith("http") ? "_blank" : undefined}
                rel="noreferrer noopener"
                className="inline-flex h-10 items-center gap-2 rounded-xl border border-white/15 bg-black/35 px-4 text-[13.5px] font-semibold text-white/90 backdrop-blur hover:bg-black/55"
              >
                <StudioContactIcon kind={contact.kind} className="h-4 w-4" />
                {contact.label}
              </a>
            ))}
          </div>
        </StudioCard>

        <div className={hasAbout ? "mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_440px]" : "mx-auto mt-6 max-w-[560px]"}>
          {hasAbout ? (
            <div className="space-y-5">
              {settings.description ? (
                <section className="rounded-[26px] border border-white/[0.07] bg-white/[0.03] p-6">
                  <h2 className="text-[18px] font-semibold">О студии</h2>
                  <p className="mt-3 whitespace-pre-line text-[15px] leading-relaxed text-white/72">{settings.description}</p>
                </section>
              ) : null}

              {settings.services.length > 0 ? (
                <section className="rounded-[26px] border border-white/[0.07] bg-white/[0.03] p-6">
                  <h2 className="flex items-center gap-2 text-[18px] font-semibold">
                    <Sparkles className="h-4.5 w-4.5" style={{ color: accent }} />
                    Услуги
                  </h2>
                  <div className="mt-3 divide-y divide-white/[0.06]">
                    {settings.services.map((service) => (
                      <div key={service.id} className="flex items-center justify-between gap-4 py-2.5">
                        <span className="text-[15px] text-white/85">{service.title}</span>
                        {service.price ? <span className="shrink-0 text-[14.5px] font-semibold text-white">{service.price}</span> : null}
                      </div>
                    ))}
                  </div>
                </section>
              ) : null}

              {settings.discounts.length > 0 ? (
                <section className="rounded-[26px] border border-emerald-300/15 bg-emerald-400/[0.05] p-6">
                  <h2 className="flex items-center gap-2 text-[18px] font-semibold">
                    <BadgePercent className="h-4.5 w-4.5 text-emerald-300" />
                    Скидки
                  </h2>
                  <div className="mt-3 grid gap-2 sm:grid-cols-2">
                    {settings.discounts.map((discount) => (
                      <div key={discount.id} className="flex items-center gap-3 rounded-2xl border border-emerald-300/15 bg-black/20 px-4 py-3">
                        <span className="text-[22px] font-bold text-emerald-300">−{discount.percent}%</span>
                        <span className="min-w-0">
                          <span className="block text-[14px] font-semibold text-white/90">{discount.title}</span>
                          <span className="block text-[12px] text-white/50">
                            {discount.minHours > 0 ? `сама при записи от ${discount.minHours} ч` : "уточните у студии"}
                          </span>
                        </span>
                      </div>
                    ))}
                  </div>
                </section>
              ) : null}

              {settings.equipment.length > 0 ? (
                <section className="rounded-[26px] border border-white/[0.07] bg-white/[0.03] p-6">
                  <h2 className="flex items-center gap-2 text-[18px] font-semibold">
                    <Mic className="h-4.5 w-4.5" style={{ color: accent }} />
                    Оборудование
                  </h2>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {settings.equipment.map((item) => (
                      <span key={item} className="rounded-full border border-white/[0.1] bg-black/25 px-3.5 py-1.5 text-[13.5px] text-white/85">
                        {item}
                      </span>
                    ))}
                  </div>
                </section>
              ) : null}
            </div>
          ) : null}

          <div className="lg:sticky lg:top-6 lg:h-fit">
            {!settings.enabled ? (
              <p className="rounded-[26px] border border-white/10 bg-white/[0.04] px-5 py-8 text-center text-[14.5px] text-white/65">
                Онлайн-запись сейчас закрыта.
                {contacts.length > 0 ? " Напишите студии напрямую — кнопки выше." : " Загляните позже."}
              </p>
            ) : (
              <StudioBookingForm
                slug={partner.slug}
                slots={slots}
                accent={accent}
                studioTitle={settings.title || partner.brandName}
                address={settings.address}
                pricing={{ pricePerHour: settings.pricePerHour, discounts: settings.discounts }}
                services={settings.services}
              />
            )}
          </div>
        </div>

        <p className="mt-12 text-center text-[12px] text-white/30">Работает на ICECREAMMUSIC</p>
      </div>
    </main>
  );
}
