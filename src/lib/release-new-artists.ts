import type { PrismaClient } from "@prisma/client";

import { readReleaseDelivery } from "@/lib/release-delivery";

/** Performers the artist marked as new: the moderator makes a card for each. Never fails: it only adds to a message. */
export async function listNewArtists(prisma: Pick<PrismaClient, "release">, releaseId: string): Promise<string[]> {
  try {
    const release = await prisma.release.findUnique({ where: { id: releaseId }, select: { roles: true } });
    const data = (release?.roles as { submissionData?: unknown } | null)?.submissionData;
    return readReleaseDelivery(data).artistCards.filter((card) => card.state === "new").map((card) => card.name);
  } catch {
    return [];
  }
}
