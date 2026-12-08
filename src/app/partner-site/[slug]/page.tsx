import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";

import { getActivePartnerBySlug, readPartnerSlugFromHost } from "@/lib/partner-account";
import { prisma } from "@/lib/prisma";
import { normalizeReleaseCoverUrl } from "@/lib/release-cover";
import { isReleaseHiddenFromCabinet } from "@/lib/release-deletion-state";

export const dynamic = "force-dynamic";

const CABINET = "https://www.icecreammusic.net";

// Partner landings are not for search: SEO goes through our own guides and tools.
export const metadata: Metadata = { robots: { index: false, follow: false } };

/**
 * A partner's landing at <slug>.icecreammusic.net (the middleware rewrites "/" here). Sign-in and
 * uploads happen on www, where the session lives; the cabinet there carries the partner's brand.
 */
export default async function PartnerSitePage({ params }: { params: { slug: string } }) {
  const hostSlug = readPartnerSlugFromHost(headers().get("host"));
  // Only through the partner's own subdomain (any path in local development, for previews).
  if (process.env.NODE_ENV === "production" && hostSlug !== params.slug) notFound();

  const partner = await getActivePartnerBySlug(prisma, params.slug);
  if (!partner) notFound();

  const releases = await prisma.release.findMany({
    where: { userId: partner.userId, status: "approved" },
    select: { id: true, title: true, performer: true, preview: true, roles: true },
    orderBy: { date: "desc" },
    take: 24
  });
  const shown = releases
    .filter((release) => !isReleaseHiddenFromCabinet(release.roles))
    .map((release) => ({ ...release, coverUrl: normalizeReleaseCoverUrl(release.preview, release.id) }))
    .filter((release) => release.coverUrl)
    .slice(0, 8);

  const accent = partner.accentColor;

  return (
    <main className="min-h-screen bg-[#0b0f1a] text-white">
      <div className="mx-auto flex min-h-screen max-w-5xl flex-col px-5 py-6 sm:px-8">
        <header className="flex items-center justify-between gap-4">
          <div className="flex min-w-0 items-center gap-3">
            {partner.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element -- partner logos live on any https host
              <img src={partner.logoUrl} alt={partner.brandName} className="h-11 w-11 rounded-xl object-contain" />
            ) : (
              <span className="grid h-11 w-11 place-items-center rounded-xl text-[18px] font-semibold" style={{ background: accent }}>
                {partner.brandName.slice(0, 1).toUpperCase()}
              </span>
            )}
            <span className="truncate text-[17px] font-semibold">{partner.brandName}</span>
          </div>
          <a href={`${CABINET}/login`} className="rounded-xl border border-white/15 px-4 py-2 text-[14px] text-white/85 hover:border-white/30">
            Войти
          </a>
        </header>

        <section className="py-16 sm:py-24">
          <h1 className="max-w-3xl text-[34px] font-semibold leading-tight sm:text-[48px]">{partner.brandName}</h1>
          <p className="mt-4 max-w-2xl text-[17px] leading-7 text-white/65">
            {partner.tagline || "Выпускаем музыку наших артистов на всех площадках."}
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <a
              href={`${CABINET}/dashboard/releases/new`}
              className="rounded-2xl px-6 py-3 text-[15px] font-semibold text-white hover:opacity-90"
              style={{ background: accent }}
            >
              Загрузить релиз
            </a>
            <a href={`${CABINET}/login`} className="rounded-2xl border border-white/15 px-6 py-3 text-[15px] text-white/85 hover:border-white/30">
              Кабинет
            </a>
          </div>
        </section>

        {shown.length > 0 ? (
          <section>
            <h2 className="text-[15px] font-medium text-white/60">Последние релизы</h2>
            <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
              {shown.map((release) => (
                <figure key={release.id} className="min-w-0">
                  {/* eslint-disable-next-line @next/next/no-img-element -- covers come from our storage or store CDNs */}
                  <img src={release.coverUrl ?? ""} alt="" className="aspect-square w-full rounded-2xl object-cover" />
                  <figcaption className="mt-2 truncate text-[14px] text-white">{release.title}</figcaption>
                  <p className="truncate text-[12px] text-white/50">{release.performer}</p>
                </figure>
              ))}
            </div>
          </section>
        ) : null}

        <footer className="mt-auto pt-16 text-[12px] text-white/35">
          {partner.tier === "label" ? `© ${partner.brandName}` : `${partner.brandName} · работает на ICECREAMMUSIC`}
        </footer>
      </div>
    </main>
  );
}
