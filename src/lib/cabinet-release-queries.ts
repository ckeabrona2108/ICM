import type { CabinetRelease } from "@/lib/cabinet-types";
import { mapReleaseToCabinetRelease } from "@/lib/cabinet-release-server";
import { listUserTransfers } from "@/lib/catalog-transfer";
import { isReleaseDraftExpired } from "@/lib/draft-retention";
import { removeDraftMasters } from "@/lib/release-masters";
import { prisma } from "@/lib/prisma";
import { isReleaseVisibleOnScene } from "@/lib/scene-policy";
import { isReleaseHiddenFromCabinet } from "@/lib/release-deletion-state";
import { resolveReleaseSharesForUser } from "@/lib/release-share-server";
import { TRANSFERRED_LABEL } from "@/lib/release-status-ui";
import { ownOrSentReleaseWhere } from "@/lib/partner-platform-release";
import { readCatalogBinding } from "@/lib/zvonko-catalog-binding";

const cabinetReleaseSelect = {
  id: true,
  title: true,
  upc: true,
  date: true,
  startDate: true,
  preorderDate: true,
  type: true,
  genre: true,
  status: true,
  confirmed: true,
  labelName: true,
  preview: true,
  performer: true,
  roles: true,
  rejectReason: true,
  moderatorComment: true,
  track: {
    select: {
      id: true,
      index: true,
      title: true,
      subtitle: true,
      track: true,
      isrc: true,
      partner_code: true,
      language: true,
      preview_start: true,
      focus: true,
      explicit: true,
      author_rights: true,
      video_shot: true,
      roles: true
    }
  },
  userId: true
} as const;

type CabinetReleaseRow = { id: string; labelName: string | null; roles: unknown };

/** A label's release as its artist sees it: none of the label's terms with us, no changes from here. */
function asLabelRelease(release: CabinetRelease): CabinetRelease {
  return { ...release, share: null, paymentKind: "paid", paymentLabel: "Через лейбл", paymentUsage: null, paymentPlan: null, labelRelease: true };
}

/** Releases that came by a catalogue transfer: created here by the binding and named in one of the artist's requests. */
async function readTransferredIds(userId: string, rows: CabinetReleaseRow[]): Promise<Set<string>> {
  const bound = new Set(rows.filter((row) => readCatalogBinding(row.roles)).map((row) => row.id));
  if (bound.size === 0) return bound;
  const asked = (await listUserTransfers(prisma, userId)).flatMap((request) => request.releases.map((release) => release.boundReleaseId));
  return new Set(asked.filter((id): id is string => typeof id === "string" && bound.has(id)));
}

async function mapWithShares(userId: string, rows: CabinetReleaseRow[], mapped: CabinetRelease[]): Promise<CabinetRelease[]> {
  // The share is extra: if it cannot be resolved, the releases still show, just without it.
  const shares = await resolveReleaseSharesForUser(prisma, userId, rows).catch((error) => {
    console.error("[cabinet-releases] release shares failed", error);
    return new Map();
  });
  const transferred = await readTransferredIds(userId, rows).catch((error) => {
    console.error("[cabinet-releases] transferred releases failed", error);
    return new Set<string>();
  });
  return mapped.map((release) => ({
    ...release,
    share: shares.get(release.id) ?? null,
    ...(transferred.has(release.id) && (release.status === "approved" || release.status === "distributed" || release.status === "dsp_confirmed")
      ? { transferred: true, paymentLabel: TRANSFERRED_LABEL }
      : {})
  }));
}

async function deleteExpiredDraftsForUser(userId: string, now = new Date()) {
  const releases = await prisma.release.findMany({
    where: { userId },
    select: {
      id: true,
      status: true,
      confirmed: true,
      upc: true,
      roles: true
    }
  });
  const expired = releases.filter((release) => isReleaseDraftExpired(release, now));
  const expiredIds = expired.map((release) => release.id);

  if (expiredIds.length === 0) return;
  await prisma.release.deleteMany({
    where: {
      id: { in: expiredIds },
      userId
    }
  });
  await removeDraftMasters(expired);
}

export async function getCabinetReleasesByUser(userId: string): Promise<CabinetRelease[]> {
  await deleteExpiredDraftsForUser(userId);

  const releases = await prisma.release.findMany({
    where: await ownOrSentReleaseWhere(prisma, userId),
    orderBy: { date: "desc" },
    select: cabinetReleaseSelect
  });

  const visible = releases.filter((release) => !isReleaseHiddenFromCabinet(release.roles));
  const mapped = await Promise.all(visible.map((release, index) => mapReleaseToCabinetRelease(release, index + 1)));
  // A label's release carries no share of ours: the artist's money comes from his label's contract.
  const own = visible.filter((release) => release.userId === userId);
  const shared = await mapWithShares(userId, own, mapped.filter((_, index) => visible[index].userId === userId));
  const byId = new Map(shared.map((release) => [release.id, release]));
  return mapped.map((release) => byId.get(release.id) ?? asLabelRelease(release));
}

export async function getSceneEligibleCabinetReleasesByUser(
  userId: string,
  now = new Date()
): Promise<CabinetRelease[]> {
  await deleteExpiredDraftsForUser(userId, now);

  const releases = await prisma.release.findMany({
    where: { userId },
    orderBy: { date: "desc" },
    select: cabinetReleaseSelect
  });
  const eligible = releases.filter((release) =>
    !isReleaseHiddenFromCabinet(release.roles) &&
    isReleaseVisibleOnScene(
      {
        status: release.status,
        confirmed: release.confirmed,
        upc: release.upc,
        roles: release.roles,
        releaseDate: release.date
      },
      now
    )
  );

  return Promise.all(
    eligible.map((release, index) => mapReleaseToCabinetRelease(release, index + 1))
  );
}

export async function getCabinetDraftReleasesByUser(userId: string): Promise<CabinetRelease[]> {
  const releases = await getCabinetReleasesByUser(userId);
  return releases.filter((release) => release.status === "draft");
}

export async function getCabinetReleaseByIdForUser(userId: string, releaseId: string) {
  const release = await prisma.release.findFirst({
    where: { AND: [{ id: releaseId }, await ownOrSentReleaseWhere(prisma, userId)] },
    select: cabinetReleaseSelect
  });
  if (!release) return null;
  if (isReleaseDraftExpired(release)) {
    await prisma.release.delete({
      where: { id: release.id }
    });
    await removeDraftMasters([release]);
    return null;
  }
  if (release.userId !== userId) return asLabelRelease(await mapReleaseToCabinetRelease(release, 1));
  const [mapped] = await mapWithShares(userId, [release], [await mapReleaseToCabinetRelease(release, 1)]);
  return mapped ?? null;
}
