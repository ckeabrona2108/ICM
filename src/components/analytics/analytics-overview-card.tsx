"use client";

import * as React from "react";
import { Clock3, Disc3, Globe2, Headphones, type LucideIcon } from "lucide-react";

import type { AnalyticsCountriesResponse, AnalyticsOverviewResponse } from "@/lib/api/contracts";
import {
  PlatformIcon,
  ANALYTICS_MINT,
  ANALYTICS_PURPLE,
  SkeletonBlock,
  Sparkline,
  formatCount,
  formatCountryName,
  formatShare,
  getPlatformColor
} from "@/components/analytics/analytics-ui";

interface RankedEntry {
  label: string;
  streams: number;
  share: number;
  color: string;
}

function KpiTile({
  label,
  icon: Icon,
  color,
  children,
  footer,
  loading
}: {
  label: string;
  icon: LucideIcon;
  color: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  loading: boolean;
}) {
  return (
    <article className="flex h-full min-h-[168px] flex-col rounded-2xl border border-white/[0.09] bg-[#151516] p-4 shadow-[0_16px_44px_-28px_rgba(16,16,17,0.95)]">
      <p className="flex items-center gap-2.5 text-[15px] text-white/85">
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-[10px]" style={{ backgroundColor: `${color}26`, color }}>
          <Icon className="h-[18px] w-[18px]" />
        </span>
        {label}
      </p>
      {loading ? (
        <div className="mt-3 space-y-3">
          <SkeletonBlock className="h-8 w-24" />
          <SkeletonBlock className="h-6 w-full" />
        </div>
      ) : (
        <>
          <div className="mt-2 flex-1">{children}</div>
          {footer ? <p className="mt-2 text-[13px] text-white/65">{footer}</p> : null}
        </>
      )}
    </article>
  );
}

function pluralizePlays(count: number): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return "прослушивание";
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return "прослушивания";
  return "прослушиваний";
}

/** Leader with a share bar plus the runners-up, so the tile is informative instead of half empty. */
function RankedTileBody({ entries, unit, icons = false }: { entries: RankedEntry[]; unit: string; icons?: boolean }) {
  const [leader, ...rest] = entries;
  if (!leader) return <p className="mt-1 text-[20px] font-bold text-white/50">—</p>;

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-baseline justify-between gap-2">
        <p className="flex min-w-0 items-center gap-2 text-[19px] font-semibold text-white">
          {icons ? <PlatformIcon platform={leader.label} size={24} /> : null}
          <span className="truncate">{leader.label}</span>
        </p>
        <span className="shrink-0 text-[15px] font-semibold text-white">{formatShare(leader.share)}</span>
      </div>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-white/[0.07]">
        <div
          className="h-full rounded-full"
          style={{ width: `${Math.max(2, Math.min(100, leader.share))}%`, backgroundColor: leader.color }}
        />
      </div>
      <p className="mt-1.5 text-[13px] text-white/65">
        {formatCount(leader.streams)} {pluralizePlays(leader.streams)} {unit}
      </p>
      {rest.length > 0 ? (
        <ul className="mt-auto space-y-1 border-t border-white/[0.06] pt-2">
          {rest.slice(0, 2).map((entry, index) => (
            <li key={entry.label} className="flex items-center gap-2 text-[13px]">
              <span className="w-3 text-white/50">{index + 2}</span>
              {icons ? <PlatformIcon platform={entry.label} size={16} /> : <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: entry.color }} />}
              <span className="min-w-0 flex-1 truncate text-white/80">{entry.label}</span>
              <span className="shrink-0 font-medium text-white/80">{formatShare(entry.share)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-auto border-t border-white/[0.06] pt-2 text-[12px] text-white/50">Других пока нет</p>
      )}
    </div>
  );
}

function AnalyticsOverviewCardBase({
  data,
  countries,
  loading = false
}: {
  data: AnalyticsOverviewResponse | null;
  countries: AnalyticsCountriesResponse | null;
  loading?: boolean;
}) {
  const chart = data?.chart ?? [];
  const totalStreams = data?.total_streams ?? 0;
  const totalPayStreams = data?.total_pay_streams ?? 0;
  const payShare = totalStreams > 0 ? (totalPayStreams / totalStreams) * 100 : 0;
  const platforms = data?.platforms_breakdown ?? [];
  const topPlatform = platforms.find((item) => item.platform === data?.top_platform) ?? platforms[0] ?? null;
  const countryRows = countries?.countries_breakdown ?? [];
  const countryTotal = countryRows.reduce((sum, item) => sum + item.streams, 0);
  const platformEntries: RankedEntry[] = [...platforms]
    .sort((a, b) => (a.platform === topPlatform?.platform ? -1 : b.platform === topPlatform?.platform ? 1 : b.streams - a.streams))
    .map((item, index) => ({
      label: item.platform,
      streams: item.streams,
      share: item.share_percent,
      color: getPlatformColor(item.platform, index)
    }));
  const countryEntries: RankedEntry[] = countryRows.map((item) => ({
    label: formatCountryName(item.country),
    streams: item.streams,
    share: countryTotal > 0 ? (item.streams / countryTotal) * 100 : 0,
    color: "#3b8fd6"
  }));

  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <KpiTile label="Все прослушивания" icon={Headphones} color={ANALYTICS_PURPLE} loading={loading}>
        <div className="flex items-baseline gap-2.5">
          <span className="text-[34px] font-semibold leading-none tracking-[-0.02em] text-white">{formatCount(totalStreams)}</span>
        </div>
        <Sparkline className="mt-3" values={chart.map((point) => point.streams)} color={ANALYTICS_PURPLE} />
      </KpiTile>

      <KpiTile
        label="Больше 30 секунд" icon={Clock3} color={ANALYTICS_MINT}
        loading={loading}
        footer={totalStreams > 0 && payShare <= 100 ? `${formatShare(payShare)} от всех прослушиваний` : undefined}
      >
        <div className="flex items-baseline gap-2.5">
          <span className="text-[34px] font-semibold leading-none tracking-[-0.02em] text-white">{formatCount(totalPayStreams)}</span>
        </div>
        <Sparkline className="mt-3" values={chart.map((point) => point.pay_streams)} color={ANALYTICS_MINT} />
      </KpiTile>

      <KpiTile label="Топ площадки" icon={Disc3} color="#d1588f" loading={loading}>
        <RankedTileBody entries={platformEntries} unit="за период" icons />
      </KpiTile>

      <KpiTile label="Топ страны" icon={Globe2} color="#3b8fd6" loading={loading}>
        <RankedTileBody entries={countryEntries} unit="за период" />
      </KpiTile>
    </div>
  );
}

export const AnalyticsOverviewCard = React.memo(AnalyticsOverviewCardBase);
AnalyticsOverviewCard.displayName = "AnalyticsOverviewCard";
