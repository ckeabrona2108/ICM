"use client";

import * as React from "react";
import { CircleHelp, Monitor, Smartphone, Tablet, type LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";
import {
  ANALYTICS_PURPLE,
  AnalyticsCard,
  ShareRow,
  SkeletonBlock,
  formatCount,
  formatShare
} from "@/components/analytics/analytics-ui";
import type { AnalyticsAudienceApiResponse, AnalyticsAudienceItemResponse } from "@/lib/api/contracts";

const UNKNOWN_COLOR = "rgba(255,255,255,0.28)";
// Checked for colour blindness on the dark card, in this order.
const DEVICE_COLORS = ["#7b61ff", "#1f9e8a", "#c07f12", "#3b8fd6", "#d1588f"];

function colorFor(dimension: "age" | "gender" | "device" | "os", item: AnalyticsAudienceItemResponse, index: number) {
  if (item.value === "unknown") return UNKNOWN_COLOR;
  if (dimension === "gender") return item.value === "female" ? "#d1588f" : "#3b8fd6";
  if (dimension === "age") return ANALYTICS_PURPLE;
  return index < DEVICE_COLORS.length ? DEVICE_COLORS[index] : UNKNOWN_COLOR;
}

const DEVICE_ICONS: Array<[RegExp, LucideIcon]> = [
  [/phone|mobile|мобил/iu, Smartphone],
  [/tablet|планш/iu, Tablet],
  [/desktop|computer|pc|пк|компьют/iu, Monitor]
];

/** Devices as a ring: hover, tap or focus a part to see its share in the middle. */
function DeviceRing({ items }: { items: AnalyticsAudienceItemResponse[] }) {
  const total = items.reduce((sum, item) => sum + item.streams, 0);
  const [activeIndex, setActiveIndex] = React.useState(0);
  const active = items[Math.min(activeIndex, items.length - 1)];
  let offset = 0;

  return (
    <AnalyticsCard title="Устройства" hint="Доля прослушиваний за период">
      <div className="grid items-center gap-6 sm:grid-cols-[190px_minmax(0,1fr)] lg:grid-cols-1 xl:grid-cols-[190px_minmax(0,1fr)]">
        <div className="relative mx-auto h-[190px] w-[190px]">
          <svg viewBox="0 0 200 200" className="h-full w-full -rotate-90" role="img" aria-label="Устройства слушателей">
            {items.map((item, index) => {
              const share = total > 0 ? (item.streams / total) * 100 : 0;
              const start = offset;
              offset += share;
              return (
                <circle
                  key={item.value}
                  cx="100"
                  cy="100"
                  r="80"
                  fill="none"
                  pathLength={100}
                  stroke={colorFor("device", item, index)}
                  strokeWidth={item === active ? 32 : 26}
                  strokeDasharray={`${Math.max(0.3, share - (items.length > 1 ? 0.8 : 0))} 100`}
                  strokeDashoffset={-start}
                  className="cursor-pointer transition-[opacity,stroke-width] duration-200"
                  opacity={item === active ? 1 : 0.5}
                  onPointerEnter={() => setActiveIndex(index)}
                  onClick={() => setActiveIndex(index)}
                />
              );
            })}
          </svg>
          <div className="pointer-events-none absolute inset-0 grid place-content-center px-9 text-center">
            <span className="text-[30px] font-semibold leading-none text-white">
              {formatShare(total > 0 ? (active.streams / total) * 100 : 0)}
            </span>
            <span className="mt-1.5 line-clamp-2 text-[13px] leading-tight text-white/75">{active.label}</span>
          </div>
        </div>
        <div className="min-w-0">
          {items.map((item, index) => {
            const Icon = DEVICE_ICONS.find(([pattern]) => pattern.test(`${item.value} ${item.label}`))?.[1] ?? CircleHelp;
            return (
              <button
                key={item.value}
                type="button"
                onPointerEnter={() => setActiveIndex(index)}
                onFocus={() => setActiveIndex(index)}
                onClick={() => setActiveIndex(index)}
                className={cn(
                  "grid w-full grid-cols-[10px_18px_minmax(0,1fr)_auto] items-center gap-3 rounded-xl px-3 py-2.5 text-left text-[15px] text-white transition-colors",
                  item === active && "bg-white/[0.06]"
                )}
              >
                <span className="h-2.5 w-2.5 rounded-[3px]" style={{ backgroundColor: colorFor("device", item, index) }} />
                <Icon className="h-[18px] w-[18px] text-white/75" />
                <span className="truncate">{item.label}</span>
                <span className="text-right font-medium tabular-nums">
                  {formatShare(total > 0 ? (item.streams / total) * 100 : 0)}
                  <span className="block text-[12px] font-normal text-white/60">{formatCount(item.streams)}</span>
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </AnalyticsCard>
  );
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
          {dimension === "gender" ? (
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
              scale={Math.max(...items.map((entry) => (total > 0 ? (entry.streams / total) * 100 : 0)))}
              hideValue
            />
          ))}
        </>
      )}
    </AnalyticsCard>
  );
}

/**
 * Who listens (age, gender, device, OS). Shown once the distributor's export
 * with these columns has been loaded; until then the section stays out of the way.
 */
export function AnalyticsAudienceSection({
  data,
  loading
}: {
  data: AnalyticsAudienceApiResponse | null;
  loading: boolean;
}) {

  if (loading) {
    return <SkeletonBlock className="h-[220px] w-full rounded-2xl" />;
  }
  if (!data) return null;

  const { audience } = data;
  const hasAudience = audience.age.length + audience.gender.length + audience.device.length + audience.os.length > 0;
  if (!hasAudience) return null;


  return (
    <>
      {hasAudience ? (
        <div className="grid gap-4 lg:grid-cols-2">
          {audience.age.length > 0 ? <BreakdownCard title="Возраст" dimension="age" items={audience.age} /> : null}
          {audience.gender.length > 0 ? <BreakdownCard title="Пол" dimension="gender" items={audience.gender} /> : null}
          {audience.device.length > 0 ? (
            <DeviceRing items={audience.device} />
          ) : null}
          {audience.os.length > 0 ? (
            <BreakdownCard title="Операционные системы" dimension="os" items={audience.os} />
          ) : null}
        </div>
      ) : null}
    </>
  );
}
