"use client";

import * as React from "react";
import { CalendarPlus, Check, CheckCircle2, ChevronLeft, ChevronRight, Loader2 } from "lucide-react";

import { formatRubles, type StudioDiscount, type StudioService, studioSlotPrice } from "@/lib/partner-studio";
import { cn } from "@/lib/utils";

import { dateTitle, formatDuration, groupByDay, monthGrid, monthTitle, moscowToday, shiftMonth, slotMinutes, slotTimeRange, WEEKDAYS } from "./studio-ui";

type Slot = { id: string; startsAt: string; endsAt: string };

const fieldClass =
  "h-12 w-full rounded-xl border border-white/[0.12] bg-black/30 px-4 text-[15px] text-white outline-none placeholder:text-white/35 focus:border-white/30";

const CONTACT_FIELDS = [
  { key: "telegram", label: "Telegram", placeholder: "@username", inputMode: "text" },
  { key: "vk", label: "ВКонтакте", placeholder: "vk.com/username", inputMode: "text" },
  { key: "phone", label: "Телефон", placeholder: "+7 900 000-00-00", inputMode: "tel" }
] as const;
type ContactKey = (typeof CONTACT_FIELDS)[number]["key"];

/** An .ics file so the artist can put the session into their own calendar. */
function calendarFile(slot: Slot, title: string, location: string): string {
  const stamp = (iso: string) => iso.replace(/[-:]/gu, "").replace(/\.\d{3}/u, "");
  const escape = (value: string) => value.replace(/[\\,;]/gu, (char) => `\\${char}`).replace(/\n/gu, "\\n");
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//ICECREAMMUSIC//Studio//RU",
    "BEGIN:VEVENT",
    `UID:${slot.id}@icecreammusic.net`,
    `DTSTAMP:${stamp(new Date().toISOString())}`,
    `DTSTART:${stamp(slot.startsAt)}`,
    `DTEND:${stamp(slot.endsAt)}`,
    `SUMMARY:${escape(`Студия: ${title}`)}`,
    location ? `LOCATION:${escape(location)}` : "",
    "END:VEVENT",
    "END:VCALENDAR"
  ].filter(Boolean);
  return `data:text/calendar;charset=utf-8,${encodeURIComponent(lines.join("\r\n"))}`;
}

/** Pick a day on the calendar, then a time, then leave who you are and how to reach you. */
export function StudioBookingForm({
  slug,
  slots,
  accent,
  studioTitle,
  address,
  pricing,
  services
}: {
  slug: string;
  slots: Slot[];
  accent: string;
  studioTitle: string;
  address: string;
  pricing: { pricePerHour: number; discounts: StudioDiscount[] };
  services: StudioService[];
}) {
  const byDay = React.useMemo(() => groupByDay(slots), [slots]);
  const firstDay = slots[0] ? [...byDay.keys()][0] : moscowToday();
  const [month, setMonth] = React.useState(firstDay.slice(0, 7));
  const [day, setDay] = React.useState<string | null>(slots[0] ? firstDay : null);
  const [selected, setSelected] = React.useState<string | null>(null);
  const [form, setForm] = React.useState({ artist: "", name: "", comment: "", website: "" });
  const [contacts, setContacts] = React.useState<Record<ContactKey, string>>({ telegram: "", vk: "", phone: "" });
  const hasContact = Object.values(contacts).some((value) => value.trim().length > 0);
  const [picked, setPicked] = React.useState<string[]>([]);
  const [sending, setSending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [done, setDone] = React.useState<{ when: string; slot: Slot } | null>(null);

  const today = moscowToday();
  const daySlots = day ? byDay.get(day) ?? [] : [];
  const slot = slots.find((item) => item.id === selected) ?? null;
  const price = slot ? studioSlotPrice(pricing, slotMinutes(slot)) : null;
  const lastMonth = slots.length > 0 ? slots[slots.length - 1].startsAt.slice(0, 7) : month;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!slot || sending) return;
    if (!hasContact) {
      setError("Оставьте хотя бы один контакт: Telegram, ВКонтакте или телефон.");
      return;
    }
    setSending(true);
    setError(null);
    try {
      const response = await fetch(`/api/studio/${slug}/book`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slotId: slot.id, ...form, contacts, services: picked })
      });
      const payload = (await response.json().catch(() => null)) as { when?: string; error?: string } | null;
      if (!response.ok) throw new Error(payload?.error ?? "Не удалось записаться.");
      setDone({ when: payload?.when ?? slotTimeRange(slot), slot });
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "Не удалось записаться.");
    } finally {
      setSending(false);
    }
  };

  if (done) {
    return (
      <div className="rounded-[26px] border border-emerald-300/20 bg-emerald-400/[0.07] px-6 py-10 text-center">
        <CheckCircle2 className="mx-auto h-11 w-11 text-emerald-300" />
        <p className="mt-4 text-[20px] font-semibold">Заявка отправлена</p>
        <p className="mt-1 text-[15px] text-white/80">{done.when}</p>
        <p className="mx-auto mt-3 max-w-[320px] text-[14px] text-white/60">Студия получила уведомление и свяжется с вами, чтобы подтвердить запись.</p>
        <a
          href={calendarFile(done.slot, studioTitle, address)}
          download="studio.ics"
          className="mt-6 inline-flex h-11 items-center gap-2 rounded-xl border border-white/15 bg-white/[0.08] px-5 text-[14px] font-semibold text-white hover:bg-white/[0.14]"
        >
          <CalendarPlus className="h-4 w-4" />
          Добавить в календарь
        </a>
      </div>
    );
  }

  if (slots.length === 0) {
    return (
      <p className="rounded-[26px] border border-white/10 bg-white/[0.04] px-5 py-8 text-center text-[14.5px] text-white/65">
        Свободных окон пока нет. Загляните позже или напишите студии напрямую.
      </p>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-4 rounded-[26px] border border-white/[0.08] bg-white/[0.035] p-4 sm:p-5">
      <div>
        <div className="flex items-center justify-between gap-2">
          <p className="whitespace-nowrap text-[16px] font-semibold sm:text-[17px]">
            <Step n={1} accent={accent} />
            Выберите день
          </p>
          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label="Предыдущий месяц"
              disabled={month <= today.slice(0, 7)}
              onClick={() => setMonth((value) => shiftMonth(value, -1))}
              className="grid h-8 w-8 place-items-center rounded-lg text-white/60 hover:bg-white/[0.06] disabled:opacity-30"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="min-w-[100px] whitespace-nowrap text-center text-[13px] font-semibold capitalize text-white/75 sm:min-w-[118px] sm:text-[13.5px]">{monthTitle(month)}</span>
            <button
              type="button"
              aria-label="Следующий месяц"
              disabled={month >= lastMonth}
              onClick={() => setMonth((value) => shiftMonth(value, 1))}
              className="grid h-8 w-8 place-items-center rounded-lg text-white/60 hover:bg-white/[0.06] disabled:opacity-30"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
        <div className="mt-3 grid grid-cols-7 gap-1 text-center text-[11px] font-semibold uppercase text-white/35">
          {WEEKDAYS.map((label) => (
            <span key={label}>{label}</span>
          ))}
        </div>
        <div className="mt-1 space-y-1">
          {monthGrid(month).map((week, index) => (
            <div key={index} className="grid grid-cols-7 gap-1">
              {week.map((date, cell) => {
                if (!date) return <span key={cell} />;
                const count = byDay.get(date)?.length ?? 0;
                const active = date === day;
                return (
                  <button
                    key={date}
                    type="button"
                    disabled={count === 0}
                    onClick={() => {
                      setDay(date);
                      setSelected(null);
                    }}
                    className={cn(
                      "relative h-11 rounded-xl text-[14px] font-semibold tabular-nums transition",
                      count === 0 ? "text-white/20" : active ? "text-white" : "bg-white/[0.06] text-white hover:bg-white/[0.12]"
                    )}
                    style={active ? { background: accent } : undefined}
                  >
                    {Number(date.slice(8))}
                    {count > 0 && !active ? <span className="absolute bottom-1.5 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full" style={{ background: accent }} /> : null}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </div>

      {day ? (
        <div>
          <p className="text-[17px] font-semibold">
            <Step n={2} accent={accent} />
            <span>{dateTitle(day).replace(/^./u, (letter) => letter.toUpperCase())}</span>
          </p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            {daySlots.map((item) => {
              const itemPrice = studioSlotPrice(pricing, slotMinutes(item));
              const active = item.id === selected;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSelected(item.id)}
                  className={cn("rounded-2xl border px-3 py-2.5 text-left transition", active ? "border-transparent text-white" : "border-white/[0.1] bg-black/20 hover:border-white/30")}
                  style={active ? { background: accent } : undefined}
                >
                  <span className="block text-[15px] font-semibold tabular-nums">{slotTimeRange(item)}</span>
                  <span className={cn("block text-[12px]", active ? "text-white/85" : "text-white/50")}>
                    {formatDuration(slotMinutes(item))}
                    {itemPrice ? ` · ${formatRubles(itemPrice.total)}` : ""}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      {slot ? (
        <div className="space-y-3">
          <p className="text-[17px] font-semibold">
            <Step n={3} accent={accent} />
            Кто приходит
          </p>
          <input
            value={form.artist}
            onChange={(event) => setForm((current) => ({ ...current, artist: event.target.value }))}
            placeholder="Артист или проект (как вас подписать)"
            className={fieldClass}
            maxLength={80}
          />
          <input
            value={form.name}
            onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
            placeholder="Ваше имя"
            className={fieldClass}
            required
            maxLength={80}
          />
          <div className="rounded-2xl border border-white/[0.08] bg-black/15 p-3">
            <p className="text-[13.5px] font-semibold text-white/85">Как с вами связаться</p>
            <p className="mb-2.5 text-[12.5px] text-white/50">Заполните хотя бы одно поле — можно все.</p>
            <div className="space-y-2">
              {CONTACT_FIELDS.map((field) => (
                <label key={field.key} className="flex items-center gap-2">
                  <span className="w-[86px] shrink-0 text-[13px] text-white/60">{field.label}</span>
                  <input
                    value={contacts[field.key]}
                    onChange={(event) => setContacts((current) => ({ ...current, [field.key]: event.target.value }))}
                    placeholder={field.placeholder}
                    inputMode={field.inputMode}
                    autoComplete={field.key === "phone" ? "tel" : "off"}
                    className={cn(fieldClass, "min-w-0 flex-1")}
                    maxLength={field.key === "vk" ? 100 : 60}
                  />
                </label>
              ))}
            </div>
          </div>
          {services.length > 0 ? (
            <div>
              <p className="mb-1.5 text-[13px] text-white/55">Что нужно, кроме записи</p>
              <div className="flex flex-wrap gap-1.5">
                {services.map((service) => {
                  const on = picked.includes(service.title);
                  return (
                    <button
                      key={service.id}
                      type="button"
                      onClick={() => setPicked((current) => (on ? current.filter((item) => item !== service.title) : [...current, service.title]))}
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-[13px] transition",
                        on ? "border-white/40 bg-white/[0.12] text-white" : "border-white/[0.1] text-white/70 hover:text-white"
                      )}
                    >
                      {on ? <Check className="h-3.5 w-3.5" /> : null}
                      {service.title}
                      {service.price ? <span className="text-white/45">· {service.price}</span> : null}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}
          <textarea
            value={form.comment}
            onChange={(event) => setForm((current) => ({ ...current, comment: event.target.value }))}
            placeholder="Что будем писать? Сколько человек придёт? (необязательно)"
            rows={3}
            maxLength={500}
            className={cn(fieldClass, "h-auto py-3")}
          />
          <input
            tabIndex={-1}
            autoComplete="off"
            aria-hidden
            value={form.website}
            onChange={(event) => setForm((current) => ({ ...current, website: event.target.value }))}
            className="hidden"
          />

          {price ? (
            <div className="flex items-end justify-between rounded-2xl border border-white/[0.08] bg-black/25 px-4 py-3">
              <div>
                <p className="text-[12.5px] text-white/50">Студия, {formatDuration(slotMinutes(slot))}</p>
                {price.discount ? <p className="text-[12.5px] text-emerald-300">Скидка «{price.discount.title}» −{price.discount.percent}%</p> : null}
              </div>
              <div className="text-right">
                {price.discount ? <p className="text-[13px] text-white/40 line-through">{formatRubles(price.full)}</p> : null}
                <p className="text-[22px] font-bold leading-none">{formatRubles(price.total)}</p>
              </div>
            </div>
          ) : null}

          {error ? <p className="text-[14px] text-rose-300">{error}</p> : null}
          <button
            type="submit"
            disabled={sending}
            className="inline-flex h-13 w-full items-center justify-center gap-2 rounded-2xl py-3.5 text-[15.5px] font-semibold text-white transition hover:opacity-90 disabled:opacity-50"
            style={{ background: accent }}
          >
            {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            Записаться · {slotTimeRange(slot)}
          </button>
          <p className="text-center text-[12px] text-white/40">Оплата и детали — напрямую со студией после подтверждения.</p>
        </div>
      ) : day ? (
        <p className="text-center text-[13px] text-white/45">Выберите время — и останется оставить контакт.</p>
      ) : null}
    </form>
  );
}

function Step({ n, accent }: { n: number; accent: string }) {
  return (
    <span className="mr-2 inline-grid h-6 w-6 place-items-center rounded-full align-[2px] text-[12px] font-bold text-white" style={{ background: accent }}>
      {n}
    </span>
  );
}
