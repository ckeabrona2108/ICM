import { getServerSession } from "next-auth";
import { notFound, redirect } from "next/navigation";

import { ReleaseCelebration } from "@/components/telegram/release-celebration";
import { authOptions } from "@/lib/auth";
import { summarizeCabinetRelease } from "@/lib/cabinet-release-server";
import type { CabinetReleaseStatus } from "@/lib/cabinet-types";
import { prisma } from "@/lib/prisma";
import { isReleaseHiddenFromCabinet } from "@/lib/release-deletion-state";
import { getBaseUrl } from "@/lib/smart-link-service";

export const dynamic = "force-dynamic";

const ACCEPTED = new Set<CabinetReleaseStatus>(["approved", "distributed", "dsp_confirmed"]);

// "Релиз принят" with confetti: opened from the bot's message when moderation accepts a release.
export default async function ReleaseCelebrationPage({ params }: { params: { id: string } }) {
  const session = await getServerSession(authOptions);
  if (!session) redirect("/login");

  const release = await prisma.release
    .findFirst({
      where: { id: params.id, userId: session.user.id },
      select: {
        id: true,
        title: true,
        upc: true,
        status: true,
        confirmed: true,
        preview: true,
        performer: true,
        roles: true,
        promo_links: { select: { shortName: true }, take: 1 }
      }
    })
    .catch(() => null);
  if (!release || isReleaseHiddenFromCabinet(release.roles)) notFound();

  const summary = summarizeCabinetRelease(release);
  if (!ACCEPTED.has(summary.status)) redirect(`/dashboard/releases/${release.id}`);

  const shortName = release.promo_links[0]?.shortName;
  return (
    <ReleaseCelebration
      releaseId={release.id}
      title={summary.title}
      artist={summary.artist}
      coverUrl={summary.coverUrl}
      upc={summary.upc}
      smartLinkUrl={shortName ? `${getBaseUrl()}/l/${encodeURIComponent(shortName)}` : null}
    />
  );
}
