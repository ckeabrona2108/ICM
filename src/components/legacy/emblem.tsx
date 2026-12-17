"use client";

/**
 * LEGACY emblem: a frame shaped by rarity, a centre glyph, an optional badge ribbon (numeral or short word),
 * a small ICECREAMMUSIC brand mark, and locked / secret states. Pure SVG, ids scoped with useId so many
 * emblems can live on one page and survive a PNG export (the passport canvas draws them through
 * an <img> of the serialised SVG).
 */
import { useId, type ReactElement } from "react";
import { RARITY_STYLES } from "@/lib/legacy/rarity";
import type { Rarity } from "@/lib/legacy/types";
import { GLYPHS, type GlyphPaint } from "./emblem-glyphs";

export interface LegacyEmblemProps {
  /** "glyph" or "glyph:badge" from the catalog; "secret" for a hidden achievement. */
  icon: string;
  rarity: Rarity;
  locked?: boolean;
  size?: number;
  title?: string;
  /** Turn off the slow MYTHIC shimmer (reduced motion, exports). */
  still?: boolean;
  className?: string;
}

export function parseIcon(icon: string): { glyph: string; badge: string | null } {
  const index = icon.indexOf(":");
  if (index < 0) return { glyph: icon, badge: null };
  return { glyph: icon.slice(0, index), badge: icon.slice(index + 1) || null };
}

function polygon(sides: number, radius: number, rotation = -Math.PI / 2, cx = 50, cy = 50): string {
  return Array.from({ length: sides }, (_, index) => {
    const angle = rotation + (2 * Math.PI * index) / sides;
    return `${(cx + radius * Math.cos(angle)).toFixed(2)},${(cy + radius * Math.sin(angle)).toFixed(2)}`;
  }).join(" ");
}

function starPoints(points: number, outer: number, inner: number, cx = 50, cy = 50): string {
  return Array.from({ length: points * 2 }, (_, index) => {
    const angle = -Math.PI / 2 + (Math.PI * index) / points;
    const radius = index % 2 === 0 ? outer : inner;
    return `${(cx + radius * Math.cos(angle)).toFixed(2)},${(cy + radius * Math.sin(angle)).toFixed(2)}`;
  }).join(" ");
}

interface FrameIds {
  metal: string;
  face: string;
  glow: string;
  shimmer: string;
}

function Frame({ rarity, ids, ink, still }: { rarity: Rarity; ids: FrameIds; ink: string; still: boolean }): ReactElement {
  const metal = `url(#${ids.metal})`;
  const face = `url(#${ids.face})`;
  const line = { stroke: ink, strokeWidth: 1.4, strokeLinejoin: "round" as const };
  switch (rarity) {
    case "COMMON":
      return (
        <g>
          <circle cx="50" cy="50" r="44" fill={metal} {...line} />
          <circle cx="50" cy="50" r="37" fill={face} {...line} />
        </g>
      );
    case "UNCOMMON":
      return (
        <g>
          <polygon points={polygon(6, 46, -Math.PI / 2)} fill={metal} {...line} />
          <polygon points={polygon(6, 38.5, -Math.PI / 2)} fill={face} {...line} />
          {Array.from({ length: 6 }, (_, index) => {
            const angle = -Math.PI / 2 + (Math.PI / 3) * index;
            return <circle key={index} cx={50 + 42 * Math.cos(angle)} cy={50 + 42 * Math.sin(angle)} r="1.6" fill={ink} opacity="0.7" />;
          })}
        </g>
      );
    case "RARE":
      return (
        <g>
          <polygon points={polygon(8, 47, -Math.PI / 8)} fill={metal} {...line} />
          <polygon points={polygon(8, 41, -Math.PI / 8)} fill="none" stroke={ink} strokeWidth="0.8" opacity="0.5" />
          <circle cx="50" cy="50" r="36" fill={face} {...line} />
          <path d="M50 3 L53 9 L50 12 L47 9 Z M50 97 L53 91 L50 88 L47 91 Z" fill="#ffffff" opacity="0.8" />
        </g>
      );
    case "EPIC":
      return (
        <g>
          <polygon points={starPoints(8, 48, 40)} fill={metal} {...line} />
          <path d="M50 9 L84 20 V48 C84 68 70 83 50 91 C30 83 16 68 16 48 V20 Z" fill={face} {...line} />
          <path d="M50 15 L78 24 V48 C78 64 67 77 50 84" fill="none" stroke="#ffffff" strokeWidth="1" opacity="0.35" />
        </g>
      );
    case "LEGENDARY":
      return (
        <g>
          <polygon points={starPoints(16, 49, 41)} fill={metal} {...line} />
          <circle cx="50" cy="50" r="38" fill={metal} {...line} />
          <circle cx="50" cy="50" r="33" fill={face} {...line} />
          {Array.from({ length: 7 }, (_, index) => (
            <g key={index}>
              <ellipse cx={22 + index * 0.3} cy={70 - index * 6} rx="2.2" ry="4" transform={`rotate(${-40 + index * 9} ${22 + index * 0.3} ${70 - index * 6})`} fill={metal} stroke={ink} strokeWidth="0.7" />
              <ellipse cx={78 - index * 0.3} cy={70 - index * 6} rx="2.2" ry="4" transform={`rotate(${40 - index * 9} ${78 - index * 0.3} ${70 - index * 6})`} fill={metal} stroke={ink} strokeWidth="0.7" />
            </g>
          ))}
        </g>
      );
    case "MYTHIC":
    default:
      return (
        <g>
          <polygon points={starPoints(12, 49, 36)} fill={metal} {...line} opacity="0.9" />
          <polygon points={starPoints(6, 46, 30)} fill={`url(#${ids.shimmer})`} {...line} />
          <circle cx="50" cy="50" r="33" fill={metal} {...line} />
          <circle cx="50" cy="50" r="29" fill={face} {...line} />
          <circle cx="50" cy="50" r="31" fill="none" stroke="#ffffff" strokeWidth="0.8" strokeDasharray="2 3" opacity="0.6">
            {still ? null : <animateTransform attributeName="transform" type="rotate" from="0 50 50" to="360 50 50" dur="40s" repeatCount="indefinite" />}
          </circle>
        </g>
      );
  }
}

/** Glyph scale inside each frame, so the symbol never touches the border. */
const GLYPH_BOX: Record<Rarity, number> = {
  COMMON: 50,
  UNCOMMON: 48,
  RARE: 46,
  EPIC: 44,
  LEGENDARY: 42,
  MYTHIC: 38
};

export function LegacyEmblem({ icon, rarity, locked = false, size = 72, title, still = false, className }: LegacyEmblemProps): ReactElement {
  const raw = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const ids: FrameIds = { metal: `lm${raw}`, face: `lf${raw}`, glow: `lg${raw}`, shimmer: `ls${raw}` };
  const style = RARITY_STYLES[rarity];
  const { glyph, badge } = parseIcon(icon);
  const secret = glyph === "secret";
  const connect = glyph.startsWith("connect") && Object.hasOwn(GLYPHS, glyph);
  const dim = locked || secret;
  const [c1, c2, c3] = dim ? ["#3a3f4b", "#2a2e38", "#1d2029"] : style.colors;
  const ink = dim ? "#6b7280" : "#1b1530";
  const light = dim ? "#c0c6d0" : "#fffef5";
  const paint: GlyphPaint = connect ? {
    fill: `url(#lt${raw})`,
    accent: `url(#${ids.metal})`,
    ink: dim ? "#171922" : "#130f24",
    light
  } : {
    fill: dim ? "#4b5160" : "#f8f5ff",
    ink,
    accent: dim ? "#5a6070" : style.colors[0]
  };
  const draw = GLYPHS[secret ? "secret" : glyph] ?? GLYPHS.star;
  const box = connect ? (rarity === "LEGENDARY" ? 51 : 56) : GLYPH_BOX[rarity];
  const offset = 50 - box / 2;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      role="img"
      aria-label={(title ?? (secret ? "Секретное достижение" : style.label)) + (locked && !secret ? " · Не получено" : "")}
      className={className}
      style={{ overflow: "visible" }}
    >
      <defs>
        <linearGradient id={ids.metal} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={c1} />
          {connect && <>
            <stop offset="0.18" stopColor={c2} />
            <stop offset="0.31" stopColor={dim ? "#7a8291" : "#fffef5"} />
            <stop offset="0.42" stopColor={c1} />
          </>}
          <stop offset="0.55" stopColor={c2} />
          {connect && <>
            <stop offset="0.69" stopColor={c3} />
            <stop offset="0.83" stopColor={dim ? "#646876" : c1} />
          </>}
          <stop offset="1" stopColor={c3} />
        </linearGradient>
        {connect && <linearGradient id={`lt${raw}`} x1="0" y1="0" x2="0.35" y2="1">
          <stop stopColor={light} />
          <stop offset=".36" stopColor={dim ? "#8b93a4" : c1} />
          <stop offset=".48" stopColor={light} />
          <stop offset=".72" stopColor={dim ? "#596172" : c2} />
          <stop offset="1" stopColor={dim ? "#9ba3b7" : c1} />
        </linearGradient>}
        <radialGradient id={ids.face} cx="0.35" cy="0.3" r="0.85">
          <stop offset="0" stopColor={dim ? "#323642" : connect ? c3 : "#2b2350"} />
          {connect && <stop offset=".63" stopColor={dim ? "#20242e" : "#141127"} />}
          <stop offset="1" stopColor={dim ? "#191b22" : "#120d26"} />
        </radialGradient>
        <radialGradient id={ids.glow} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0.6" stopColor={style.glow} stopOpacity="0.55" />
          <stop offset="1" stopColor={style.glow} stopOpacity="0" />
        </radialGradient>
        <linearGradient id={ids.shimmer} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor={style.colors[0]} />
          <stop offset="0.5" stopColor={style.colors[1]} />
          <stop offset="1" stopColor={style.colors[2]} />
          {rarity === "MYTHIC" && !still && !dim ? (
            <animateTransform attributeName="gradientTransform" type="rotate" values="0 .5 .5;360 .5 .5" dur="14s" repeatCount="indefinite" />
          ) : null}
        </linearGradient>
      </defs>

      {!dim && (rarity === "LEGENDARY" || rarity === "MYTHIC" || rarity === "EPIC") ? <circle cx="50" cy="50" r="56" fill={`url(#${ids.glow})`} /> : null}

      <Frame rarity={rarity} ids={ids} ink={dim ? "#4b5160" : "#1b1530"} still={still || dim} />

      {connect && <g fill="none" stroke={`url(#lt${raw})`} strokeWidth=".95" opacity={dim ? .45 : .9}>
        {rarity === "COMMON" && <circle cx="50" cy="50" r="40.5" strokeDasharray="49 14.62" transform="rotate(10 50 50)" />}
        {rarity === "UNCOMMON" && <polygon points={polygon(6, 40)} />}
        {rarity === "RARE" && <circle cx="50" cy="50" r="38" strokeDasharray="2 4" />}
        {rarity === "EPIC" && <path d="M50 12L81 22V48Q81 73 50 87Q19 73 19 48V22Z M20 24L33 29L50 12L67 29L80 24M20 55L33 67L50 87L67 67L80 55" />}
        {rarity === "LEGENDARY" && <>
          <circle cx="50" cy="50" r="36" strokeWidth="1.6" />
          <circle cx="50" cy="50" r="39" strokeDasharray="1 3" strokeWidth="1.8" />
          <path d="M50 75L53 82L60 84L53 86L50 93L47 86L40 84L47 82Z" fill={`url(#${ids.metal})`} stroke={ink} />
        </>}
      </g>}

      <g transform={`translate(${offset} ${offset - (badge ? 3 : 0)}) scale(${box / 48})`} opacity={dim ? 0.75 : 1}>
        {draw(paint)}
      </g>

      {/* Brand accent: a tiny ice-cream cone at the top of every emblem. */}
      <g transform="translate(50 6)" opacity={dim ? 0.5 : 1}>
        <path d="M-3 1.5 L0 8 L3 1.5 Z" fill={dim ? "#5a6070" : "#f5b971"} stroke={ink} strokeWidth="0.6" strokeLinejoin="round" />
        <circle cx="0" cy="0.5" r="3" fill={dim ? "#6b7280" : "#ff8fd1"} stroke={ink} strokeWidth="0.6" />
      </g>

      {badge && !secret ? (
        <g transform="translate(50 78)">
          <path d="M-21 -6 H21 L17 0 L21 6 H-21 L-17 0 Z" fill={`url(#${ids.metal})`} stroke={ink} strokeWidth="0.9" strokeLinejoin="round" />
          <text
            x="0"
            y="2.6"
            textAnchor="middle"
            fontFamily="ui-sans-serif, system-ui, -apple-system, Segoe UI, sans-serif"
            fontWeight="800"
            fontSize={badge.length > 4 ? 6 : 7.5}
            fill={dim ? "#9ca3af" : "#1b1530"}
            letterSpacing="0.3"
          >
            {badge}
          </text>
        </g>
      ) : null}

      {locked && !secret ? (
        <g transform="translate(70 66) scale(0.5)">
          <circle cx="24" cy="26" r="20" fill="#11131a" stroke="#6b7280" strokeWidth="2" />
          <path d="M16 23V17A8 8 0 0 1 32 17V23" fill="none" stroke="#d7dce5" strokeWidth="3.7" />
          <rect x="12" y="21" width="24" height="18" rx="4" fill="#d7dce5" />
          <path d="M21 34L22.5 30A3.5 3.5 0 1 1 25.5 30L27 34Z" fill="#161925" />
        </g>
      ) : null}
    </svg>
  );
}

/* ------------------------------------------------------------------------------------------------- */
/* Career level emblems: 12 steps of growing complexity, shared shape for artists and partners with a
 * different accent (artists: ice pink, partners: studio teal).                                        */

const LEVEL_PALETTES: Array<[string, string, string]> = [
  ["#9aa4b2", "#6f7a89", "#4b5563"],
  ["#b7c4d4", "#8193a8", "#55657a"],
  ["#7ee3b8", "#3cbf8a", "#1f8a60"],
  ["#79d0ff", "#3aa0e6", "#1f6fb3"],
  ["#a5b4ff", "#7184f5", "#4553c9"],
  ["#c9a2ff", "#9b6cf2", "#6a3fc4"],
  ["#ff9ad5", "#e75fb0", "#b33d86"],
  ["#ffb38a", "#f2804f", "#c4552a"],
  ["#ffe08a", "#f5bd3a", "#c98d12"],
  ["#fff1b8", "#ffd45c", "#e0a515"],
  ["#ffd1f0", "#c69bff", "#7cc8ff"],
  ["#ffffff", "#ffd6f2", "#b9a8ff"]
];

export function LevelEmblem({
  level,
  ownerType = "ARTIST",
  size = 64,
  still = false,
  locked = false,
  className
}: {
  level: number;
  ownerType?: "ARTIST" | "PARTNER";
  size?: number;
  still?: boolean;
  locked?: boolean;
  className?: string;
}): ReactElement {
  const raw = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const step = Math.min(12, Math.max(1, Math.round(level)));
  const [c1, c2, c3] = locked ? ["#3a3f4b", "#2a2e38", "#1d2029"] : LEVEL_PALETTES[step - 1];
  const accent = locked ? "#5a6070" : ownerType === "PARTNER" ? "#ad99ff" : "#ff8fd1";
  const ink = locked ? "#4b5160" : "#1b1530";
  const metal = `url(#lv${raw})`;
  const sides = step <= 2 ? 0 : step <= 4 ? 6 : step <= 6 ? 8 : 0;
  const rays = step >= 7 ? 8 + (step - 7) * 2 : 0;

  return (
    <svg width={size} height={size} viewBox="0 0 100 100" role="img" aria-label={`Уровень ${step}`} className={className} style={{ overflow: "visible" }}>
      <defs>
        <linearGradient id={`lv${raw}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={c1} />
          <stop offset="0.55" stopColor={c2} />
          <stop offset="1" stopColor={c3} />
          {step === 12 && !still && !locked ? (
            <animateTransform attributeName="gradientTransform" type="rotate" values="0 .5 .5;360 .5 .5" dur="16s" repeatCount="indefinite" />
          ) : null}
        </linearGradient>
      </defs>
      {rays ? <polygon points={starPoints(rays, 49, 40)} fill={metal} stroke={ink} strokeWidth="1.2" strokeLinejoin="round" /> : null}
      {sides ? (
        <polygon points={polygon(sides, 46, sides === 8 ? -Math.PI / 8 : -Math.PI / 2)} fill={metal} stroke={ink} strokeWidth="1.4" strokeLinejoin="round" />
      ) : (
        <circle cx="50" cy="50" r={rays ? 39 : 44} fill={metal} stroke={ink} strokeWidth="1.4" />
      )}
      <circle cx="50" cy="50" r={rays ? 32 : 36} fill={locked ? "#191b22" : "#140f2b"} stroke={ink} strokeWidth="1.2" />
      {step >= 3 ? <circle cx="50" cy="50" r={rays ? 28.5 : 32.5} fill="none" stroke={accent} strokeWidth="0.9" opacity="0.6" /> : null}
      {step >= 9
        ? Array.from({ length: step - 8 }, (_, index) => {
            const angle = -Math.PI / 2 + ((index - (step - 9) / 2) * Math.PI) / 9;
            return <circle key={index} cx={50 + 36 * Math.cos(angle)} cy={50 + 36 * Math.sin(angle)} r="2.3" fill={accent} stroke={ink} strokeWidth="0.6" />;
          })
        : null}
      <text
        x="50"
        y="60"
        textAnchor="middle"
        fontFamily="ui-sans-serif, system-ui, -apple-system, Segoe UI, sans-serif"
        fontWeight="900"
        fontSize={step >= 10 ? 28 : 32}
        fill={locked ? "#6b7280" : "#ffffff"}
      >
        {step}
      </text>
      <g transform="translate(50 6)" opacity={locked ? 0.5 : 1}>
        <path d="M-3 1.5 L0 8 L3 1.5 Z" fill={locked ? "#5a6070" : "#f5b971"} stroke={ink} strokeWidth="0.6" strokeLinejoin="round" />
        <circle cx="0" cy="0.5" r="3" fill={accent} stroke={ink} strokeWidth="0.6" />
      </g>
    </svg>
  );
}
