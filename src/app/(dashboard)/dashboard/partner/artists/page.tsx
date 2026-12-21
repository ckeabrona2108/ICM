import { Users } from "lucide-react";
import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";

import { MergeSuggestion, PartnerArtistsGrid } from "@/components/dashboard/partner-artist-actions";
import { DashboardEmptyState, DashboardShell } from "@/components/layout/dashboard-shell";
import { PageHeader } from "@/components/layout/page-header";
import { authOptions } from "@/lib/auth";
import { getActivePartnerAccount } from "@/lib/partner-account";
import { loadPartnerArtists } from "@/lib/partner-artists";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

const cardClass = "rounded-[26px] border border-white/[0.07] bg-white/[0.03] p-6 sm:p-7";

/** The label's artists: tiles with releases and streams, and merge hints for spellings of one artist. */
export default async function PartnerArtistsPage() {
  const session = await getServerSession(authOptions);
  if (!session) redirect("/login");
  const partner = await getActivePartnerAccount(prisma, session.user.id);
  if (!partner) redirect("/dashboard");

  const { artists, suggestions } = await loadPartnerArtists(prisma, partner);

  return (
    <DashboardShell>
      <PageHeader
        title="Артисты"
        description="Артисты лейбла: релизы и прослушивания каждого. Откройте артиста, чтобы увидеть его страницу и поделиться с ним сводкой."
      />
      {suggestions.length > 0 ? (
        <div className="space-y-2">
          {suggestions.map((item) => (
            <MergeSuggestion key={item.keys.join("|")} keys={item.keys} names={item.names} />
          ))}
        </div>
      ) : null}
      <section className={cardClass}>
        {artists.length === 0 ? (
          <DashboardEmptyState compact icon={Users} title="Артистов пока нет" description="Они появятся, когда вы отправите первый релиз на модерацию." action={{ label: "Новый релиз", href: "/dashboard/releases/new" }} />
        ) : (
          <PartnerArtistsGrid
            artists={artists.map((artist) => ({
              key: artist.key,
              name: artist.name,
              photoUrl: artist.photoUrl,
              released: artist.released,
              onModeration: artist.onModeration,
              streams30d: artist.streams30d,
              streamsChangePercent: artist.streamsChangePercent
            }))}
          />
        )}
      </section>
    </DashboardShell>
  );
}
