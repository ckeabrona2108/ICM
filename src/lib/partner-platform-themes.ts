import type { PartnerPlatformTheme } from "@/lib/partner-platform";

/**
 * Ready looks for a label's platform: the label picks one, its logo and colour go on top. Applied
 * to the artist cabinet (page background and glow; «Светлая» flips the whole cabinet to light)
 * and to the sign-in page.
 */
export interface PlatformThemeSpec {
  id: PartnerPlatformTheme;
  label: string;
  hint: string;
  light: boolean;
  /** Page background of the cabinet and the sign-in page. */
  background: string;
  /** The soft glow in the corner. */
  glow: string;
  /** Swatches for the picker. */
  swatches: [string, string, string];
}

export const PLATFORM_THEME_SPECS: Record<PartnerPlatformTheme, PlatformThemeSpec> = {
  night: {
    id: "night",
    label: "Ночь",
    hint: "Тёмная, спокойная — как у большинства музыкальных сервисов",
    light: false,
    background: "linear-gradient(180deg,#0e0f16 0%,#0b0c12 100%)",
    glow: "rgba(123,97,255,0.10)",
    swatches: ["#0e0f16", "#1b1d2a", "#7b61ff"]
  },
  light: {
    id: "light",
    label: "Светлая",
    hint: "Белый фон, тёмный текст",
    light: true,
    background: "#f4f5f9",
    glow: "rgba(123,97,255,0.06)",
    swatches: ["#ffffff", "#eceef4", "#161828"]
  },
  neon: {
    id: "neon",
    label: "Неон",
    hint: "Тёмная с яркой бирюзово-розовой подсветкой",
    light: false,
    background: "radial-gradient(1200px 600px at 100% -10%,rgba(0,229,255,0.10),transparent 60%),radial-gradient(900px 500px at -10% 110%,rgba(255,0,153,0.10),transparent 60%),#07070c",
    glow: "rgba(0,229,255,0.14)",
    swatches: ["#07070c", "#00e5ff", "#ff0099"]
  },
  minimal: {
    id: "minimal",
    label: "Минимал",
    hint: "Чистый чёрный, без подсветки",
    light: false,
    background: "#000000",
    glow: "rgba(255,255,255,0)",
    swatches: ["#000000", "#141414", "#ffffff"]
  },
  sunset: {
    id: "sunset",
    label: "Закат",
    hint: "Тёплая: тёмно-бордовый с оранжевым",
    light: false,
    background: "radial-gradient(1100px 600px at 90% -20%,rgba(255,122,61,0.16),transparent 60%),linear-gradient(180deg,#160b10 0%,#0d0709 100%)",
    glow: "rgba(255,122,61,0.14)",
    swatches: ["#160b10", "#ff7a3d", "#ffd2a8"]
  }
};

export const PLATFORM_THEME_LIST = Object.values(PLATFORM_THEME_SPECS);
