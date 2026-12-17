/**
 * Personal records from real data. A record whose source is unavailable is left out — never shown as 0.
 */
import { COUNTRIES } from "@/lib/countries";

import type { ArtistRaw } from "./metrics-artist";
import { uniqueReleased } from "./metrics-artist";
import type { PartnerRaw } from "./metrics-partner";
import { normalizeCountry } from "./regions";
import { completedMonths, completedWeeks, growthStreakMetric, monthKey } from "./series";

export interface CareerRecord {
  key: string;
  label: string;
  value: string;
  detail?: string;
  /** Hidden by the privacy setting for listening statistics / geography. */
  privacy?: "streams" | "geography";
}

const fmt = (value: number) => new Intl.NumberFormat("ru-RU").format(Math.round(value));
const MONTHS = ["январь", "февраль", "март", "апрель", "май", "июнь", "июль", "август", "сентябрь", "октябрь", "ноябрь", "декабрь"];
const monthLabel = (key: string) => {
  const [year, month] = key.split("-").map(Number);
  return `${MONTHS[month - 1]} ${year}`;
};
const dayLabel = (date: Date) => date.toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const countryName = (code: string) => COUNTRIES.find((country) => country.code === code)?.name ?? code;

export function buildArtistRecords(raw: ArtistRaw, now: Date): CareerRecord[] {
  const records: CareerRecord[] = [];
  const released = uniqueReleased(raw.releases, now);
  const releaseTitle = new Map(raw.releases.map((release) => [release.id, release.title]));

  if (raw.trackMonths && raw.trackMonths.length) {
    const totals = new Map<string, { streams: number; releaseId: string }>();
    for (const row of raw.trackMonths) {
      const current = totals.get(row.isrc) ?? { streams: 0, releaseId: row.releaseId };
      totals.set(row.isrc, { streams: current.streams + row.streams, releaseId: current.releaseId });
    }
    const [isrc, best] = [...totals.entries()].sort((a, b) => b[1].streams - a[1].streams)[0];
    const title = raw.tracks.find((track) => track.isrc?.toUpperCase() === isrc)?.title ?? isrc;
    records.push({ key: "top_track", label: "Самый популярный трек", value: title, detail: `${fmt(best.streams)} прослушиваний`, privacy: "streams" });
  }
  if (raw.releaseStreams && raw.releaseStreams.length) {
    const best = [...raw.releaseStreams].sort((a, b) => b.streams - a.streams)[0];
    records.push({ key: "top_release", label: "Самый популярный релиз", value: releaseTitle.get(best.releaseId) ?? "Релиз", detail: `${fmt(best.streams)} прослушиваний`, privacy: "streams" });
  }
  if (raw.streamDays && raw.streamDays.length) {
    const bestDay = [...raw.streamDays].sort((a, b) => b.streams - a.streams)[0];
    records.push({ key: "best_day", label: "Лучший день", value: `${fmt(bestDay.streams)} прослушиваний`, detail: dayLabel(bestDay.day), privacy: "streams" });
    const weeks = completedWeeks(raw.streamDays, now);
    if (weeks.length) {
      const bestWeek = [...weeks].sort((a, b) => b.streams - a.streams)[0];
      records.push({ key: "best_week", label: "Лучшая неделя", value: `${fmt(bestWeek.streams)} прослушиваний`, detail: `неделя с ${dayLabel(bestWeek.start)}`, privacy: "streams" });
    }
    const months = completedMonths(raw.streamDays, now);
    if (months.length) {
      const bestMonth = [...months].sort((a, b) => b.streams - a.streams)[0];
      records.push({ key: "best_month", label: "Лучший месяц", value: `${fmt(bestMonth.streams)} прослушиваний`, detail: monthLabel(bestMonth.key), privacy: "streams" });
      const byKey = new Map(months.map((month) => [month.key, month.streams]));
      let bestGrowth: { key: string; pct: number } | null = null;
      for (const month of months) {
        const [year, number] = month.key.split("-").map(Number);
        const previous = byKey.get(monthKey(new Date(Date.UTC(year, number - 2, 1))));
        // Growth from a tiny base says nothing: at least 100 listens the month before.
        if (!previous || previous < 100) continue;
        const pct = ((month.streams - previous) / previous) * 100;
        if (pct > 0 && (!bestGrowth || pct > bestGrowth.pct)) bestGrowth = { key: month.key, pct };
      }
      if (bestGrowth) records.push({ key: "best_growth", label: "Максимальный месячный рост", value: `+${fmt(bestGrowth.pct)}%`, detail: monthLabel(bestGrowth.key), privacy: "streams" });
      const streak = growthStreakMetric(months, 1).value;
      if (streak > 0) records.push({ key: "growth_streak", label: "Самый долгий рост", value: `${streak} мес. подряд`, privacy: "streams" });
    }
  }
  if (raw.countryStreams && raw.countryStreams.length) {
    const byCountry = new Map<string, number>();
    for (const row of raw.countryStreams) {
      const code = normalizeCountry(row.country);
      if (code) byCountry.set(code, (byCountry.get(code) ?? 0) + row.streams);
    }
    if (byCountry.size) {
      const [code, streams] = [...byCountry.entries()].sort((a, b) => b[1] - a[1])[0];
      records.push({ key: "top_market", label: "Самый успешный рынок", value: countryName(code), detail: `${fmt(streams)} прослушиваний`, privacy: "geography" });
      records.push({ key: "countries", label: "Страны слушателей", value: fmt([...byCountry.values()].filter((value) => value > 0).length), privacy: "geography" });
    }
  }
  if (released.length) records.push({ key: "released", label: "Выпущено релизов", value: fmt(released.length) });
  return records;
}

export function buildPartnerRecords(raw: PartnerRaw): CareerRecord[] {
  const records: CareerRecord[] = [];
  const perMonth = (dates: Date[]) => {
    const counts = new Map<string, number>();
    for (const date of dates) counts.set(monthKey(date), (counts.get(monthKey(date)) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1])[0] ?? null;
  };
  if (raw.projects) {
    const completed = raw.projects.filter((project) => project.status === "completed" && project.clientApprovedAt && project.clientUserId !== raw.account.userId);
    const best = perMonth(completed.map((project) => project.clientApprovedAt!));
    if (best) records.push({ key: "best_projects_month", label: "Больше всего проектов за месяц", value: fmt(best[1]), detail: monthLabel(best[0]) });
  }
  if (raw.requests) {
    const valid = raw.requests.filter((request) => request.valid && request.confirmedAt);
    records.push({ key: "confirmed_clients", label: "Подтверждённые клиенты", value: fmt(new Set(valid.map((request) => request.clientKey)).size) });
    const best = perMonth(valid.map((request) => request.confirmedAt!));
    if (best) {
      records.push({ key: "best_requests_month", label: "Больше всего заявок за месяц", value: fmt(best[1]), detail: monthLabel(best[0]) });
      records.push({ key: "most_active_month", label: "Самый активный месяц", value: monthLabel(best[0]) });
    }
    const byClient = new Map<string, number>();
    for (const request of valid.filter((item) => item.status === "completed")) byClient.set(request.clientKey, (byClient.get(request.clientKey) ?? 0) + 1);
    const services = new Map<string, number>();
    for (const request of valid) if (request.service?.trim()) services.set(request.service.trim(), (services.get(request.service.trim()) ?? 0) + 1);
    const topService = [...services.entries()].sort((a, b) => b[1] - a[1])[0];
    if (topService) records.push({ key: "top_service", label: "Самая популярная услуга", value: topService[0], detail: `${fmt(topService[1])} заявок` });
    records.push({ key: "repeat_clients", label: "Постоянные клиенты", value: fmt([...byClient.values()].filter((count) => count >= 2).length) });
  }
  if (raw.projects && raw.clientReleases) {
    const linked = new Set(raw.projects.map((project) => project.releaseId).filter(Boolean) as string[]);
    const released = uniqueReleased(raw.clientReleases.filter((release) => linked.has(release.id)), new Date());
    const best = perMonth(released.map((release) => release.startDate));
    if (best) records.push({ key: "best_client_releases_month", label: "Больше всего релизов клиентов за месяц", value: fmt(best[1]), detail: monthLabel(best[0]) });
  }
  return records;
}
