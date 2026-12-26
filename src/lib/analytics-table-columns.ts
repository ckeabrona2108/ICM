/** Which columns the analytics table can show together. Shared by the page and the API. */

export type AnalyticsTableContent = "release" | "track" | "total";

export const ANALYTICS_BREAKDOWNS = ["country", "platform", "date", "device", "os", "age", "gender"] as const;
export type AnalyticsBreakdown = (typeof ANALYTICS_BREAKDOWNS)[number];

export const BREAKDOWN_LABELS: Record<AnalyticsBreakdown, string> = {
  country: "Страна",
  platform: "Площадка",
  date: "Дата",
  device: "Тип устройства",
  os: "Операционная система",
  age: "Возраст",
  gender: "Пол"
};

const AUDIENCE = new Set<AnalyticsBreakdown>(["device", "os", "age", "gender"]);

export function isAudienceBreakdown(value: AnalyticsBreakdown): boolean {
  return AUDIENCE.has(value);
}

type Filters = { platform: boolean; country: boolean };

/** Why a column cannot be shown at all right now; null when it can. */
export function breakdownBlockedReason(content: AnalyticsTableContent, value: AnalyticsBreakdown, filters: Filters): string | null {
  if (content === "track" && (value === "country" || isAudienceBreakdown(value))) return "только по релизам";
  if (isAudienceBreakdown(value) && (filters.platform || filters.country)) return "только по всем площадкам";
  return null;
}

/** Turning a column on turns off the ones that are not counted together with it. */
export function toggleBreakdown(current: AnalyticsBreakdown[], value: AnalyticsBreakdown): AnalyticsBreakdown[] {
  if (current.includes(value)) return current.filter((item) => item !== value);
  const kept = current.filter((item) => item === "date" || value === "date" || (!isAudienceBreakdown(item) && !isAudienceBreakdown(value)));
  return ANALYTICS_BREAKDOWNS.filter((item) => item === value || kept.includes(item));
}

/** Drops unknown, blocked and conflicting columns: the first listener column wins over the later ones. */
export function sanitizeBreakdowns(content: AnalyticsTableContent, values: readonly string[], filters: Filters): AnalyticsBreakdown[] {
  const allowed = ANALYTICS_BREAKDOWNS.filter((item) => values.includes(item) && !breakdownBlockedReason(content, item, filters));
  const audience = allowed.find(isAudienceBreakdown);
  if (!audience) return allowed;
  return allowed.filter((item) => item === audience || item === "date");
}
