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
