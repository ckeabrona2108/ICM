/**
 * Central symbols of the ICECREAMMUSIC LEGACY emblems. Hand-drawn in a 48×48 box, one consistent style:
 * a light metal fill (the `fill` prop: gradient of the rarity), a dark engraved outline (`ink`), round
 * joins, at most a few shapes each. Static SVG only — no scripts, no external references.
 */
import type { ReactElement } from "react";

export interface GlyphPaint {
  fill: string;
  ink: string;
  accent: string;
  light?: string;
}

type Glyph = (paint: GlyphPaint) => ReactElement;

const S = (paint: GlyphPaint) => ({ fill: paint.fill, stroke: paint.ink, strokeWidth: 1.7, strokeLinejoin: "round" as const, strokeLinecap: "round" as const });
const L = (paint: GlyphPaint) => ({ fill: "none", stroke: paint.ink, strokeWidth: 1.7, strokeLinejoin: "round" as const, strokeLinecap: "round" as const });

const vinyl = (p: GlyphPaint, r = 15) => (
  <g>
    <circle cx="24" cy="24" r={r} {...S(p)} />
    <circle cx="24" cy="24" r={r - 4} {...L(p)} opacity="0.45" />
    <circle cx="24" cy="24" r={r - 7.5} {...L(p)} opacity="0.3" />
    <circle cx="24" cy="24" r="4.2" fill={p.accent} stroke={p.ink} strokeWidth="1.4" />
    <circle cx="24" cy="24" r="1.2" fill={p.ink} />
  </g>
);

const note = (p: GlyphPaint, x = 0, y = 0, scale = 1) => (
  <g transform={`translate(${x} ${y}) scale(${scale})`}>
    <path d="M27 11 L27 30" {...L(p)} strokeWidth={2.2} />
    <path d="M27 11 C31 13 34 15 34 19" {...L(p)} strokeWidth={2.2} />
    <ellipse cx="22.5" cy="31" rx="5" ry="3.8" transform="rotate(-18 22.5 31)" {...S(p)} />
  </g>
);

const star = (p: GlyphPaint, cx = 24, cy = 24, r = 14, fill?: string) => {
  const points = Array.from({ length: 10 }, (_, index) => {
    const angle = (Math.PI / 5) * index - Math.PI / 2;
    const radius = index % 2 === 0 ? r : r * 0.45;
    return `${(cx + radius * Math.cos(angle)).toFixed(2)},${(cy + radius * Math.sin(angle)).toFixed(2)}`;
  }).join(" ");
  return <polygon points={points} {...S(p)} fill={fill ?? p.fill} />;
};

export const GLYPHS: Record<string, Glyph> = {
  album: (p) => (
    <g>
      <rect x="9" y="10" width="22" height="28" rx="2.5" {...S(p)} />
      <path d="M13 15 h14 M13 19 h10" {...L(p)} opacity="0.5" />
      <circle cx="31" cy="27" r="9" {...S(p)} fill={p.accent} />
      <circle cx="31" cy="27" r="2.4" fill={p.ink} />
    </g>
  ),
  antenna: (p) => (
    <g>
      <path d="M24 22 L17 40 M24 22 L31 40 M19.5 34 h9" {...L(p)} strokeWidth={2} />
      <circle cx="24" cy="19" r="3.2" fill={p.accent} stroke={p.ink} strokeWidth="1.5" />
      <path d="M17 12 a10 10 0 0 0 0 14 M31 12 a10 10 0 0 1 0 14 M13 8 a16 16 0 0 0 0 22 M35 8 a16 16 0 0 1 0 22" {...L(p)} />
    </g>
  ),
  arrow: (p) => (
    <g>
      <rect x="9" y="30" width="6" height="9" rx="1.2" {...S(p)} />
      <rect x="18" y="25" width="6" height="14" rx="1.2" {...S(p)} />
      <rect x="27" y="20" width="6" height="19" rx="1.2" {...S(p)} />
      <path d="M10 22 L22 12 L28 16 L38 8" {...L(p)} strokeWidth={2.4} stroke={p.accent} />
      <path d="M32 8 h6 v6" {...L(p)} strokeWidth={2.4} stroke={p.accent} />
    </g>
  ),
  banknote: (p) => (
    <g>
      <rect x="6" y="14" width="36" height="20" rx="3" {...S(p)} />
      <circle cx="24" cy="24" r="5.5" fill={p.accent} stroke={p.ink} strokeWidth="1.4" />
      <path d="M11 19 v10 M37 19 v10" {...L(p)} opacity="0.5" />
      {note(p, 6, 6, 0.5)}
    </g>
  ),
  bars: (p) => (
    <g>
      <path d="M8 38 L12 30 H24 L28 38 Z" {...S(p)} />
      <path d="M20 38 L24 30 H36 L40 38 Z" {...S(p)} />
      <path d="M14 30 L18 22 H30 L34 30 Z" {...S(p)} fill={p.accent} />
      <path d="M22 26 h4" {...L(p)} />
    </g>
  ),
  bolt: (p) => <path d="M27 6 L13 27 H23 L20 42 L35 20 H25 Z" {...S(p)} fill={p.accent} />,
  book: (p) => (
    <g>
      <path d="M8 12 C14 10 20 11 24 14 C28 11 34 10 40 12 V37 C34 35 28 36 24 39 C20 36 14 35 8 37 Z" {...S(p)} />
      <path d="M24 14 V39" {...L(p)} />
      <path d="M12 18 h8 M12 22 h8 M28 18 h8 M28 22 h8" {...L(p)} opacity="0.5" />
      <path d="M8 37 C14 35 20 36 24 39 C28 36 34 35 40 37" {...L(p)} stroke={p.accent} strokeWidth={2.2} />
    </g>
  ),
  bridge: (p) => (
    <g>
      <path d="M5 30 H43" {...L(p)} strokeWidth={2.2} />
      <path d="M8 30 C14 14 34 14 40 30" {...L(p)} stroke={p.accent} strokeWidth={2.4} />
      <path d="M14 30 V22 M19 30 V18.5 M24 30 V17 M29 30 V18.5 M34 30 V22" {...L(p)} />
      <circle cx="9" cy="36" r="3" {...S(p)} />
      <circle cx="39" cy="36" r="3" {...S(p)} />
    </g>
  ),
  briefcase: (p) => (
    <g>
      <rect x="7" y="15" width="34" height="23" rx="3" {...S(p)} />
      <path d="M18 15 V11 h12 v4" {...L(p)} />
      <path d="M7 24 h34" {...L(p)} opacity="0.5" />
      <rect x="21" y="21" width="6" height="6" rx="1" fill={p.accent} stroke={p.ink} strokeWidth="1.3" />
    </g>
  ),
  cake: (p) => (
    <g>
      <rect x="9" y="24" width="30" height="14" rx="3" {...S(p)} />
      <path d="M9 29 C13 32 17 26 21 29 C25 32 29 26 33 29 C35 30.5 37 30 39 29" {...L(p)} stroke={p.accent} />
      <path d="M24 24 V15" {...L(p)} strokeWidth={2} />
      <path d="M24 9 C26 11 26 13 24 14 C22 13 22 11 24 9 Z" fill={p.accent} stroke={p.ink} strokeWidth="1.2" />
    </g>
  ),
  calendar: (p) => (
    <g>
      <rect x="8" y="11" width="32" height="28" rx="3.5" {...S(p)} />
      <path d="M8 19 h32" {...L(p)} />
      <path d="M16 8 v6 M32 8 v6" {...L(p)} strokeWidth={2.2} />
      <rect x="8" y="11" width="32" height="8" rx="3.5" fill={p.accent} opacity="0.7" />
    </g>
  ),
  card: (p) => (
    <g>
      <rect x="6" y="11" width="36" height="26" rx="3.5" {...S(p)} />
      <circle cx="17" cy="21" r="4.5" {...S(p)} fill={p.accent} />
      <path d="M10.5 32 C11.5 27 22.5 27 23.5 32" {...L(p)} />
      <path d="M28 19 h9 M28 24 h9 M28 29 h6" {...L(p)} opacity="0.6" />
    </g>
  ),
  chat: (p) => (
    <g>
      <path d="M8 12 H40 V31 H22 L14 38 V31 H8 Z" {...S(p)} />
      <path d="M15 24 L33 17 L28 30 L24 25 Z" fill={p.accent} stroke={p.ink} strokeWidth="1.3" strokeLinejoin="round" />
    </g>
  ),
  check: (p) => (
    <g>
      <circle cx="24" cy="24" r="15" {...S(p)} />
      <path d="M16 24.5 L22 30.5 L33 18" {...L(p)} stroke={p.accent} strokeWidth={4} />
      <path d="M16 24.5 L22 30.5 L33 18" {...L(p)} strokeWidth={1.2} />
    </g>
  ),
  clock: (p) => (
    <g>
      <circle cx="24" cy="25" r="15" {...S(p)} />
      <path d="M24 15 V25 L31 29" {...L(p)} strokeWidth={2.4} stroke={p.accent} />
      <path d="M20 7 h8" {...L(p)} strokeWidth={2.4} />
      <circle cx="24" cy="25" r="1.6" fill={p.ink} />
    </g>
  ),
  coin: (p) => (
    <g>
      <circle cx="24" cy="24" r="15" {...S(p)} />
      <circle cx="24" cy="24" r="11.5" {...L(p)} strokeDasharray="1.5 2.5" opacity="0.6" />
      {note(p, 1.5, 1, 0.95)}
    </g>
  ),
  coins: (p) => (
    <g>
      {[34, 28, 22, 16].map((y) => (
        <g key={y}>
          <ellipse cx="18" cy={y} rx="10" ry="3.6" {...S(p)} />
        </g>
      ))}
      {[34, 28, 22].map((y) => (
        <ellipse key={`b${y}`} cx="32" cy={y + 2} rx="8.5" ry="3.2" {...S(p)} fill={p.accent} />
      ))}
    </g>
  ),
  compass: (p) => (
    <g>
      <circle cx="24" cy="24" r="15" {...S(p)} />
      <path d="M24 11 L28 24 L24 37 L20 24 Z" fill={p.accent} stroke={p.ink} strokeWidth="1.4" strokeLinejoin="round" />
      <path d="M11 24 h4 M33 24 h4 M24 11 v0" {...L(p)} />
      <circle cx="24" cy="24" r="2" fill={p.ink} />
    </g>
  ),
  cone: (p) => (
    <g>
      <path d="M15 22 L24 43 L33 22 Z" {...S(p)} fill={p.accent} />
      <path d="M17.5 27 L30.5 27 M20 33 L28 33 M19 22 L27.5 38 M29 22 L20.5 38" {...L(p)} opacity="0.45" />
      <circle cx="24" cy="15" r="10" {...S(p)} />
      <circle cx="24" cy="15" r="6.5" {...L(p)} opacity="0.4" />
      <circle cx="24" cy="15" r="2.2" fill={p.ink} />
    </g>
  ),
  imprint: (p) => (
    <g>
      <g transform="translate(0 5)">{vinyl(p, 18)}</g>
      <path d="M11 5 18 10 24 1 30 10 37 5 34 16H14Z" {...S(p)} />
      <path d="M14 19H34" {...L(p)} strokeWidth="2.4" />
      <path d="m24 7 2 3-2 3-2-3Z" fill={p.ink} />
      <path d="M3 13v6M0 16h6M44 21v6M41 24h6" stroke={p.fill} strokeWidth="1.5" />
    </g>
  ),
  imprintStudio: (p) => (
    <g>
      {GLYPHS.imprint(p)}
      <path d="M1 30 Q1 40 14 46 M47 30 Q47 40 34 46" {...L(p)} stroke={p.fill} strokeWidth="2" />
      <path d="M0 33 7 37 4 41Z M48 33 41 37 44 41Z" fill={p.fill} />
    </g>
  ),
  // Partner Connect. The metal and enamel paints are local to the parent SVG.
  connectPort: (p) => (
    <g>
      <path d="M17 5H10L3 12V36L10 43H17V36H12L10 34V14L12 12H17Z M31 5H38L45 12V36L38 43H31V36H36L38 34V14L36 12H31Z" {...S(p)} />
      <path d="M4 13L11 6H16M32 6H37L44 13" fill="none" stroke={p.light} strokeWidth="1.5" />
      <path d="M4 17H9M4 31H9M39 17H44M39 31H44" {...L(p)} strokeWidth="1.2" />
      <circle cx="24" cy="24" r="13.8" {...S(p)} fill={p.accent} />
      <circle cx="24" cy="24" r="10.6" fill={p.ink} />
      <path d="M13 21A11.5 11.5 0 0 1 32 16" stroke={p.light} strokeWidth="1.3" fill="none" />
      <path d="M26 6L15 26H23L21 42L34 21H26L30 6Z" {...S(p)} fill={p.light} />
      <path d="M25 25L21 42L34 21Z" fill={p.accent} />
      <path d="M2 24H11M37 24H46" stroke={p.light} strokeWidth="2.5" strokeLinecap="round" />
    </g>
  ),
  connectDoor: (p) => (
    <g>
      <path d="M13 34H35L46 42H3Z" fill={p.accent} opacity=".55" />
      <path d="M9 38V6H38V38H33V11H14V38Z" {...S(p)} />
      <path d="M14 11H33V36H14Z" fill={p.accent} />
      <path d="M22 35H33L42 41H23Z" fill={p.light} opacity=".8" />
      <path d="M33 11L24 36H16Z" fill={p.light} opacity=".36" />
      <path d="M10 6L23 11V44L10 38Z" {...S(p)} />
      <path d="M13 11L20 14V25L13 22Z" {...S(p)} fill={p.ink} strokeWidth="1" />
      <path d="M14 12L19 14L14 19Z" fill={p.accent} />
      <circle cx="19" cy="29" r="1.8" fill={p.ink} />
      <path d="M30 25V17L42 13V22" {...L(p)} strokeWidth="4.3" />
      <path d="M30 25V17L42 13V22" {...L(p)} stroke={p.light} strokeWidth="2.3" />
      <path d="M30 18L42 14" stroke={p.light} strokeWidth="3" />
      <ellipse cx="27.5" cy="26.5" rx="4" ry="3" transform="rotate(-20 27.5 26.5)" {...S(p)} fill={p.light} strokeWidth="1.1" />
      <ellipse cx="39.5" cy="23" rx="4" ry="3" transform="rotate(-20 39.5 23)" {...S(p)} fill={p.light} strokeWidth="1.1" />
    </g>
  ),
  connectNodes: (p) => (
    <g>
      <path d="M6 17A20 20 0 0 1 42 17M6 31A20 20 0 0 0 42 31" {...L(p)} stroke={p.fill} strokeWidth="2" />
      <path d="M11 17A15 15 0 0 1 37 17M11 31A15 15 0 0 0 37 31" {...L(p)} stroke={p.accent} strokeDasharray="2 4" />
      <path d="M9 24H15L18 17L22 34L26 12L30 30L33 24H39" {...L(p)} strokeWidth="6" />
      <path d="M9 24H15L18 17L22 34L26 12L30 30L33 24H39" {...L(p)} stroke={p.light} strokeWidth="2.9" />
      {[7, 41].map((x) => (
        <g key={x}>
          <circle cx={x} cy="24" r="7.5" {...S(p)} />
          <circle cx={x} cy="24" r="4.5" {...S(p)} fill={p.accent} strokeWidth="1.2" />
          <circle cx={x - 1} cy="23" r="1.9" fill={p.light} />
        </g>
      ))}
    </g>
  ),
  connectHandshake: (p) => (
    <g>
      <path d="M4 16A21 21 0 0 1 22 4M44 16A21 21 0 0 0 26 4M12 38Q24 49 36 38" {...L(p)} stroke={p.accent} strokeWidth="2.2" />
      <path d="M24 1L25.5 6L30 8L25.5 10L24 15L22.5 10L18 8L22.5 6Z" fill={p.light} />
      <path d="M8 18L15 14L22 15L37 27L34 32L29 37L24 39L10 30Z" {...S(p)} />
      <path d="M38 16L29 13Q26 12 23 14L16 21Q19 27 26 21L36 30L42 24Z" {...S(p)} fill={p.accent} />
      <path d="M26 21Q20 26 17 21L24 15L28 14" {...L(p)} stroke={p.light} strokeWidth="1.3" />
      <path d="M25 34L29 37M28 30L33 34M31 27L36 31" {...L(p)} />
      <path d="M1 17L8 13L16 27L9 32Z M47 17L40 13L32 27L39 32Z" {...S(p)} fill={p.accent} />
      <path d="M11 28L5 17M37 28L43 17" stroke={p.light} strokeWidth="2" />
      <path d="M12 31L15 28Q18 26 19 30Q22 29 22 33Q26 33 24 36L21 39L17 37L14 35Z" {...S(p)} fill={p.accent} />
      <path d="M15 34L19 30M18 37L22 33" {...L(p)} strokeWidth="1.2" />
    </g>
  ),
  connectStudio: (p) => (
    <g>
      <path d="M24 0L42 8L47 28L24 48L1 28L6 8Z" {...S(p)} fill={p.accent} />
      <path d="M6 8L24 0L16 9L1 28ZM32 9L42 8L47 28ZM9 34L21 35L24 48Z" fill={p.light} opacity=".6" />
      <path d="M6 8L16 9L24 0L32 9L42 8M1 28L9 34L24 48L39 34L47 28" {...L(p)} strokeWidth=".8" stroke={p.light} />
      <rect x="11" y="9" width="26" height="19" rx="2.3" {...S(p)} />
      <rect x="13" y="11" width="22" height="14" rx="1" fill={p.ink} />
      <path d="M15 18H18L20 15L23 22L26 13L29 20L31 18H33" {...L(p)} stroke={p.light} strokeWidth="1.6" />
      {[3, 35].map((x) => (
        <g key={x}>
          <rect x={x} y="14" width="10" height="16" rx="1.7" {...S(p)} />
          <circle cx={x + 5} cy="18" r="1.6" fill={p.ink} />
          <circle cx={x + 5} cy="24.8" r="3.6" fill={p.ink} />
          <circle cx={x + 5} cy="24.8" r="1.4" fill={p.accent} />
        </g>
      ))}
      <path d="M12 28H36L41 35H7Z" {...S(p)} />
      <path d="M14 30L12 33M19 30L18 33M24 30V33M29 30L30 33M34 30L36 33" {...L(p)} />
      <path d="M17 37H31L24 44Z" fill={p.ink} />
      <path d="M20 38H28L24 41Z" fill={p.light} />
    </g>
  ),
  connectBridge: (p) => (
    <g>
      <path d="M9 11Q23 -5 39 11M14 13Q24 3 34 13" {...L(p)} stroke={p.accent} strokeWidth="1.5" />
      <path d="M24 0L26 6L31 8L26 10L24 16L22 10L17 8L22 6Z" {...S(p)} fill={p.light} strokeWidth="1" />
      <path d="M11 26L15 24L18 26L20 20L23 30L26 17L29 26L32 23L37 25" {...L(p)} stroke={p.light} strokeWidth="2.2" />
      <path d="M5 31H43L41 39H36C34 31 14 31 12 39H7Z" {...S(p)} />
      <path d="M6 30Q24 38 42 30" {...L(p)} stroke={p.accent} strokeWidth="2.8" />
      <path d="M14 28V32M19 30V33M29 30V33M34 28V32" {...L(p)} stroke={p.fill} strokeWidth="1.5" />
      <path d="M1 19V22A7 7 0 0 0 15 22V19M8 29V32" {...L(p)} stroke={p.light} strokeWidth="2.4" />
      <rect x="3.4" y="11" width="9.2" height="15" rx="4.6" {...S(p)} strokeWidth="1.1" />
      <path d="M4 16H8M4 19H8M4 22H8" {...L(p)} strokeWidth="1.2" />
      <circle cx="39" cy="20" r="9.6" {...S(p)} strokeWidth="1.3" />
      <circle cx="39" cy="20" r="7.6" fill={p.ink} />
      <path d="M33 20A6 6 0 0 1 39 14M45 20A6 6 0 0 1 39 26" {...L(p)} stroke={p.fill} strokeWidth="1.2" />
      <circle cx="39" cy="20" r="3.3" fill={p.accent} />
      <circle cx="39" cy="20" r="1.1" fill={p.ink} />
      <path d="M14 40Q24 43 34 40M19 44L24 45L29 44" {...L(p)} stroke={p.light} strokeWidth="1.4" />
    </g>
  ),
  crown: (p) => (
    <g>
      <path d="M8 35 L10 15 L18 24 L24 11 L30 24 L38 15 L40 35 Z" {...S(p)} />
      <path d="M8 35 h32" {...L(p)} stroke={p.accent} strokeWidth={3} />
      <circle cx="24" cy="11" r="2.6" fill={p.accent} stroke={p.ink} strokeWidth="1.2" />
      <circle cx="10" cy="15" r="2" fill={p.accent} stroke={p.ink} strokeWidth="1.1" />
      <circle cx="38" cy="15" r="2" fill={p.accent} stroke={p.ink} strokeWidth="1.1" />
    </g>
  ),
  curtain: (p) => (
    <g>
      <path d="M6 9 H42" {...L(p)} strokeWidth={2.4} />
      <path d="M8 9 C8 22 12 32 19 38 L8 38 Z" {...S(p)} fill={p.accent} />
      <path d="M40 9 C40 22 36 32 29 38 L40 38 Z" {...S(p)} fill={p.accent} />
      <rect x="19" y="28" width="10" height="7" rx="1.5" {...S(p)} />
      <path d="M21 31 h6" {...L(p)} />
    </g>
  ),
  desk: (p) => (
    <g>
      <rect x="6" y="20" width="36" height="7" rx="1.5" {...S(p)} />
      <path d="M10 27 V39 M38 27 V39" {...L(p)} strokeWidth={2.2} />
      <path d="M12 23.5 h2 M17 23.5 h2 M22 23.5 h2 M27 23.5 h2 M32 23.5 h2" {...L(p)} stroke={p.accent} />
      <rect x="15" y="9" width="18" height="11" rx="1.5" {...S(p)} />
      <path d="M18 16 L21 13 L24 15 L27 12 L30 14" {...L(p)} stroke={p.accent} />
    </g>
  ),
  disc: (p) => (
    <g>
      <circle cx="24" cy="24" r="15" {...S(p)} />
      <path d="M24 9 A15 15 0 0 1 39 24" {...L(p)} stroke={p.accent} strokeWidth={3} opacity="0.8" />
      <circle cx="24" cy="24" r="5" fill="none" stroke={p.ink} strokeWidth="1.5" />
    </g>
  ),
  door: (p) => (
    <g>
      <path d="M12 40 V8 H32 V40" {...L(p)} strokeWidth={2} />
      <path d="M12 8 L26 12 V43 L12 40 Z" {...S(p)} />
      <circle cx="22.5" cy="27" r="1.4" fill={p.ink} />
      <path d="M32 14 L40 10 M32 22 L42 21 M32 30 L40 33" {...L(p)} stroke={p.accent} strokeWidth={2} />
    </g>
  ),
  drop: (p) => (
    <g>
      <path d="M24 6 C31 16 36 22 36 29 A12 12 0 0 1 12 29 C12 22 17 16 24 6 Z" {...S(p)} />
      <path d="M18 29 a6 6 0 0 0 6 6" {...L(p)} stroke={p.accent} strokeWidth={2.4} />
    </g>
  ),
  ear: (p) => (
    <g>
      <path d="M16 20 C16 11 32 9 33 20 C33.5 26 27 27 27 33 C27 38 20 40 18 35" {...S(p)} />
      <path d="M21 21 C21 16 28 16 28 21 C28 24 24 24 24 27" {...L(p)} />
      <path d="M38 16 a8 8 0 0 1 0 10 M42 13 a12 12 0 0 1 0 16" {...L(p)} stroke={p.accent} strokeWidth={2} />
    </g>
  ),
  eye: (p) => (
    <g>
      <path d="M5 24 C12 13 36 13 43 24 C36 35 12 35 5 24 Z" {...S(p)} />
      <circle cx="24" cy="24" r="7" fill={p.accent} stroke={p.ink} strokeWidth="1.5" />
      <circle cx="24" cy="24" r="2.8" fill={p.ink} />
      <circle cx="26.5" cy="21.5" r="1.2" fill="#fff" />
    </g>
  ),
  factory: (p) => (
    <g>
      <path d="M6 39 V24 L15 18 V24 L24 18 V24 L33 18 V39 Z" {...S(p)} />
      <rect x="34" y="10" width="7" height="29" rx="1" {...S(p)} />
      <circle cx="16" cy="32" r="3" fill={p.accent} stroke={p.ink} strokeWidth="1.2" />
      <circle cx="26" cy="32" r="3" fill={p.accent} stroke={p.ink} strokeWidth="1.2" />
      {note(p, 18, -9, 0.55)}
    </g>
  ),
  film: (p) => (
    <g>
      <rect x="9" y="8" width="30" height="32" rx="2.5" {...S(p)} />
      {[12, 18, 24, 30, 36].map((y) => (
        <g key={y}>
          <rect x="11" y={y - 1.5} width="3" height="3" rx="0.6" fill={p.ink} />
          <rect x="34" y={y - 1.5} width="3" height="3" rx="0.6" fill={p.ink} />
        </g>
      ))}
      <path d="M17 24 h2 l2 -5 l2 10 l2 -8 l2 6 l2 -3 h2" {...L(p)} stroke={p.accent} strokeWidth={2} />
    </g>
  ),
  flame: (p) => (
    <g>
      <path d="M24 5 C28 13 37 17 36 28 C35.5 36 30 41 24 41 C17 41 12 36 12 29 C12 22 17 19 18 13 C21 17 21 20 22 22 C24 16 25 11 24 5 Z" {...S(p)} fill={p.accent} />
      <path d="M24 41 C20 41 18 37 19 33 C20 30 23 29 23 26 C26 29 29 31 29 35 C29 38.5 27 41 24 41 Z" {...S(p)} />
    </g>
  ),
  flask: (p) => (
    <g>
      <path d="M19 7 H29 M20.5 7 V18 L10 37 C9 39 10.5 41 12.5 41 H35.5 C37.5 41 39 39 38 37 L27.5 18 V7" {...S(p)} />
      <path d="M13 33 C17 29 20 37 24 33 C28 29 31 37 35 33" {...L(p)} stroke={p.accent} strokeWidth={2.2} />
    </g>
  ),
  gallery: (p) => (
    <g>
      <rect x="7" y="9" width="34" height="30" rx="2.5" {...S(p)} />
      <rect x="11" y="13" width="26" height="22" rx="1.5" {...L(p)} opacity="0.5" />
      <circle cx="24" cy="24" r="7" fill={p.accent} stroke={p.ink} strokeWidth="1.4" />
      <circle cx="24" cy="24" r="1.8" fill={p.ink} />
    </g>
  ),
  gear: (p) => {
    const teeth = Array.from({ length: 8 }, (_, index) => {
      const angle = (Math.PI / 4) * index;
      const x = 24 + 15 * Math.cos(angle);
      const y = 24 + 15 * Math.sin(angle);
      return <rect key={index} x={x - 3} y={y - 3} width="6" height="6" rx="1.2" transform={`rotate(${(angle * 180) / Math.PI} ${x} ${y})`} {...S(p)} />;
    });
    return (
      <g>
        {teeth}
        <circle cx="24" cy="24" r="12.5" {...S(p)} />
        <circle cx="24" cy="24" r="5" fill={p.accent} stroke={p.ink} strokeWidth="1.4" />
      </g>
    );
  },
  ghost: (p) => (
    <g>
      <path d="M12 40 V21 A12 12 0 0 1 36 21 V40 L32 36.5 L28 40 L24 36.5 L20 40 L16 36.5 Z" {...S(p)} />
      <circle cx="19.5" cy="22" r="2" fill={p.ink} />
      <circle cx="28.5" cy="22" r="2" fill={p.ink} />
      <path d="M9 20 C9 10 39 10 39 20" {...L(p)} stroke={p.accent} strokeWidth={2.2} />
      <rect x="6.5" y="19" width="5" height="8" rx="2" fill={p.accent} stroke={p.ink} strokeWidth="1.2" />
      <rect x="36.5" y="19" width="5" height="8" rx="2" fill={p.accent} stroke={p.ink} strokeWidth="1.2" />
    </g>
  ),
  globe: (p) => (
    <g>
      <circle cx="24" cy="24" r="13" {...S(p)} />
      <path d="M11 24 h26 M24 11 C18 17 18 31 24 37 C30 31 30 17 24 11" {...L(p)} opacity="0.6" />
      <ellipse cx="24" cy="24" rx="20" ry="7" transform="rotate(-22 24 24)" {...L(p)} stroke={p.accent} strokeWidth={2} />
      <circle cx="42" cy="17" r="2.2" fill={p.accent} stroke={p.ink} strokeWidth="1" />
    </g>
  ),
  hands: (p) => (
    <g>
      <path d="M5 22 L13 17 L22 21 L29 17 L43 22 L37 31 L27 35 L19 31 L11 29 Z" {...S(p)} />
      <path d="M22 21 L17 26 C19 28 22 27 25 24 L29 27 M19 31 L25 29 M23 33.5 L28 31" {...L(p)} />
      <path d="M4 12 C10 9 14 15 20 12 C26 9 30 15 36 12 C40 10 42 11 44 12" {...L(p)} stroke={p.accent} strokeWidth={2} />
    </g>
  ),
  heart: (p) => (
    <g>
      <path d="M24 39 C10 30 6 22 8 16 C10 10 18 8 24 15 C30 8 38 10 40 16 C42 22 38 30 24 39 Z" {...S(p)} />
      <path d="M14 15 L18 19 M30 13 L28 20 L33 22" {...L(p)} opacity="0.4" />
      {note(p, 1, 0, 0.62)}
    </g>
  ),
  hourglass: (p) => (
    <g>
      <path d="M12 7 H36 M12 41 H36" {...L(p)} strokeWidth={2.6} />
      <path d="M14 7 C14 17 22 20 22 24 C22 28 14 31 14 41 H34 C34 31 26 28 26 24 C26 20 34 17 34 7 Z" {...S(p)} />
      <path d="M17 39 C19 34 29 34 31 39 Z M19 13 H29 C27 17 25 18 24 21 C23 18 21 17 19 13 Z" fill={p.accent} />
    </g>
  ),
  inbox: (p) => (
    <g>
      <path d="M7 26 L13 11 H35 L41 26 V37 H7 Z" {...S(p)} />
      <path d="M7 26 H17 L19 30 H29 L31 26 H41" {...L(p)} />
      {note(p, 0, -6, 0.62)}
    </g>
  ),
  infinity: (p) => (
    <g>
      <path d="M24 24 C19 16 9 16 9 24 C9 32 19 32 24 24 C29 16 39 16 39 24 C39 32 29 32 24 24 Z" {...L(p)} strokeWidth={5.5} stroke={p.ink} />
      <path d="M24 24 C19 16 9 16 9 24 C9 32 19 32 24 24 C29 16 39 16 39 24 C39 32 29 32 24 24 Z" {...L(p)} strokeWidth={3} stroke={p.accent} />
      <circle cx="9" cy="24" r="1.5" fill={p.ink} />
      <circle cx="39" cy="24" r="1.5" fill={p.ink} />
    </g>
  ),
  key: (p) => (
    <g>
      <circle cx="15" cy="24" r="8.5" {...S(p)} />
      <circle cx="15" cy="24" r="3" fill={p.accent} stroke={p.ink} strokeWidth="1.3" />
      <path d="M23.5 24 H41 M35 24 V30 M39 24 V29" {...L(p)} strokeWidth={2.6} />
    </g>
  ),
  laurel: (p) => (
    <g>
      {Array.from({ length: 6 }, (_, index) => {
        const y = 36 - index * 4.6;
        return (
          <g key={index}>
            <ellipse cx={13 - index * 0.2 + (index > 3 ? 1.5 : 0)} cy={y} rx="2.6" ry="4.6" transform={`rotate(${-35 + index * 6} 13 ${y})`} {...S(p)} />
            <ellipse cx={35 + index * 0.2 - (index > 3 ? 1.5 : 0)} cy={y} rx="2.6" ry="4.6" transform={`rotate(${35 - index * 6} 35 ${y})`} {...S(p)} />
          </g>
        );
      })}
      <path d="M16 41 C20 38 28 38 32 41" {...L(p)} stroke={p.accent} strokeWidth={2.2} />
    </g>
  ),
  link: (p) => (
    <g>
      <rect x="6" y="18" width="20" height="12" rx="6" {...L(p)} strokeWidth={3.2} transform="rotate(-30 16 24)" />
      <rect x="22" y="18" width="20" height="12" rx="6" {...L(p)} strokeWidth={3.2} stroke={p.accent} transform="rotate(-30 32 24)" />
    </g>
  ),
  magnet: (p) => (
    <g>
      <path d="M10 10 V24 A14 14 0 0 0 38 24 V10 H30 V24 A6 6 0 0 1 18 24 V10 Z" {...S(p)} />
      <path d="M10 10 H18 V15 H10 Z M30 10 H38 V15 H30 Z" fill={p.accent} stroke={p.ink} strokeWidth="1.3" />
      <path d="M8 5 l2 2 M24 3 v3 M40 5 l-2 2" {...L(p)} stroke={p.accent} />
    </g>
  ),
  megaphone: (p) => (
    <g>
      <path d="M8 20 H15 L34 10 V38 L15 28 H8 Z" {...S(p)} />
      <path d="M12 28 L15 39 H20 L18 29" {...S(p)} />
      <path d="M38 18 a6 6 0 0 1 0 12" {...L(p)} stroke={p.accent} strokeWidth={2.2} />
    </g>
  ),
  metronome: (p) => (
    <g>
      <path d="M17 7 H31 L38 41 H10 Z" {...S(p)} />
      <path d="M24 34 L33 11" {...L(p)} stroke={p.accent} strokeWidth={2.6} />
      <rect x="27.5" y="17" width="5" height="4" rx="1" transform="rotate(22 30 19)" fill={p.accent} stroke={p.ink} strokeWidth="1.1" />
      <path d="M13 34 H35" {...L(p)} />
    </g>
  ),
  mic: (p) => (
    <g>
      <rect x="17" y="5" width="14" height="22" rx="7" {...S(p)} />
      <path d="M17.5 13 h13 M17.5 17 h13 M17.5 21 h13" {...L(p)} opacity="0.45" />
      <path d="M12 21 C12 33 36 33 36 21 M24 32 V40 M17 41 H31" {...L(p)} strokeWidth={2.2} />
      <circle cx="35" cy="8" r="2.8" fill={p.accent} stroke={p.ink} strokeWidth="1.1" />
    </g>
  ),
  monument: (p) => (
    <g>
      <path d="M18 40 L20 13 L24 6 L28 13 L30 40 Z" {...S(p)} />
      <rect x="11" y="38" width="26" height="5" rx="1.2" {...S(p)} />
      <rect x="14" y="34" width="20" height="4" rx="1" {...S(p)} />
      <circle cx="24" cy="21" r="3.6" fill={p.accent} stroke={p.ink} strokeWidth="1.2" />
    </g>
  ),
  moon: (p) => (
    <g>
      <path d="M30 6 A16 16 0 1 0 42 30 A13 13 0 1 1 30 6 Z" {...S(p)} />
      {star(p, 36, 12, 4, p.accent)}
      {star(p, 41, 22, 2.6, p.accent)}
      <rect x="15" y="19" width="7" height="11" rx="3.5" fill={p.accent} stroke={p.ink} strokeWidth="1.2" />
      <path d="M13 27 C13 33 24 33 24 27 M18.5 32 V36" {...L(p)} />
    </g>
  ),
  note: (p) => note(p, -1, 2, 1.05),
  ocean: (p) => (
    <g>
      <path d="M5 30 C10 25 15 35 20 30 C25 25 30 35 35 30 C38 27 41 28 43 30 V40 H5 Z" {...S(p)} />
      <path d="M5 36 C10 32 15 39 20 36 C25 32 30 39 35 36 C38 34 41 35 43 36" {...L(p)} opacity="0.5" />
      {note(p, 6, -8, 0.75)}
    </g>
  ),
  page: (p) => (
    <g>
      <path d="M11 6 H30 L38 14 V42 H11 Z" {...S(p)} />
      <path d="M30 6 V14 H38" {...L(p)} />
      <path d="M16 20 h16 M16 25 h16 M16 30 h11" {...L(p)} opacity="0.55" />
      <path d="M16 35 h12" {...L(p)} stroke={p.accent} strokeWidth={3} />
    </g>
  ),
  people: (p) => (
    <g>
      <circle cx="14" cy="19" r="4.5" {...S(p)} />
      <circle cx="34" cy="19" r="4.5" {...S(p)} />
      <path d="M6 36 C6 28 22 28 22 36 M26 36 C26 28 42 28 42 36" {...S(p)} />
      <circle cx="24" cy="16" r="5.5" fill={p.accent} stroke={p.ink} strokeWidth="1.5" />
      <path d="M14 39 C14 28 34 28 34 39 Z" {...S(p)} fill={p.accent} />
    </g>
  ),
  phoenix: (p) => (
    <g>
      <ellipse cx="24" cy="39" rx="15" ry="4" {...S(p)} />
      <ellipse cx="24" cy="39" rx="4" ry="1.2" fill={p.ink} />
      <path d="M24 34 C21 29 22 23 24 19 C26 23 27 29 24 34 Z" {...S(p)} fill={p.accent} />
      <path d="M23 22 C16 20 9 14 6 6 C12 10 17 11 21 13 C16 9 15 6 15 3 C19 8 22 12 24 17" {...S(p)} fill={p.accent} />
      <path d="M25 22 C32 20 39 14 42 6 C36 10 31 11 27 13 C32 9 33 6 33 3 C29 8 26 12 24 17" {...S(p)} fill={p.accent} />
      <circle cx="24" cy="16" r="2.4" {...S(p)} />
    </g>
  ),
  pin: (p) => (
    <g>
      <path d="M24 43 C16 32 11 26 11 19 A13 13 0 0 1 37 19 C37 26 32 32 24 43 Z" {...S(p)} />
      <circle cx="24" cy="19" r="7" fill={p.accent} stroke={p.ink} strokeWidth="1.4" />
      {note(p, 8.6, 6.5, 0.48)}
    </g>
  ),
  plane: (p) => (
    <g>
      <path d="M5 23 L43 8 L33 40 L22 29 Z" {...S(p)} />
      <path d="M22 29 L43 8 M22 29 L20 38 L26 33" {...L(p)} />
      <path d="M5 23 L22 29 L43 8 Z" fill={p.accent} opacity="0.45" />
    </g>
  ),
  playlist: (p) => (
    <g>
      <path d="M8 12 h22 M8 19 h22 M8 33 h14" {...L(p)} strokeWidth={2.6} />
      <rect x="6" y="23" width="28" height="6" rx="3" fill={p.accent} stroke={p.ink} strokeWidth="1.4" />
      {note(p, 12, 6, 0.75)}
    </g>
  ),
  rocket: (p) => (
    <g>
      <path d="M24 5 C32 11 33 22 30 31 H18 C15 22 16 11 24 5 Z" {...S(p)} />
      <circle cx="24" cy="17" r="3.6" fill={p.accent} stroke={p.ink} strokeWidth="1.3" />
      <path d="M18 24 L11 31 L17 32 M30 24 L37 31 L31 32" {...S(p)} />
      <path d="M20 35 C18 37 22 39 20 42 M24 35 C22 38 26 40 24 44 M28 35 C26 37 30 39 28 42" {...L(p)} stroke={p.accent} strokeWidth={2} />
    </g>
  ),
  seal: (p) => (
    <g>
      <path d="M24 6 C28 8 32 6 34 10 C38 12 37 16 40 19 C41 23 38 26 40 30 C38 34 34 34 32 38 C28 40 26 37 24 41 C20 40 18 37 14 38 C12 34 8 34 8 30 C10 26 7 23 8 19 C11 16 10 12 14 10 C16 6 20 8 24 6 Z" {...S(p)} fill={p.accent} />
      <circle cx="24" cy="24" r="9" {...S(p)} />
      {note(p, 7.5, 7.5, 0.68)}
    </g>
  ),
  shield: (p) => (
    <g>
      <path d="M24 5 L39 10 V23 C39 32 32 39 24 43 C16 39 9 32 9 23 V10 Z" {...S(p)} />
      <path d="M24 9 L35 13 V23 C35 30 30 35 24 38" {...L(p)} opacity="0.4" />
      <path d="M17 24 L22 29 L31 19" {...L(p)} stroke={p.accent} strokeWidth={3.4} />
    </g>
  ),
  signal: (p) => (
    <g>
      <rect x="22" y="22" width="4" height="19" rx="1" {...S(p)} />
      <circle cx="24" cy="18" r="4" fill={p.accent} stroke={p.ink} strokeWidth="1.4" />
      <path d="M16 11 a11 11 0 0 0 0 14 M32 11 a11 11 0 0 1 0 14 M11 6 a18 18 0 0 0 0 24 M37 6 a18 18 0 0 1 0 24" {...L(p)} />
    </g>
  ),
  spark: (p) => (
    <g>
      <path d="M24 5 C25 16 28 20 39 22 C28 24 25 28 24 39 C23 28 20 24 9 22 C20 20 23 16 24 5 Z" {...S(p)} fill={p.accent} />
      <path d="M36 32 C36.5 36 38 37.5 42 38 C38 38.5 36.5 40 36 44 C35.5 40 34 38.5 30 38 C34 37.5 35.5 36 36 32 Z" {...S(p)} />
      <path d="M6 40 h4 l2 -4 l2 8 l2 -4 h4" {...L(p)} />
    </g>
  ),
  spotlight: (p) => (
    <g>
      <path d="M20 12 L8 40 H40 L28 12 Z" fill={p.accent} opacity="0.35" />
      <rect x="17" y="5" width="14" height="9" rx="2.5" {...S(p)} />
      <ellipse cx="24" cy="40" rx="16" ry="3.5" {...S(p)} />
      {star(p, 24, 31, 6, p.fill)}
    </g>
  ),
  stack: (p) => (
    <g>
      <circle cx="17" cy="27" r="12" {...S(p)} />
      <circle cx="24" cy="24" r="12" {...S(p)} />
      <circle cx="31" cy="21" r="12" {...S(p)} />
      <circle cx="31" cy="21" r="3.5" fill={p.accent} stroke={p.ink} strokeWidth="1.3" />
      <circle cx="31" cy="21" r="8" {...L(p)} opacity="0.35" />
    </g>
  ),
  stage: (p) => (
    <g>
      <path d="M5 33 H43 L39 41 H9 Z" {...S(p)} />
      <path d="M10 10 L16 33 M38 10 L32 33" {...L(p)} opacity="0.5" />
      <path d="M10 10 L20 33 H28 L38 10" fill={p.accent} opacity="0.3" />
      <path d="M4 22 C8 22 8 14 14 14" {...L(p)} stroke={p.accent} strokeWidth={2.2} />
      {note(p, 0, 2, 0.7)}
    </g>
  ),
  stairs: (p) => (
    <g>
      <path d="M6 40 V33 H15 V25 H24 V17 H33 V9 H42 V40 Z" {...S(p)} />
      <path d="M8 29 L19 19 L28 13 L38 5" {...L(p)} stroke={p.accent} strokeWidth={2.4} />
      <path d="M33 5 h5 v5" {...L(p)} stroke={p.accent} strokeWidth={2.4} />
    </g>
  ),
  star: (p) => star(p, 24, 25, 17),
  stars: (p) => (
    <g>
      {Array.from({ length: 6 }, (_, index) => {
        const angle = (Math.PI / 3) * index - Math.PI / 2;
        return <g key={index}>{star(p, 24 + 13 * Math.cos(angle), 24 + 13 * Math.sin(angle), 5, index % 2 ? p.accent : p.fill)}</g>;
      })}
      <circle cx="24" cy="24" r="4.5" fill={p.accent} stroke={p.ink} strokeWidth="1.3" />
    </g>
  ),
  store: (p) => (
    <g>
      <path d="M8 19 L11 9 H37 L40 19 Z" {...S(p)} fill={p.accent} />
      <path d="M8 19 C8 23 14 23 14 19 C14 23 20 23 20 19 C20 23 28 23 28 19 C28 23 34 23 34 19 C34 23 40 23 40 19" {...L(p)} />
      <path d="M10 22 V40 H38 V22" {...S(p)} />
      <rect x="15" y="27" width="10" height="13" rx="1" {...L(p)} />
      <rect x="28" y="27" width="7" height="7" rx="1" {...L(p)} />
    </g>
  ),
  tower: (p) => (
    <g>
      <rect x="9" y="19" width="9" height="22" rx="1" {...S(p)} />
      <rect x="20" y="8" width="9" height="33" rx="1" {...S(p)} fill={p.accent} />
      <rect x="31" y="14" width="9" height="27" rx="1" {...S(p)} />
      <path d="M12 24 h3 M12 29 h3 M12 34 h3 M23 13 h3 M23 18 h3 M23 23 h3 M34 19 h3 M34 24 h3 M34 29 h3" {...L(p)} opacity="0.55" />
    </g>
  ),
  tree: (p) => (
    <g>
      <path d="M24 42 V24 M24 32 L16 26 M24 29 L32 23" {...L(p)} strokeWidth={2.6} />
      <circle cx="24" cy="17" r="10" {...S(p)} />
      <circle cx="13" cy="22" r="6" {...S(p)} />
      <circle cx="35" cy="20" r="6.5" {...S(p)} />
      <path d="M17 42 C20 39 28 39 31 42 M14 44 C19 41 29 41 34 44" {...L(p)} stroke={p.accent} />
      <circle cx="24" cy="16" r="2.8" fill={p.accent} />
    </g>
  ),
  trophy: (p) => (
    <g>
      <path d="M14 7 H34 V18 C34 25 29 29 24 29 C19 29 14 25 14 18 Z" {...S(p)} />
      <path d="M14 10 H8 C8 17 11 20 15 21 M34 10 H40 C40 17 37 20 33 21" {...L(p)} />
      <path d="M22 29 V35 H26 V29 M15 41 H33 V37 H15 Z" {...S(p)} />
      {star(p, 24, 17, 6, p.accent)}
    </g>
  ),
  vinyl: (p) => vinyl(p, 16),
  conveyor: (p) => (
    <g>
      <rect x="3" y="30" width="42" height="10" rx="5" {...S(p)} />
      <path d="M12 35h24M8 16v9m32-9v9" {...L(p)} strokeWidth="2" />
      {[13, 24, 35].map((x) => <g key={x}>
        <circle cx={x} cy="23" r="6" fill={p.accent} stroke={p.ink} strokeWidth="2" />
        <circle cx={x} cy="23" r="2" fill={p.ink} />
      </g>)}
      <path d="m18 10 5 4-5 4m8-8 5 4-5 4" {...L(p)} stroke={p.accent} strokeWidth="2" />
    </g>
  ),
  "console-flame": (p) => (
    <g>
      <path d="M24 7c7 5 4 9 10 12 4 3 2 9-3 10H17c-5-2-5-8 0-13 0 5 5 4 7-9Z" fill={p.accent} stroke={p.ink} strokeWidth="2" />
      <path d="M19 26c0-3 5-6 6-9 4 5 4 9 1 11Z" fill={p.fill} />
      <path d="M11 28h26l5 13H6Z" {...S(p)} strokeLinejoin="round" />
      <path d="M14 34h5m5 3h6m4-4h3" {...L(p)} strokeWidth="2" />
    </g>
  ),
  "producer-disc": (p) => (
    <g>
      {vinyl(p, 16)}
      <rect x="21" y="9" width="8" height="30" rx="4" fill={p.ink} stroke={p.accent} strokeWidth="1.6" transform="rotate(22 25 24)" />
      <rect x="19.5" y="18" width="11" height="6" rx="2" fill={p.fill} stroke={p.accent} strokeWidth="1.5" transform="rotate(22 25 24)" />
    </g>
  ),
  "showroom-lights": (p) => (
    <g>
      <path d="M7 8h8l6 17-11-3Zm26 0h8l-3 14-11 3Z" fill={p.accent} opacity=".7" />
      <rect x="10" y="21" width="28" height="19" rx="3" {...S(p)} />
      <path d="M16 24v11m16-11v11M12 35h24" {...L(p)} strokeWidth="1.5" />
      {star(p, 24, 30, 5)}
    </g>
  ),
  wave: (p) => (
    <g>
      <rect x="5" y="16" width="38" height="16" rx="8" {...S(p)} />
      <path d="M10 24 h3 l2 -5 l3 10 l3 -14 l3 18 l3 -14 l3 10 l2 -5 h3" {...L(p)} stroke={p.accent} strokeWidth={2.2} />
    </g>
  ),
  wind: (p) => (
    <g>
      <path d="M5 18 H28 C33 18 34 11 29 10 C26 9.5 24.5 12 25 14" {...L(p)} strokeWidth={2.6} />
      <path d="M5 26 H36 C42 26 42 35 36 35 C33 35 32 32 33 30" {...L(p)} strokeWidth={2.6} stroke={p.accent} />
      <path d="M9 33 H22" {...L(p)} strokeWidth={2.6} />
      <circle cx="16" cy="11" r="3" {...S(p)} />
    </g>
  ),
  secret: (p) => (
    <g>
      <circle cx="24" cy="24" r="15" {...S(p)} opacity="0.6" />
      <path d="M18.5 18.5 C18.5 12 29.5 12 29.5 18.5 C29.5 23 24 23 24 28" {...L(p)} strokeWidth={3.4} />
      <circle cx="24" cy="34" r="2.2" fill={p.ink} />
    </g>
  ),
  lock: (p) => (
    <g>
      <rect x="12" y="21" width="24" height="18" rx="3" {...S(p)} />
      <path d="M17 21 V15 A7 7 0 0 1 31 15 V21" {...L(p)} strokeWidth={2.6} />
      <circle cx="24" cy="30" r="2.5" fill={p.ink} />
    </g>
  )
};

export function hasGlyph(name: string): boolean {
  return Object.prototype.hasOwnProperty.call(GLYPHS, name);
}
