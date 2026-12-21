import type { PartnerAccount, PartnerTheme } from "@/lib/partner-account";

export const STUDIO_BACKGROUND = "/partners/studio-session.webp";

// The cabinet is dark only: light looks were dropped (16.12.2026).
export const appearancePresets = [
  { name: "Midnight Studio", theme: "dark", accentColor: "#7b61ff" },
  { name: "Deep Blue", theme: "dark", accentColor: "#3b82f6" },
  { name: "Analog", theme: "dark", accentColor: "#bb4933" },
  { name: "Emerald", theme: "dark", accentColor: "#10b981" }
] as const satisfies readonly { name: string; theme: PartnerTheme; accentColor: string }[];

export type CabinetAppearance = Pick<PartnerAccount, "logoUrl" | "coverUrl" | "accentColor" | "theme"> & {
  shade: number;
  blur: number;
  position: "top" | "center" | "bottom";
  glow: number;
};

export function cabinetDefaults({ logoUrl, coverUrl, accentColor }: PartnerAccount): CabinetAppearance {
  return { logoUrl, coverUrl, accentColor, theme: "dark", shade: 55, blur: 0, position: "center", glow: 100 };
}
