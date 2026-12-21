/**
 * One button look for the public site (style of /main-v2):
 * a pill, no glow, a short press, and hover only where a mouse exists.
 *
 * primary – the main action (release, pay, send)
 * white   – the main action on a dark card or panel
 * outline – everything secondary
 */
export type CtaVariant = "primary" | "white" | "outline";
export type CtaSize = "sm" | "md" | "lg";

const BASE =
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full font-semibold " +
  "transition-[transform,background-color,border-color,color,opacity] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] " +
  "active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a78bfa]/60 " +
  "disabled:pointer-events-none disabled:opacity-45";

const SIZE: Record<CtaSize, string> = {
  sm: "h-9 px-4 text-[13.5px]",
  md: "h-11 px-5 text-[14.5px]",
  lg: "h-[52px] px-7 text-[15.5px]"
};

const VARIANT: Record<CtaVariant, string> = {
  primary: "bg-[#7b61ff] text-white [@media(hover:hover)]:hover:bg-[#6a4ff0]",
  white: "bg-white text-[#0a0b12] [@media(hover:hover)]:hover:bg-white/90",
  outline:
    "border border-white/[0.14] bg-white/[0.04] text-white [@media(hover:hover)]:hover:border-white/25 [@media(hover:hover)]:hover:bg-white/[0.08]"
};

export function ctaClass(variant: CtaVariant = "primary", size: CtaSize = "md", extra = "") {
  return `${BASE} ${SIZE[size]} ${VARIANT[variant]} ${extra}`.trim();
}
