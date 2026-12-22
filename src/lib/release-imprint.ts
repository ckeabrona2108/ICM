import { canKeepPublishedImprint, canUseImprint } from "@/lib/imprint";
import { DEFAULT_IMPRINT } from "@/lib/imprint-policy";
import type { LegacyDb } from "@/lib/legacy/db";
import { getReleaseLifecycleStatus } from "@/lib/release-counts";
import { canEditRelease } from "@/lib/release-policy";
import { readReleaseCopySourceId } from "@/lib/release-resubmission";

export const IMPRINT_DENIED = "Этот импринт недоступен. Выберите ICECREAMMUSIC или одобренное название в разделе «Мой импринт».";

/**
 * The wizard sends label. Reject alternate spellings before storing untyped draft JSON.
 * `publishedLabel` is the label of the approved release being edited: an edit keeps it even when the
 * artist has no imprint of that name (a label set by an admin or carried over from the old cabinet).
 */
export async function resolveReleaseImprint(
  ownerId: string,
  data: Record<string, unknown>,
  db?: LegacyDb,
  publishedLabel?: string | null
): Promise<string | null> {
  if (Array.isArray(data) || "imprint" in data || "labelName" in data || "label_name" in data) return null;
  if (data.label != null && typeof data.label !== "string") return null;
  const label = data.label?.trim() || DEFAULT_IMPRINT;
  if (label !== DEFAULT_IMPRINT && label === publishedLabel?.trim() && (await canKeepPublishedImprint(ownerId, label, db))) {
    return label;
  }
  return (await canUseImprint(ownerId, label, db)) ? label : null;
}

/**
 * Label of the approved release an edited copy is made from: given directly (`copyOfReleaseId`),
 * through the copy's roles, or through the copy's id. Null for anything that is not such an edit.
 */
export async function readPublishedReleaseLabel(
  db: LegacyDb,
  userId: string,
  from: { copyOfReleaseId?: unknown; roles?: unknown; releaseId?: string | null }
): Promise<string | null> {
  let sourceId = typeof from.copyOfReleaseId === "string" ? from.copyOfReleaseId.trim() : "";
  if (!sourceId) sourceId = readReleaseCopySourceId(from.roles) ?? "";
  if (!sourceId && from.releaseId) {
    const copy = await db.release.findFirst({ where: { id: from.releaseId, userId }, select: { roles: true } });
    sourceId = readReleaseCopySourceId(copy?.roles) ?? "";
  }
  if (!sourceId) return null;
  const source = await db.release.findFirst({
    where: { id: sourceId, userId },
    select: { labelName: true, status: true, roles: true }
  });
  if (!source?.labelName) return null;
  const lifecycle = getReleaseLifecycleStatus(source.status, source.roles) ?? "draft";
  return canEditRelease({ status: lifecycle }).createsModerationCopy ? source.labelName : null;
}
