import type { OwnerType } from "./types";

export const OWN_LABEL = {
  achievementIds: { ARTIST: "A121", PARTNER: "P061" },
  privilege: "CUSTOM_IMPRINT",
  metric: "catalog.confirmed_streams",
  defaultThreshold: 500_000
} as const;

export function ownLabelHref(owner: OwnerType): string {
  const page = owner === "ARTIST" ? "/dashboard/career" : "/dashboard/partner/legacy";
  return `${page}?achievement=${OWN_LABEL.achievementIds[owner]}`;
}

export function ownLabelDescription(threshold: number): string {
  const count = threshold.toLocaleString("ru-RU").replaceAll("\u00a0", " ");
  return `Достигни ${count} подтверждённых прослушиваний и получи возможность выпускать музыку под собственным названием лейбла`;
}
