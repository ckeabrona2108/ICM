import type { Metadata } from "next";
import { cache } from "react";

import { getActivePartnerBySlug } from "@/lib/partner-account";
import { loadPartnerArtistDetails, readPartnerArtistShare } from "@/lib/partner-artists";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/**
 * The summary a label shares with its artist: <slug>.icecreammusic.net/artist/<token>, rewritten here
 * by the middleware. Read-only, in the label's brand, no money. Gone once the label revokes the link
 * or the partner cabinet is off.
 */
const load = cache(async (slug: string, token: string) => {
  const [partner, share] = await Promise.all([getActivePartnerBySlug(prisma, slug), readPartnerArtistShare(prisma, token)]);
  if (!partner || !share || share.partnerId !== partner.id) return null;
  const details = await loadPartnerArtistDetails(prisma, partner, share.artistKey);
  return details ? { partner, details } : null;
});

export async function generateMetadata({ params }: { params: { partner: string; token: string } }): Promise<Metadata> {
  const data = await load(params.partner, params.token);
  return {
    title: { absolute: data ? `${data.details.artist.name} — ${data.partner.brandName}` : "Ссылка недоступна" },
    robots: { index: false, follow: false }
  };
}

const numberFormat = new Intl.NumberFormat("ru-RU");

export default async function PartnerArtistSummaryPage({ params }: { params: { partner: string; token: string } }) {
  const data = await load(params.partner, params.token);
  if (!data) {
    return (
      <main className="grid min-h-[100dvh] place-items-center bg-[#0b0c12] px-6 text-center text-white">
        <div>
          <p className="text-[20px] font-semibold">Ссылка недоступна</p>
          <p className="mt-2 text-[14px] text-white/55">Лейбл отозвал её или она устарела. Попросите новую.</p>
        </div>
      </main>
    );
  }
  const { partner, details } = data;
  const { artist } = details;
  const released = artist.releases.filter((release) => release.status === "approved");
  const top = [...released].sort((a, b) => b.streams30d - a.streams30d).filter((release) => release.streams30d > 0).slice(0, 5);
  const accent = /^#[0-9a-f]{6}$/iu.test(partner.accentColor) ? partner.accentColor : "#7b61ff";
  const change = artist.streamsChangePercent;

  return (
    <main className="min-h-[100dvh] bg-[#0b0c12] px-4 py-8 text-white" style={{ ["--ux-accent" as string]: accent }}>
      <div className="mx-auto max-w-[460px] space-y-4">
        <div className="flex items-center gap-2.5">
          {partner.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- the label's logo
            <img src={partner.logoUrl} alt="" className="h-9 w-9 rounded-xl object-cover" />
          ) : null}
          <span className="text-[14px] font-semibold">{partner.brandName}</span>
        </div>

        <section className="rounded-[24px] border border-white/[0.08] bg-white/[0.04] p-5">
          <div className="flex items-center gap-4">
            {artist.photoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element -- the artist's photo or latest cover
              <img src={artist.photoUrl} alt="" className="h-16 w-16 rounded-full object-cover" />
            ) : null}
            <div className="min-w-0">
              <h1 className="truncate text-[24px] font-semibold leading-tight">{artist.name}</h1>
              <p className="text-[13px] text-white/50">Сводка от лейбла · обновляется сама</p>
            </div>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-3">
            <div className="rounded-2xl bg-black/25 px-4 py-3">
              <p className="text-[12.5px] text-white/45">За 30 дней</p>
              <p className="mt-0.5 text-[24px] font-semibold">{numberFormat.format(artist.streams30d)}</p>
            </div>
            <div className="rounded-2xl bg-black/25 px-4 py-3">
              <p className="text-[12.5px] text-white/45">К прошлым 30 дням</p>
              <p className={`mt-0.5 text-[24px] font-semibold ${change === null ? "text-white/40" : change >= 0 ? "text-emerald-300" : "text-rose-300"}`}>
                {change === null ? "—" : `${change >= 0 ? "+" : "−"}${Math.abs(Math.round(change))}%`}
              </p>
            </div>
          </div>
          <p className="mt-3 text-[12.5px] text-white/40">
            За 7 дней {numberFormat.format(details.streams7d)} · за 90 дней {numberFormat.format(details.streams90d)}
          </p>
        </section>

        {top.length > 0 ? (
          <section className="rounded-[24px] border border-white/[0.08] bg-white/[0.04] p-5">
            <p className="text-[13px] font-semibold uppercase tracking-wide text-white/45">Лучшие релизы за 30 дней</p>
            <ol className="mt-3 space-y-2">
              {top.map((release, index) => (
                <li key={release.id} className="flex items-center gap-3 text-[14px]">
                  <span className="w-4 text-white/40">{index + 1}</span>
                  <span className="min-w-0 flex-1 truncate">{release.title}</span>
                  <span className="text-white/60">{numberFormat.format(release.streams30d)}</span>
                </li>
              ))}
            </ol>
          </section>
        ) : null}

        {details.platforms.length > 0 ? (
          <section className="rounded-[24px] border border-white/[0.08] bg-white/[0.04] p-5">
            <p className="text-[13px] font-semibold uppercase tracking-wide text-white/45">Где слушают</p>
            <div className="mt-3 space-y-2">
              {details.platforms.map((item) => (
                <div key={item.platform}>
                  <div className="flex justify-between text-[13.5px]">
                    <span>{item.platform}</span>
                    <span className="text-white/55">{item.sharePercent}%</span>
                  </div>
                  <div className="mt-1 h-1.5 rounded-full bg-white/[0.07]">
                    <div className="h-full rounded-full" style={{ width: `${item.sharePercent}%`, background: accent }} />
                  </div>
                </div>
              ))}
            </div>
          </section>
        ) : null}

        {released.length > 0 ? (
          <section className="rounded-[24px] border border-white/[0.08] bg-white/[0.04] p-5">
            <p className="text-[13px] font-semibold uppercase tracking-wide text-white/45">Релизы</p>
            <div className="mt-3 divide-y divide-white/[0.06]">
              {released.map((release) => (
                <div key={release.id} className="flex items-center gap-3 py-2.5">
                  {release.coverUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element -- release cover
                    <img src={release.coverUrl} alt="" className="h-10 w-10 rounded-lg object-cover" />
                  ) : null}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px]">{release.title}</span>
                    <span className="text-[12px] text-white/40">{release.date.split("-").reverse().join(".")}</span>
                  </span>
                  {release.shortUrl ? (
                    <a href={release.shortUrl} target="_blank" rel="noreferrer" className="text-[12.5px] font-semibold" style={{ color: accent }}>
                      Слушать
                    </a>
                  ) : null}
                </div>
              ))}
            </div>
          </section>
        ) : null}
      </div>
    </main>
  );
}
