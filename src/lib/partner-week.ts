import { z } from "zod";

export const weekdays = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];
const clock = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/u, "Укажите время в формате ЧЧ:ММ.");
export const scheduleSchema = z.object({
  timezone: z.string().trim().min(1).max(64).refine((timeZone) => {
    try {
      new Intl.DateTimeFormat("ru", { timeZone });
      return true;
    } catch { return false; }
  }, "Выберите часовой пояс."),
  days: z.array(z.object({ start: clock, end: clock })
    .refine(({ start, end }) => start < end, "Начало работы должно быть раньше окончания.").nullable()).length(7),
  appointment: z.boolean(),
  urgent: z.boolean(),
  response: z.string().trim().max(80),
  turnaround: z.string().trim().max(120)
});
export type PartnerSchedule = z.infer<typeof scheduleSchema>;

export function defaultWeek(): PartnerSchedule {
  return {
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/Moscow",
    days: weekdays.map((_, day) => day < 5 ? { start: "10:00", end: "19:00" } : null),
    appointment: false, urgent: false, response: "", turnaround: ""
  };
}

export function inPartnerWeek(schedule: PartnerSchedule, now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: schedule.timezone, weekday: "short", hourCycle: "h23", hour: "2-digit", minute: "2-digit"
  }).formatToParts(now);
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  const day = schedule.days[["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(part("weekday"))];
  const time = part("hour") + ":" + part("minute");
  return !!day && time >= day.start && time < day.end;
}

/** Time zones artists and studios actually pick, with Russian city names. Any other zone still works. */
export const COMMON_ZONES: ReadonlyArray<readonly [string, string]> = [
  ["Europe/Kaliningrad", "Калининград"], ["Europe/Moscow", "Москва"], ["Europe/Samara", "Самара"],
  ["Asia/Yekaterinburg", "Екатеринбург"], ["Asia/Omsk", "Омск"], ["Asia/Novosibirsk", "Новосибирск"],
  ["Asia/Krasnoyarsk", "Красноярск"], ["Asia/Irkutsk", "Иркутск"], ["Asia/Yakutsk", "Якутск"],
  ["Asia/Vladivostok", "Владивосток"], ["Asia/Magadan", "Магадан"], ["Asia/Kamchatka", "Камчатка"],
  ["Europe/Minsk", "Минск"], ["Europe/Kyiv", "Киев"], ["Asia/Almaty", "Алматы"], ["Asia/Tashkent", "Ташкент"],
  ["Asia/Bishkek", "Бишкек"], ["Asia/Tbilisi", "Тбилиси"], ["Asia/Yerevan", "Ереван"], ["Asia/Baku", "Баку"],
  ["Europe/Istanbul", "Стамбул"], ["Asia/Dubai", "Дубай"], ["Europe/Berlin", "Берлин"], ["Europe/Madrid", "Мадрид"],
  ["Europe/Paris", "Париж"], ["Europe/London", "Лондон"], ["America/New_York", "Нью-Йорк"], ["America/Los_Angeles", "Лос-Анджелес"]
];

/** «Москва · UTC+3»; an unknown zone shows its last part («Lisbon · UTC+0»). */
export function zoneLabel(timeZone: string, now = new Date()): string {
  const city = COMMON_ZONES.find(([zone]) => zone === timeZone)?.[1] ?? timeZone.split("/").pop()!.replace(/_/g, " ");
  try {
    const offset = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "shortOffset" })
      .formatToParts(now).find((p) => p.type === "timeZoneName")?.value.replace("GMT", "UTC") ?? "";
    return city + (offset ? " · " + (offset === "UTC" ? "UTC+0" : offset) : "");
  } catch { return city; }
}

/** «Пн–Пт 10:00–19:00, Сб 12:00–16:00»: days with the same hours are grouped, runs are joined with a dash. */
export function weekSummary(days: PartnerSchedule["days"]): string {
  const groups: Array<{ hours: string; idx: number[] }> = [];
  days.forEach((day, i) => {
    if (!day) return;
    const hours = day.start + "–" + (day.end === "23:59" ? "24:00" : day.end);
    const group = groups.find((g) => g.hours === hours);
    if (group) group.idx.push(i); else groups.push({ hours, idx: [i] });
  });
  if (!groups.length) return "Все дни выходные";
  return groups.map(({ hours, idx }) => {
    const runs: string[] = [];
    for (let k = 0; k < idx.length; k++) {
      let end = k;
      while (end + 1 < idx.length && idx[end + 1] === idx[end] + 1) end++;
      runs.push(end - k >= 2 ? weekdays[idx[k]] + "–" + weekdays[idx[end]] : idx.slice(k, end + 1).map((d) => weekdays[d]).join(", "));
      k = end;
    }
    return (idx.length === 7 ? "Каждый день" : runs.join(", ")) + " " + hours;
  }).join(", ");
}
