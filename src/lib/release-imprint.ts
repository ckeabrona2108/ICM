import { canUseImprint } from "@/lib/imprint";
import { DEFAULT_IMPRINT } from "@/lib/imprint-policy";
import type { LegacyDb } from "@/lib/legacy/db";

export const IMPRINT_DENIED = "Этот импринт недоступен. Выберите ICECREAMMUSIC или одобренное название в разделе «Мой импринт».";

/** The wizard sends label. Reject alternate spellings before storing untyped draft JSON. */
export async function resolveReleaseImprint(
  ownerId: string,
  data: Record<string, unknown>,
  db?: LegacyDb
): Promise<string | null> {
  if (Array.isArray(data) || "imprint" in data || "labelName" in data || "label_name" in data) return null;
  if (data.label != null && typeof data.label !== "string") return null;
  const label = data.label?.trim() || DEFAULT_IMPRINT;
  return (await canUseImprint(ownerId, label, db)) ? label : null;
}
