"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import { BarChart3, Sparkles } from "lucide-react";

import { cn } from "@/lib/utils";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import {
  AnalyticsFilters,
  DEFAULT_ANALYTICS_FILTERS,
  type AnalyticsFilterState
} from "@/components/analytics/analytics-filters";
import { AnalyticsOverviewCard } from "@/components/analytics/analytics-overview-card";
import { AnalyticsTableCard } from "@/components/analytics/analytics-table-card";
import { AnalyticsAiInsights } from "@/components/analytics/analytics-ai-insights";
import { AnalyticsAudienceSection } from "@/components/analytics/analytics-audience-section";
import {
  ANALYTICS_MINT,
  ANALYTICS_PURPLE,
  AnalyticsCard,
  PlatformIcon,
  ShareRow,
  SkeletonBlock,
  formatCountryName,
  getPlatformColor
} from "@/components/analytics/analytics-ui";
import type {
  AnalyticsAudienceApiResponse,
  AnalyticsCountriesResponse,
  AnalyticsOverviewChartPointResponse,
  AnalyticsOverviewResponse,
  AnalyticsReleaseListItemResponse
} from "@/lib/api/contracts";

const AnalyticsLineChart = dynamic(
  () =>
    import("@/components/analytics/analytics-line-chart").then(
      (module) => module.AnalyticsLineChart
    ),
  {
    ssr: false,
    loading: () => <SkeletonBlock className="h-[260px] w-full sm:h-[300px]" />
  }
);

const AnalyticsPlatformsChart = dynamic(
  () =>
    import("@/components/analytics/analytics-line-chart").then(
      (module) => module.AnalyticsPlatformsChart
    ),
  {
    ssr: false,
    loading: () => <SkeletonBlock className="h-[260px] w-full sm:h-[300px]" />
  }
);

function buildQuery(filters: AnalyticsFilterState, options: { withRelease: boolean }): string {
  const params = new URLSearchParams();
  params.set("days", String(filters.days));
  if (options.withRelease && filters.releaseId) params.set("release_id", filters.releaseId);
  if (filters.country.trim()) params.set("country", filters.country.trim());
  if (filters.upc.trim()) params.set("upc", filters.upc.trim());
  if (filters.platform.trim()) params.set("platform", filters.platform.trim());
  return params.toString();
}

/** Loads JSON with a timeout; keeps the previous fetch logic of the page in one place. */
function useAnalyticsResource<T>(url: string | null, validate: (payload: unknown) => payload is T, errorText: string) {
  const [data, setData] = React.useState<T | null>(null);
  const [loading, setLoading] = React.useState(Boolean(url));
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!url) {
      setData(null);
      setLoading(false);
      setError(null);
      return;
    }

    let cancelled = false;
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 15_000);
    setLoading(true);
    setError(null);
    // Keep the previous numbers on screen while the new ones load: the page keeps its height
    // instead of collapsing to skeletons and jumping on every filter change.

    void (async () => {
      try {
        const response = await fetch(url, { method: "GET", signal: controller.signal });
        const payload: unknown = await response.json().catch(() => null);
        if (!response.ok || !validate(payload)) throw new Error(errorText);
        if (!cancelled) setData(payload);
      } catch (fetchError) {
        if (cancelled) return;
        setError(
          fetchError instanceof DOMException && fetchError.name === "AbortError"
            ? "Загрузка заняла слишком много времени. Обновите страницу."
            : errorText
        );
      } finally {
        window.clearTimeout(timeoutId);
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
      controller.abort();
      window.clearTimeout(timeoutId);
    };
  }, [errorText, url, validate]);

  // Skeletons only on the very first load; later loads dim the old data instead.
  return { data, loading: loading && data === null, refreshing: loading && data !== null, error };
}

const isOverview = (payload: unknown): payload is AnalyticsOverviewResponse =>
  Boolean(payload && typeof payload === "object" && !Array.isArray(payload) && "chart" in payload);
const isReleaseList = (payload: unknown): payload is AnalyticsReleaseListItemResponse[] => Array.isArray(payload);
const isCountries = (payload: unknown): payload is AnalyticsCountriesResponse =>
  Boolean(payload && typeof payload === "object" && "countries_breakdown" in payload);
const isAudience = (payload: unknown): payload is AnalyticsAudienceApiResponse =>
  Boolean(payload && typeof payload === "object" && "audience" in payload && "tracks" in payload);

export function AnalyticsPage() {
  const [filters, setFilters] = React.useState<AnalyticsFilterState>(DEFAULT_ANALYTICS_FILTERS);
  const [focusedPlatform, setFocusedPlatform] = React.useState("");
  const [chartMode, setChartMode] = React.useState<"total" | "platforms">("total");
  const [aiOpen, setAiOpen] = React.useState(false);

  const overviewUrl = `/api/analytics/overview?${buildQuery(filters, { withRelease: true })}`;
  const releasesUrl = `/api/analytics/releases?${buildQuery(filters, { withRelease: false })}`;
  const countriesUrl = `/api/analytics/countries?${buildQuery(
    { ...DEFAULT_ANALYTICS_FILTERS, days: filters.days, releaseId: filters.releaseId },
    { withRelease: true }
  )}`;

  const overviewState = useAnalyticsResource(overviewUrl, isOverview, "Не удалось загрузить аналитику");
  const releasesState = useAnalyticsResource(releasesUrl, isReleaseList, "Не удалось загрузить список релизов");
  const countriesState = useAnalyticsResource(countriesUrl, isCountries, "Не удалось загрузить страны");
  const audienceUrl = `/api/analytics/audience?${buildQuery(
    { ...DEFAULT_ANALYTICS_FILTERS, days: filters.days, releaseId: filters.releaseId, platform: filters.platform },
    { withRelease: true }
  )}`;
  const audienceState = useAnalyticsResource(audienceUrl, isAudience, "Не удалось загрузить треки и аудиторию");

  const overview = overviewState.data;
  const releases = React.useMemo(() => releasesState.data ?? [], [releasesState.data]);
  const platforms = React.useMemo(() => overview?.platforms_breakdown ?? [], [overview]);

  React.useEffect(() => {
    if (!filters.releaseId || releasesState.loading) return;
    if (releases.some((release) => release.release_id === filters.releaseId)) return;
    setFilters((prev) => (prev.releaseId ? { ...prev, releaseId: "" } : prev));
  }, [filters.releaseId, releases, releasesState.loading]);

  React.useEffect(() => {
    if (focusedPlatform && !platforms.some((item) => item.platform === focusedPlatform)) {
      setFocusedPlatform("");
    }
  }, [focusedPlatform, platforms]);

  const topRef = React.useRef<HTMLDivElement | null>(null);
  const handleSelectRelease = React.useCallback((releaseId: string) => {
    setFilters((prev) => ({ ...prev, releaseId: prev.releaseId === releaseId ? "" : releaseId }));
    // Picked from the table at the bottom: glide back to the top so the change is visible.
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    topRef.current?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  }, []);

  // Platform tabs keep the full list even while one platform is selected.
  const [platformOptions, setPlatformOptions] = React.useState<string[]>([]);
  React.useEffect(() => {
    if (filters.platform || !overview) return;
    setPlatformOptions(overview.platforms_breakdown.map((item) => item.platform));
  }, [filters.platform, overview]);
  const refreshing = overviewState.refreshing || countriesState.refreshing || audienceState.refreshing;
  const selectedRelease = releases.find((release) => release.release_id === filters.releaseId) ?? null;

  const platformColor = React.useCallback(
    (platform: string) => getPlatformColor(platform, Math.max(0, platforms.findIndex((item) => item.platform === platform))),
    [platforms]
  );

  const chartData = React.useMemo<AnalyticsOverviewChartPointResponse[]>(() => {
    if (!overview) return [];
    if (!focusedPlatform) return overview.chart;
    return overview.platforms_chart.map((point) => {
      const value = point.values.find((item) => item.platform === focusedPlatform);
      return { date: point.date, streams: value?.streams ?? 0, pay_streams: value?.pay_streams ?? 0 };
    });
  }, [focusedPlatform, overview]);

  const platformSeries = React.useMemo(
    () => platforms.slice(0, 6).map((item) => ({ platform: item.platform, color: platformColor(item.platform) })),
    [platformColor, platforms]
  );
  const platformsData = React.useMemo(
    () =>
      (overview?.platforms_chart ?? []).map((point) => ({
        date: point.date,
        ...Object.fromEntries(
          platformSeries.map((item) => [item.platform, point.values.find((value) => value.platform === item.platform)?.streams ?? 0])
        )
      })),
    [overview, platformSeries]
  );
  const showPlatforms = chartMode === "platforms" && !focusedPlatform && !filters.platform && platformSeries.length > 1;

  const countryRows = countriesState.data?.countries_breakdown ?? [];
  const countryTotal = countryRows.reduce((sum, item) => sum + item.streams, 0);
  const hasData = Boolean(overview && (overview.total_streams > 0 || overview.chart.length > 0));

  return (
    <DashboardShell>
      {/* Filters live on their own row so the header does not jump when "Сбросить" appears. */}
      <div ref={topRef} className="scroll-mt-24 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-[32px] font-semibold tracking-[-0.03em] text-white sm:text-[36px]">Аналитика</h1>
            <p className="mt-1 text-[15px] text-white/65">Прослушивания ваших релизов на всех площадках</p>
          </div>
          <button
            type="button"
            aria-expanded={aiOpen}
            onClick={() => setAiOpen((value) => !value)}
            className="inline-flex h-11 items-center gap-2 rounded-xl bg-[#7b61ff] px-4 text-[15px] font-medium text-white transition-colors hover:bg-[#8a73ff]"
          >
            <Sparkles className="h-4 w-4" /> {aiOpen ? "Скрыть разбор" : "Разбор от AI"}
          </button>
        </div>
        <AnalyticsFilters
          value={filters}
          releases={releases}
          platforms={platformOptions}
          selectedRelease={selectedRelease}
          refreshing={refreshing}
          onChange={(next) => {
            if (next.platform !== filters.platform) setFocusedPlatform("");
            setFilters(next);
          }}
        />
      </div>

      {overviewState.error ? (
        <p className="rounded-xl border border-rose-400/25 bg-rose-500/10 px-4 py-3 text-[14px] text-rose-200">
          {overviewState.error}
        </p>
      ) : null}

      {!overviewState.loading && !overviewState.error && !hasData ? (
        <AnalyticsCard className="py-12 text-center">
          <BarChart3 className="mx-auto h-10 w-10 text-white/50" />
          <p className="mt-4 text-[18px] font-semibold text-white">Данных пока нет</p>
          <p className="mx-auto mt-2 max-w-md text-[14px] text-white/55">
            Статистика появится после первого отчёта площадок. Обычно это 2–5 дней после выхода релиза.
          </p>
        </AnalyticsCard>
      ) : (
        <div className={cn("space-y-4 transition-opacity duration-200 sm:space-y-5", refreshing && "opacity-60")} aria-busy={refreshing}>
          <AnalyticsOverviewCard data={overview} countries={countriesState.data} loading={overviewState.loading} />

          {aiOpen ? <AnalyticsAiInsights filters={filters} /> : null}

          <AnalyticsCard
            title={focusedPlatform ? `Динамика · ${focusedPlatform}` : "Динамика прослушиваний"}
            hint={
              <span className="flex flex-wrap items-center gap-x-4 gap-y-2">
                {!focusedPlatform && !filters.platform && platformSeries.length > 1 ? (
                  <span className="inline-flex rounded-xl bg-white/[0.05] p-1" role="group" aria-label="Вид графика">
                    {([["total", "Всего"], ["platforms", "По площадкам"]] as const).map(([value, label]) => (
                      <button
                        key={value}
                        type="button"
                        aria-pressed={chartMode === value}
                        onClick={() => setChartMode(value)}
                        className={cn(
                          "rounded-lg px-3 py-1.5 text-[13px] font-medium transition-colors",
                          chartMode === value ? "bg-white/[0.12] text-white" : "text-white/65 hover:text-white"
                        )}
                      >
                        {label}
                      </button>
                    ))}
                  </span>
                ) : null}
                {showPlatforms ? platformSeries.map((item) => (
                  <span key={item.platform} className="flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full" style={{ backgroundColor: item.color }} />
                    {item.platform}
                  </span>
                )) : <>
                <span className="flex items-center gap-1.5">
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: focusedPlatform ? platformColor(focusedPlatform) : ANALYTICS_PURPLE }}
                  />
                  Все
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: ANALYTICS_MINT }} />
                  Больше 30 сек
                </span>
                </>}
                {focusedPlatform ? (
                  <button
                    type="button"
                    onClick={() => setFocusedPlatform("")}
                    className="font-semibold text-[#b79bff] hover:text-white"
                  >
                    Все площадки
                  </button>
                ) : null}
              </span>
            }
          >
            {overviewState.loading ? (
              <SkeletonBlock className="h-[260px] w-full sm:h-[300px]" />
            ) : chartData.length < 2 ? (
              <p className="py-16 text-center text-[14px] text-white/55">
                График появится после нескольких ежедневных отчётов.
              </p>
            ) : showPlatforms ? (
              <AnalyticsPlatformsChart data={platformsData} series={platformSeries} />
            ) : (
              <AnalyticsLineChart
                data={chartData}
                primaryColor={focusedPlatform ? platformColor(focusedPlatform) : ANALYTICS_PURPLE}
              />
            )}
          </AnalyticsCard>

          <div className="grid gap-4 lg:grid-cols-2">
            <AnalyticsCard title="Площадки" hint="Нажмите, чтобы показать на графике">
              {overviewState.loading ? (
                <div className="space-y-2">
                  <SkeletonBlock className="h-3 w-full rounded-full" />
                  <SkeletonBlock className="h-9 w-full" />
                  <SkeletonBlock className="h-9 w-full" />
                </div>
              ) : platforms.length === 0 ? (
                <p className="text-[14px] text-white/55">По площадкам пока нет данных.</p>
              ) : (
                <>
                  <div className="mb-3 flex h-3 gap-[3px] overflow-hidden rounded-full">
                    {platforms.map((item) => (
                      <span
                        key={item.platform}
                        className={cn(
                          "h-full transition-opacity",
                          focusedPlatform && focusedPlatform !== item.platform && "opacity-30"
                        )}
                        style={{ flexGrow: Math.max(item.share_percent, 0.5), backgroundColor: platformColor(item.platform) }}
                      />
                    ))}
                  </div>
                  {platforms.map((item) => (
                    <ShareRow
                      key={item.platform}
                      label={item.platform}
                      icon={<PlatformIcon platform={item.platform} /> }
                      scale={Math.max(...platforms.map((entry) => entry.share_percent))}
                      value={item.streams}
                      share={item.share_percent}
                      color={platformColor(item.platform)}
                      active={focusedPlatform === item.platform}
                      onClick={() => setFocusedPlatform((prev) => (prev === item.platform ? "" : item.platform))}
                    />
                  ))}
                </>
              )}
            </AnalyticsCard>

            <AnalyticsCard title="Страны" hint="Доля прослушиваний за период">
              {countriesState.loading ? (
                <div className="space-y-2">
                  <SkeletonBlock className="h-9 w-full" />
                  <SkeletonBlock className="h-9 w-full" />
                </div>
              ) : countriesState.error ? (
                <p className="text-[14px] text-rose-300">{countriesState.error}</p>
              ) : countryRows.length === 0 ? (
                <p className="text-[14px] text-white/55">По странам пока нет данных.</p>
              ) : (
                countryRows.slice(0, 8).map((item) => (
                  <ShareRow
                    key={item.country}
                    label={formatCountryName(item.country)}
                    value={item.streams}
                    share={countryTotal > 0 ? (item.streams / countryTotal) * 100 : 0}
                    color="#3b8fd6"
                    scale={countryTotal > 0 ? (Math.max(...countryRows.map((entry) => entry.streams)) / countryTotal) * 100 : undefined}
                    hideValue
                  />
                ))
              )}
            </AnalyticsCard>
          </div>

          <AnalyticsAudienceSection data={audienceState.data} loading={audienceState.loading} />

          <AnalyticsTableCard filters={filters} onSelectRelease={handleSelectRelease} />
        </div>
      )}
    </DashboardShell>
  );
}
