import { getServerSession } from "next-auth";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { DashboardShell } from "@/components/layout/dashboard-shell";
import { getAdminReleaseDetailsById } from "@/lib/admin-release-details";
import { authOptions } from "@/lib/auth";
import { getActivePartnerAccount } from "@/lib/partner-account";
import { isPartnerPlatformRelease } from "@/lib/partner-platform-release";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/** Our file links point at the admin route; the partner gets the same files through his own route. */
function partnerFileUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  return url.startsWith("/api/admin/releases/") ? url.replace("/api/admin/releases/", "/api/partner/platform/releases/") : url;
}

function Row({ label, value }: { label: string; value: string | null | undefined }) {
  if (!value) return null;
  return (
    <div className="grid gap-0.5 sm:grid-cols-[200px_1fr]">
      <dt className="text-[12.5px] text-white/45">{label}</dt>
      <dd className="text-[14px] text-white/85">{value}</dd>
    </div>
  );
}

const join = (values: string[] | undefined) => (values?.length ? values.join(", ") : null);

/** What the artist sent, for the partner's check before it goes to us: no payment or commission fields. */
export default async function PartnerPlatformReleasePage({ params }: { params: { id: string } }) {
  const session = await getServerSession(authOptions);
  if (!session) redirect("/login");
  const partner = await getActivePartnerAccount(prisma, session.user.id);
  if (!partner) redirect("/dashboard");
  if (!(await isPartnerPlatformRelease(prisma, partner.id, params.id))) notFound();
  const details = await getAdminReleaseDetailsById(params.id);
  if (!details) notFound();
  const release = details.release;
  const cover = partnerFileUrl(details.cover.download_url) ?? details.cover.url;

  return (
    <DashboardShell>
      <div className="mx-auto grid w-full max-w-[1000px] gap-5 py-6">
        <Link href="/dashboard/partner/platform?tab=releases" className="text-[13.5px] text-white/60 hover:text-white">← К релизам</Link>
        <section className="flex flex-wrap gap-5 rounded-[26px] border border-white/[0.07] bg-white/[0.03] p-5 sm:p-7">
          {cover ? (
            // eslint-disable-next-line @next/next/no-img-element -- signed storage URL
            <img src={cover} alt="Обложка" className="h-48 w-48 rounded-2xl object-cover" />
          ) : null}
          <div className="min-w-0 flex-1">
            <h1 className="text-[26px] font-semibold text-white">{release.title}</h1>
            {release.subtitle ? <p className="text-[15px] text-white/60">{release.subtitle}</p> : null}
            <dl className="mt-4 grid gap-2">
              <Row label="Исполнители" value={join(release.roles.performers)} />
              <Row label="При участии" value={join(release.roles.feats)} />
              <Row label="Тип" value={({ single: "Сингл", ep: "EP", album: "Альбом" } as Record<string, string>)[release.release_type] ?? release.release_type} />
              <Row label="Жанр" value={release.genre} />
              <Row label="Лейбл" value={release.label} />
              <Row label="Дата релиза" value={release.dates.release_date} />
              <Row label="Старт продаж" value={release.dates.start_date} />
              <Row label="Предзаказ" value={release.dates.preorder_date} />
              <Row label="Площадки" value={release.platforms.count ? `${release.platforms.count}: ${release.platforms.names.slice(0, 12).join(", ")}${release.platforms.count > 12 ? "…" : ""}` : null} />
              <Row label="Территории" value={release.territories.label} />
              <Row label="Авторы музыки" value={join(release.roles.musicAuthors)} />
              <Row label="Авторы слов" value={join(release.roles.lyricsAuthors)} />
              <Row label="Продюсеры" value={join(release.roles.producers)} />
            </dl>
          </div>
        </section>
        <section className="rounded-[26px] border border-white/[0.07] bg-white/[0.03] p-5 sm:p-7">
          <h2 className="text-[18px] font-semibold text-white">Треки</h2>
          <ol className="mt-4 grid gap-3">
            {details.tracks.map((track, index) => {
              const audio = partnerFileUrl(track.files.audio.download_url);
              return (
                <li key={track.id} className="rounded-2xl border border-white/[0.06] bg-black/15 p-4">
                  <div className="text-[15px] font-semibold text-white">
                    {index + 1}. {track.title}
                    {track.subtitle ? <span className="text-white/50"> ({track.subtitle})</span> : null}
                    {track.version.explicit ? <span className="ml-2 rounded bg-white/10 px-1.5 text-[11px] text-white/70">E</span> : null}
                  </div>
                  <dl className="mt-2 grid gap-1.5">
                    <Row label="Исполнители" value={join(track.track_roles.performers)} />
                    <Row label="Авторы музыки" value={join(track.track_roles.musicAuthors)} />
                    <Row label="Авторы слов" value={join(track.track_roles.lyricsAuthors)} />
                    <Row label="ISRC" value={track.identification.isrc} />
                    <Row label="Использован ИИ" value={track.ai_usage.used ? "да" : null} />
                  </dl>
                  {audio && track.files.audio.available ? <audio controls preload="none" src={audio} className="mt-3 w-full" /> : <p className="mt-3 text-[12.5px] text-amber-100/80">Аудио не найдено</p>}
                </li>
              );
            })}
          </ol>
        </section>
      </div>
    </DashboardShell>
  );
}
