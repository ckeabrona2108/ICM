/** Which columns the analytics table can show. Shared by the page and the API. */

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

export function isAudienceBreakdown(value: AnalyticsBreakdown): value is "device" | "os" | "age" | "gender" {
  return AUDIENCE.has(value);
}

/** Known columns in the order of the table; everything can be shown together. */
export function sanitizeBreakdowns(values: readonly string[]): AnalyticsBreakdown[] {
  return ANALYTICS_BREAKDOWNS.filter((item) => values.includes(item));
}

/** Switches one column and leaves the others as they are. */
export function toggleBreakdown(current: readonly AnalyticsBreakdown[], value: AnalyticsBreakdown): AnalyticsBreakdown[] {
  return ANALYTICS_BREAKDOWNS.filter((item) => (item === value ? !current.includes(item) : current.includes(item)));
}

/**
 * Where the numbers come from. Countries and platforms are stored together, a listener column on its own,
 * a track per platform; any other mix needs the whole rows of the report.
 */
export function tableSource(
  content: AnalyticsTableContent,
  breakdowns: readonly AnalyticsBreakdown[],
  filters: { platform: boolean; country: boolean }
): "report" | "track" | "audience" | "detail" {
  const audience = breakdowns.filter(isAudienceBreakdown).length;
  const country = breakdowns.includes("country") || filters.country;
  const platform = breakdowns.includes("platform") || filters.platform;
  if (content === "track") return audience > 0 || country ? "detail" : "track";
  if (audience === 0) return "report";
  return audience > 1 || country || platform ? "detail" : "audience";
}
