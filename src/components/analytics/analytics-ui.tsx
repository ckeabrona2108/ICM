"use client";

import { Globe2, MicVocal, Music2, Phone, Play } from "lucide-react";
import * as React from "react";

import { SmartLinkPlatformIcon } from "@/components/smart-link/platform-icon";
import { platformIconFor } from "@/lib/platform-icon-rules";
import { cn } from "@/lib/utils";

export const ANALYTICS_PURPLE = "#7b61ff";
export const ANALYTICS_MINT = "#2fc4a2";

const PLATFORM_COLOR_RULES: Array<[RegExp, string]> = [
  [/яндекс|yandex/iu, "#ffcc00"],
  [/vk|вк|boom/iu, "#2787f5"],
  [/spotify/iu, "#1ed760"],
  [/apple|itunes/iu, "#fa4b6a"],
  [/youtube/iu, "#ff3b30"],
  [/zvuk|звук|сберзвук/iu, "#a855f7"],
  [/deezer/iu, "#a238ff"],
  [/tiktok/iu, "#25f4ee"]
];
const FALLBACK_PLATFORM_COLORS = ["#7b61ff", "#4fffd2", "#fb923c", "#38bdf8", "#e879f9", "#facc15"];

export function getPlatformColor(platform: string, index: number): string {
  const rule = PLATFORM_COLOR_RULES.find(([pattern]) => pattern.test(platform));
  return rule ? rule[1] : FALLBACK_PLATFORM_COLORS[index % FALLBACK_PLATFORM_COLORS.length];
}

const PLATFORM_SIGNS = { music: Music2, video: Play, lyrics: MicVocal, phone: Phone, globe: Globe2 };

/** One rounded tile per platform, the same shape for all of them; every name gets one. */
export function PlatformIcon({ platform, size = 20 }: { platform: string; size?: number }) {
  const icon = platformIconFor(platform);
  if ("logo" in icon) return <SmartLinkPlatformIcon code={icon.logo} size={size} />;
  const tile = "grid shrink-0 place-items-center overflow-hidden rounded-[24%] shadow-[inset_0_0_0_1px_rgba(255,255,255,0.08)]";
  if ("image" in icon) {
    // eslint-disable-next-line @next/next/no-img-element -- tiny static icon
    return <img src={`/landing/platforms/${icon.image}`} alt="" className="shrink-0 rounded-[24%] object-cover" style={{ width: size, height: size }} />;
  }
  if ("drawn" in icon) {
    return (
      <svg aria-hidden="true" width={size} height={size} viewBox="0 0 64 64" className="shrink-0 rounded-[24%]">
        {icon.drawn === "youtube" ? (
          <>
            <rect width="64" height="64" fill="#fff" />
            <rect x="9" y="17" width="46" height="31" rx="9" fill="#f03" />
            <path d="M27.5 25.5v14l12-7z" fill="#fff" />
          </>
        ) : icon.drawn === "yandex" ? (
          <>
            <rect width="64" height="64" fill="#fc3f1d" />
            <path d="M36.7 51h6.1V13h-8.9c-9 0-13.7 4.6-13.7 11.4 0 5.4 2.6 8.6 7.2 11.9L19.4 51H26l8.9-16.5-3.1-2.1c-3.8-2.5-5.6-4.5-5.6-8.7 0-3.7 2.6-6.2 7.6-6.2h2.9z" fill="#fff" />
          </>
        ) : (
          <>
            <rect width="64" height="64" fill="#fff" />
            <clipPath id="beeline-circle">
              <circle cx="32" cy="32" r="24" />
            </clipPath>
            <g clipPath="url(#beeline-circle)">
              <rect width="64" height="64" fill="#ffc800" />
              <path d="M0 14h64v7H0zM0 28h64v8H0zM0 43h64v7H0z" fill="#17171a" />
            </g>
          </>
        )}
      </svg>
    );
  }
  const Sign = PLATFORM_SIGNS[icon.sign];
  return (
    <span aria-hidden="true" className={tile} style={{ width: size, height: size, backgroundColor: icon.color }}>
      <Sign className="text-white" style={{ width: size * 0.54, height: size * 0.54 }} strokeWidth={2.2} fill={icon.sign === "video" ? "currentColor" : "none"} />
    </span>
  );
}

let regionNames: Intl.DisplayNames | null = null;

export function formatCountryName(code: string): string {
  const trimmed = code.trim();
  const normalized = trimmed.toUpperCase();
  if (!/^[A-Z]{2}$/u.test(normalized)) {
    // Some reports carry full country names, often in upper case ("РОССИЯ").
    if (!trimmed) return "Неизвестно";
    const lower = trimmed.toLocaleLowerCase("ru-RU");
    return lower.charAt(0).toLocaleUpperCase("ru-RU") + lower.slice(1);
  }
  try {
    regionNames ??= new Intl.DisplayNames(["ru"], { type: "region" });
    return regionNames.of(normalized) ?? normalized;
  } catch {
    return normalized;
  }
}

export function formatCount(value: number | null | undefined): string {
  return (value ?? 0).toLocaleString("ru-RU");
}

export function formatShare(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "0%";
  return value >= 10 ? `${Math.round(value)}%` : `${value.toFixed(1).replace(".", ",")}%`;
}

export function formatReportDate(value: string | null | undefined): string | null {
  if (!value) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("ru-RU", { day: "numeric", month: "long", timeZone: "UTC" });
}

export function Sparkline({
  values,
  color,
  className
}: {
  values: number[];
  color: string;
  className?: string;
}) {
  if (values.length < 2) return <div className={cn("h-9", className)} />;
  const max = Math.max(...values, 1);
  const min = Math.min(...values, 0);
  const span = max - min || 1;
  const points = values
    .map((value, index) => {
      const x = (index / (values.length - 1)) * 100;
      const y = 30 - ((value - min) / span) * 26;
      return `${x.toFixed(2)},${y.toFixed(2)}`;
    })
    .join(" ");
  return (
    <svg viewBox="0 0 100 32" preserveAspectRatio="none" className={cn("h-9 w-full", className)} aria-hidden>
      <polygon points={`0,32 ${points} 100,32`} fill={color} opacity={0.16} />
      <polyline
        points={points}
        fill="none"
        stroke={color}
        strokeWidth={2}
        strokeLinejoin="round"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

export function SkeletonBlock({ className }: { className?: string }) {
  return <div className={cn("animate-pulse rounded-lg bg-white/[0.06]", className)} />;
}

export function AnalyticsCard({
  title,
  hint,
  children,
  className
}: {
  title?: React.ReactNode;
  hint?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn(
        "rounded-2xl border border-white/[0.09] bg-[#151516] p-4 shadow-[0_16px_44px_-28px_rgba(16,16,17,0.95)] sm:p-5",
        className
      )}
    >
      {title ? (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-[17px] font-semibold text-white">{title}</h3>
          {hint ? <div className="text-[13px] text-white/65">{hint}</div> : null}
        </div>
      ) : null}
      {children}
    </section>
  );
}

export function ShareRow({
  label,
  value,
  share,
  color,
  active,
  muted,
  hideValue,
  icon,
  scale,
  onClick
}: {
  label: string;
  value: number;
  share: number;
  color: string;
  active?: boolean;
  muted?: boolean;
  /** Show only the share, e.g. when the absolute value covers a different period than the totals. */
  hideValue?: boolean;
  /** Replaces the colour dot, e.g. with a platform icon. */
  icon?: React.ReactNode;
  /** The longest share of the list: bars are drawn against it, so small lists stay readable. */
  scale?: number;
  onClick?: () => void;
}) {
  const content = (
    <>
      {icon ?? <span className="h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ backgroundColor: color }} />}
      <span className="min-w-0 flex-1 truncate text-left text-[15px] text-white">{label}</span>
      <span className="h-3 w-[26%] shrink-0 sm:w-[38%]">
        <span
          className="block h-full min-w-[3px] rounded-r"
          style={{ width: `${Math.max(0, Math.min(100, scale ? (share / scale) * 100 : share))}%`, backgroundColor: color }}
        />
      </span>
      {hideValue ? (
        <span className="w-16 text-right text-[15px] font-medium tabular-nums text-white">{formatShare(share)}</span>
      ) : (
        <>
          <span className="w-16 text-right text-[15px] font-medium tabular-nums text-white">{formatCount(value)}</span>
          <span className="w-12 text-right text-[13px] tabular-nums text-white/65">{formatShare(share)}</span>
        </>
      )}
    </>
  );

  const className = cn(
    "flex w-full items-center gap-3 px-1 py-2",
    muted && "opacity-45",
    onClick && "rounded-lg transition hover:bg-white/[0.03]",
    active && "bg-white/[0.05]"
  );

  return onClick ? (
    <button type="button" onClick={onClick} aria-pressed={active} className={className}>
      {content}
    </button>
  ) : (
    <div className={className}>{content}</div>
  );
}
