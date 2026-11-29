"use client";

import * as React from "react";

import {
  ANALYTICS_MINT,
  ANALYTICS_PURPLE,
  AnalyticsCard,
  ShareRow,
  SkeletonBlock,
  formatCount,
  formatShare
} from "@/components/analytics/analytics-ui";
import type { AnalyticsAudienceApiResponse, AnalyticsAudienceItemResponse } from "@/lib/api/contracts";

const UNKNOWN_COLOR = "rgba(255,255,255,0.28)";
const DEVICE_COLORS = ["#7b3df5", "#4fffd2", "#38bdf8", "#fb923c", "#e879f9", "#facc15"];

function colorFor(dimension: "age" | "gender" | "device" | "os", item: AnalyticsAudienceItemResponse, index: number) {
  if (item.value === "unknown") return UNKNOWN_COLOR;
  if (dimension === "gender") return item.value === "female" ? ANALYTICS_MINT : ANALYTICS_PURPLE;
  if (dimension === "age") return ANALYTICS_PURPLE;
  return DEVICE_COLORS[index % DEVICE_COLORS.length];
}

function BreakdownCard({
  title,
  dimension,
  items
}: {
  title: string;
  dimension: "age" | "gender" | "device" | "os";
  items: AnalyticsAudienceItemResponse[];
}) {
  const total = items.reduce((sum, item) => sum + item.streams, 0);
  return (
    <AnalyticsCard title={title} hint="Доля прослушиваний за период">
      {items.length === 0 ? (
        <p className="text-[14px] text-white/55">Нет данных за этот период.</p>
      ) : (
        <>
          {dimension === "gender" || dimension === "device" ? (
            <div className="mb-3 flex h-3 gap-[3px] overflow-hidden rounded-full">
              {items.map((item, index) => (
                <span
                  key={item.value}
                  className="h-full"
                  style={{
                    flexGrow: Math.max(total > 0 ? (item.streams / total) * 100 : 0, 0.5),
                    backgroundColor: colorFor(dimension, item, index)
                  }}
                />
              ))}
            </div>
          ) : null}
          {items.map((item, index) => (
            <ShareRow
              key={item.value}
              label={item.label}
              value={item.streams}
              share={total > 0 ? (item.streams / total) * 100 : 0}
              color={colorFor(dimension, item, index)}
              muted={item.value === "unknown"}
              hideValue
            />
          ))}
        </>
      )}
    </AnalyticsCard>
  );
}

/**
 * Streams per track and who listens (age, gender, device, OS). Shown once the distributor's export
 * with these columns has been loaded; until then the section stays out of the way.
 */
export function AnalyticsAudienceSection({
  data,
  loading
}: {
  data: AnalyticsAudienceApiResponse | null;
  loading: boolean;
}) {
  const [showAllTracks, setShowAllTracks] = React.useState(false);

  if (loading) {
    return <SkeletonBlock className="h-[220px] w-full rounded-[24px]" />;
  }
  if (!data) return null;

  const { tracks, audience } = data;
  const hasAudience = audience.age.length + audience.gender.length + audience.device.length + audience.os.length > 0;
  if (tracks.length === 0 && !hasAudience) return null;

  const trackTotal = tracks.reduce((sum, track) => sum + track.streams, 0);
  const visibleTracks = showAllTracks ? tracks : tracks.slice(0, 10);
  const showReleaseColumn = new Set(tracks.map((track) => track.release_id)).size > 1;

  return (
    <>
      {tracks.length > 0 ? (
        <AnalyticsCard title="Треки" hint="Прослушивания за период">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px]">
              <thead>
                <tr className="text-left text-[12px] font-medium text-white/45">
                  <th className="pb-2 pr-3 font-medium">Трек</th>
                  <th className="pb-2 pr-3 text-right font-medium">Все</th>
                  <th className="pb-2 pr-3 text-right font-medium">Больше 30 сек</th>
                  <th className="pb-2 text-right font-medium">Доля</th>
                </tr>
              </thead>
              <tbody>
                {visibleTracks.map((track) => (
                  <tr key={track.key} className="border-t border-white/[0.06]">
                    <td className="py-2.5 pr-3">
                      <p className="truncate text-[14px] font-semibold text-white">{track.title}</p>
                      <p className="truncate text-[12px] text-white/45">
                        {showReleaseColumn ? `${track.release_title}${track.isrc ? " · " : ""}` : ""}
                        {track.isrc ?? ""}
                      </p>
                    </td>
                    <td className="py-2.5 pr-3 text-right text-[14px] font-bold tabular-nums text-white">
                      {formatCount(track.streams)}
                    </td>
                    <td className="py-2.5 pr-3 text-right text-[14px] tabular-nums text-white/75">
                      {formatCount(track.pay_streams)}
                    </td>
                    <td className="py-2.5 text-right text-[12px] font-medium text-white/50">
                      {formatShare(trackTotal > 0 ? (track.streams / trackTotal) * 100 : 0)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {tracks.length > 10 ? (
            <button
              type="button"
              onClick={() => setShowAllTracks((prev) => !prev)}
              className="mt-3 text-[13px] font-semibold text-[#b79bff] hover:text-white"
            >
              {showAllTracks ? "Свернуть" : `Показать все ${tracks.length}`}
            </button>
          ) : null}
        </AnalyticsCard>
      ) : null}

      {hasAudience ? (
        <div className="grid gap-4 lg:grid-cols-2">
          {audience.age.length > 0 ? <BreakdownCard title="Возраст" dimension="age" items={audience.age} /> : null}
          {audience.gender.length > 0 ? <BreakdownCard title="Пол" dimension="gender" items={audience.gender} /> : null}
          {audience.device.length > 0 ? (
            <BreakdownCard title="Устройства" dimension="device" items={audience.device} />
          ) : null}
          {audience.os.length > 0 ? (
            <BreakdownCard title="Операционные системы" dimension="os" items={audience.os} />
          ) : null}
        </div>
      ) : null}
    </>
  );
}
