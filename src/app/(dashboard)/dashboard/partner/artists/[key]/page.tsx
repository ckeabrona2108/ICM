import Link from "next/link";
import { getServerSession } from "next-auth";
import { notFound, redirect } from "next/navigation";
import { ChevronLeft } from "lucide-react";

import {
  ArtistProfileEditor,
  ArtistShareControl,
  ChangeBadge,
  MergeIntoPicker,
  UnmergeButton
} from "@/components/dashboard/partner-artist-actions";
import { PartnerCopyButton } from "@/components/dashboard/partner-copy-button";
import { PartnerCoverImage } from "@/components/dashboard/partner-cover-image";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { authOptions } from "@/lib/auth";
import { getActivePartnerAccount } from "@/lib/partner-account";
import { loadPartnerArtistDetails, partnerArtistShareUrl, type ArtistReleaseStatus } from "@/lib/partner-artists";
import { prisma } from "@/lib/prisma";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

const cardClass = "rounded-[26px] border border-white/[0.07] bg-white/[0.03] p-6 sm:p-7";
const numberFormat = new Intl.NumberFormat("ru-RU");

const STATUS: Record<ArtistReleaseStatus, { label: string; className: string }> = {
  approved: { label: "Вышел", className: "bg-emerald-400/10 text-emerald-300" },
  moderation: { label: "На модерации", className: "bg-white/[0.05] text-sky-200" },
  changes: { label: "Нужны правки", className: "bg-white/[0.05] text-amber-200" },
  draft: { label: "Черновик", className: "bg-white/[0.07] text-white/55" }
};

/** Streams per day as a light line; nothing when there is no data yet. */
function StreamsChart({ daily }: { daily: Array<{ date: string; streams: number }> }) {
  if (daily.length < 2 || daily.every((point) => point.streams === 0)) {
    return <p className="rounded-2xl border border-white/[0.06] bg-black/15 px-4 py-5 text-[13.5px] text-white/50">Данных по дням пока нет.</p>;
  }
  const max = Math.max(...daily.map((point) => point.streams), 1);
  const width = 600;
  const height = 90;
  const points = daily
    .map((point, index) => `${Math.round((index / (daily.length - 1)) * width)},${Math.round(height - 6 - (point.streams / max) * (height - 12))}`)
    .join(" ");
  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="h-[90px] w-full" preserveAspectRatio="none" role="img" aria-label="Прослушивания по дням">
      <polyline fill="none" stroke="var(--ux-accent)" strokeWidth="2.5" vectorEffect="non-scaling-stroke" points={points} />
    </svg>
  );
}

export default async function PartnerArtistPage({ params }: { params: { key: string } }) {
  const session = await getServerSession(authOptions);
  if (!session) redirect("/login");
  const partner = await getActivePartnerAccount(prisma, session.user.id);
  if (!partner) redirect("/dashboard");

  const key = decodeURIComponent(params.key);
  const details = await loadPartnerArtistDetails(prisma, partner, key);
  if (!details) notFound();
  const { artist } = details;
  if (artist.key !== key) redirect(`/dashboard/partner/artists/${encodeURIComponent(artist.key)}`);
  const others = details.others.filter((item) => item.key !== artist.key).map((item) => ({ key: item.key, name: item.name }));

  return (
    <DashboardShell>
      <Link href="/dashboard/partner/artists" className="inline-flex items-center gap-1 text-[13px] text-white/50 hover:text-white">
        <ChevronLeft className="h-4 w-4" />
        Артисты
      </Link>

      <section className={cardClass}>
        <div className="flex flex-wrap items-center gap-4">
          <PartnerCoverImage url={artist.photoUrl} className="h-20 w-20 rounded-full" />
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-[28px] font-semibold leading-tight text-white">{artist.name}</h1>
            <p className="mt-1 text-[13.5px] text-white/50">
              {artist.released} на площадках
              {artist.onModeration > 0 ? ` · ${artist.onModeration} на модерации` : ""}
            </p>
            {artist.spellings.length > 1 ? (
              <p className="mt-1 flex flex-wrap items-center gap-x-3 text-[12.5px] text-white/40">
                <span>В релизах записан как: {artist.spellings.join(", ")}</span>
                <UnmergeButton artistKey={artist.key} />
              </p>
            ) : null}
          </div>
          <ArtistShareControl
            artistKey={artist.key}
            initialUrl={artist.shareToken ? partnerArtistShareUrl(partner.slug, artist.shareToken) : null}
          />
        </div>
        <div className="mt-4 flex flex-wrap items-start gap-2">
          <ArtistProfileEditor artistKey={artist.key} name={artist.name} photoUrl={artist.photoUrl} hasOwnPhoto={artist.hasOwnPhoto} />
          <MergeIntoPicker artistKey={artist.key} others={others} />
        </div>
      </section>

      <section className={cardClass}>
        <div className="grid grid-cols-3 gap-3">
          {[
            { label: "7 дней", value: details.streams7d, change: null },
            { label: "30 дней", value: artist.streams30d, change: artist.streamsChangePercent },
            { label: "90 дней", value: details.streams90d, change: null }
          ].map((tile) => (
            <div key={tile.label} className="rounded-2xl bg-black/20 px-4 py-3">
              <p className="text-[12.5px] text-white/45">{tile.label}</p>
              <p className="mt-0.5 text-[24px] font-semibold text-white">{numberFormat.format(tile.value)}</p>
              {tile.change !== null ? (
                <p className="text-[12.5px]">
                  <ChangeBadge value={tile.change} /> <span className="text-white/40">к прошлым 30 дням</span>
                </p>
              ) : null}
            </div>
          ))}
        </div>
        <div className="mt-5">
          <StreamsChart daily={details.daily} />
        </div>
        {details.platforms.length > 0 ? (
          <div className="mt-4 flex flex-wrap gap-2">
            {details.platforms.map((item) => (
              <span key={item.platform} className="rounded-full bg-white/[0.06] px-3 py-1 text-[12.5px] text-white/75">
                {item.platform} · {item.sharePercent}%
              </span>
            ))}
          </div>
        ) : null}
      </section>

      <section className={cardClass}>
        <h2 className="text-[18px] font-semibold text-white">Релизы</h2>
        <div className="mt-3 divide-y divide-white/[0.06]">
          {artist.releases.map((release) => (
            <div key={release.id} className="flex flex-wrap items-center gap-3 py-3">
              <PartnerCoverImage url={release.coverUrl} className="h-12 w-12 shrink-0 rounded-xl" />
              <div className="min-w-0 flex-1">
                <Link href={`/dashboard/releases/${release.id}`} className="block truncate text-[14.5px] font-semibold text-white hover:underline">
                  {release.title}
                </Link>
                <p className="truncate text-[12.5px] text-white/45">
                  {release.date.split("-").reverse().join(".")}
                  {release.status === "approved" ? ` · ${numberFormat.format(release.streams30d)} за 30 дней` : ""}
                </p>
              </div>
              <span className={cn("rounded-full px-2.5 py-1 text-[12px] font-semibold", STATUS[release.status].className)}>
                {STATUS[release.status].label}
              </span>
              {release.shortUrl ? <PartnerCopyButton value={release.shortUrl} label="Скопировать ссылку" /> : null}
            </div>
          ))}
        </div>
      </section>
    </DashboardShell>
  );
}
