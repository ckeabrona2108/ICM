import type { AnalyticsAiResponse, AnalyticsContext } from "@/lib/analytics-ai-service";

/** A light model sometimes invents a share («93% из России» when it is 74%). These are the real ones. */
function knownPercents(context: AnalyticsContext): number[] {
  const known: number[] = [];
  const addShares = (values: number[], total: number) => {
    if (total <= 0) return;
    let running = 0;
    for (const value of values) {
      running += value;
      // Alone and together with the ones above it: «две площадки дают 68%».
      known.push((value / total) * 100, (running / total) * 100, 100 - (value / total) * 100);
    }
  };
  const lists = [context.top_releases, context.top_tracks, context.top_countries, context.top_platforms, context.genre_performance];
  for (const list of lists) {
    addShares(list.map((item) => item.streams), context.overview.total_streams);
    addShares(list.map((item) => item.pay_streams), context.overview.total_pay_streams);
    for (const item of list) {
      const change = "change_percent" in item ? item.change_percent : item.avg_change_percent;
      if (change !== null) known.push(Math.abs(change));
      if (item.streams > 0) known.push((item.pay_streams / item.streams) * 100);
    }
  }
  for (const group of Object.values(context.audience)) {
    addShares(group.map((item) => item.streams), group.reduce((sum, item) => sum + item.streams, 0));
  }
  if (context.overview.streams_change_percent !== null) known.push(Math.abs(context.overview.streams_change_percent));
  if (context.overview.total_streams > 0) known.push((context.overview.total_pay_streams / context.overview.total_streams) * 100);
  return known;
}

/** Drops the points whose percent is not in the artist's data and names long plays properly. */
export function keepTrueFacts(response: AnalyticsAiResponse, context: AnalyticsContext): AnalyticsAiResponse {
  const known = knownPercents(context);
  const isTrue = (text: string) =>
    [...text.matchAll(/(\d+(?:[.,]\d+)?)\s?%/gu)].every((match) => {
      const value = Number(match[1].replace(",", "."));
      return known.some((real) => Math.abs(real - value) <= 1);
    });
  const words = (text: string) =>
    text.replace(/платны(е|х) прослушивани(я|й)/giu, (_all, _ending, noun: string) => `прослушивани${noun} больше 30 секунд`);
  const point = <T extends { title: string; details: string }>(item: T): T => ({ ...item, title: words(item.title), details: words(item.details) });
  const holds = (item: { title: string; details: string }) => isTrue(`${item.title} ${item.details}`);

  const summary = response.summary
    .split(/(?<=[.!?])\s+(?=[«\p{Lu}])/u)
    .filter(isTrue)
    .join(" ");
  return {
    ...response,
    summary: words(summary) || `За ${context.period_days} дней ${context.overview.total_streams.toLocaleString("ru-RU")} прослушиваний.`,
    key_findings: response.key_findings.filter(holds).map(point),
    recommendations: response.recommendations.filter(holds).map(point),
    risks: response.risks.filter(holds).map(point),
    next_steps: response.next_steps.filter(isTrue).map(words)
  };
}
