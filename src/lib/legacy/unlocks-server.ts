import type { LegacyDb } from "./db";
import { readProgress, readUnlocks } from "./store";
import type { OwnerType } from "./types";
import { getImprintThreshold } from "./imprint-threshold";
import { OWN_LABEL } from "./unlocks";

/** Read only Legacy's persisted decision. Privilege grants, suspension and moderation belong to Imprint. */
export async function readOwnLabelProgress(db: LegacyDb, ownerType: OwnerType, ownerId: string) {
  const achievementId = OWN_LABEL.achievementIds[ownerType];
  const [unlocks, progress, threshold] = await Promise.all([
    readUnlocks(db, ownerType, ownerId),
    readProgress(db, ownerType, ownerId),
    getImprintThreshold(db)
  ]);
  return {
    achievementId,
    streams: progress?.metrics[OWN_LABEL.metric] ?? 0,
    threshold,
    earned: unlocks.some((row) => row.achievementId === achievementId && !row.revokedAt)
  };
}
