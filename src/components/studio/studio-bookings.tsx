"use client";

import * as React from "react";
import { Check, Loader2, MessageSquareText, Phone, StickyNote, UserCheck, Users, UserX, X } from "lucide-react";

import { formatRubles, type PartnerStudioSettings, type StudioSlot, studioSlotPrice } from "@/lib/partner-studio";
import { cn } from "@/lib/utils";

import { formatDuration, sendJson, slotMinutes, slotTimeRange, splitBookingContacts } from "./studio-ui";

type Filter = "new" | "upcoming" | "past" | "all";

const STATUS: Record<Exclude<StudioSlot["status"], "free">, { label: string; className: string }> = {
  booked: { label: "Ждёт ответа", className: "bg-amber-400/12 text-amber-200" },
  confirmed: { label: "Подтверждена", className: "bg-emerald-400/12 text-emerald-300" },
  done: { label: "Сессия прошла", className: "bg-sky-400/12 text-sky-200" },
  no_show: { label: "Не пришли", className: "bg-rose-400/12 text-rose-200" }
};

/**
 * Who booked the studio: new requests to answer, upcoming sessions and past ones to mark as held or
 * missed, with a private note on each artist and the regulars counted by visits.
 */
export function StudioBookings({
  slots,
  settings,
  accent,
  focusId,
  onSlots,
  onMessage
}: {
  slots: StudioSlot[];
  settings: PartnerStudioSettings;
  accent: string;
  focusId: string | null;
  onSlots: (slots: StudioSlot[]) => void;
  onMessage: (message: { ok: boolean; text: string } | null) => void;
}) {
  const now = new Date().toISOString();
  const bookings = slots.filter((slot) => slot.status !== "free");
  const fresh = bookings.filter((slot) => slot.status === "booked" && slot.endsAt >= now);
  const upcoming = bookings.filter((slot) => slot.status === "confirmed" && slot.endsAt >= now);
  const past = bookings.filter((slot) => slot.startsAt < now && !(slot.status === "booked" && slot.endsAt >= now)).reverse();
  const [filter, setFilter] = React.useState<Filter>(fresh.length > 0 ? "new" : "upcoming");

  React.useEffect(() => {
    if (!focusId) return;
    const slot = slots.find((item) => item.id === focusId);
    if (!slot) return;
    setFilter(slot.status === "booked" && slot.endsAt >= now ? "new" : slot.startsAt < now ? "past" : "upcoming");
    window.setTimeout(() => document.getElementById(`booking-${focusId}`)?.scrollIntoView({ behavior: "smooth", block: "center" }), 60);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when another booking is focused
  }, [focusId]);

  const list = filter === "new" ? fresh : filter === "upcoming" ? upcoming : filter === "past" ? past : [...bookings].reverse();

  const regulars = React.useMemo(() => {
    const map = new Map<string, { name: string; contact: string; visits: number; last: string }>();
    for (const slot of bookings) {
      if (slot.status === "no_show") continue;
      const key = (slot.artistName || slot.clientName || "").toLowerCase();
      if (!key) continue;
      const current = map.get(key);
      map.set(key, {
        name: slot.artistName || slot.clientName || "",
        contact: slot.clientContact ?? "",
        visits: (current?.visits ?? 0) + 1,
        last: current && current.last > slot.startsAt ? current.last : slot.startsAt
      });
    }
    return [...map.values()].filter((item) => item.visits > 1).sort((a, b) => b.visits - a.visits).slice(0, 6);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- derived from slots
  }, [slots]);

  const tabs: Array<{ id: Filter; label: string; count: number }> = [
    { id: "new", label: "Новые", count: fresh.length },
    { id: "upcoming", label: "Предстоящие", count: upcoming.length },
    { id: "past", label: "Прошедшие", count: past.length },
    { id: "all", label: "Все", count: bookings.length }
  ];

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_300px]">
      <div>
        <div className="flex flex-wrap gap-1.5">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={cn(
                "inline-flex h-9 items-center gap-2 rounded-xl border px-3.5 text-[13px] font-semibold transition",
                filter === tab.id ? "border-transparent text-white" : "border-white/[0.1] text-white/60 hover:text-white"
              )}
              style={filter === tab.id ? { background: accent } : undefined}
            >
              {tab.label}
              <span className={cn("rounded-full px-1.5 text-[11px] tabular-nums", filter === tab.id ? "bg-black/25" : "bg-white/[0.07]")}>{tab.count}</span>
            </button>
          ))}
        </div>

        <div className="mt-3 space-y-2.5">
          {list.length === 0 ? (
            <p className="rounded-[22px] border border-white/[0.07] bg-white/[0.03] px-5 py-8 text-center text-[13.5px] text-white/50">
              {filter === "new"
                ? "Новых записей нет. Как только артист запишется, придёт уведомление в кабинет, на почту и в Telegram."
                : filter === "upcoming"
                  ? "Подтверждённых сессий впереди нет."
                  : "Здесь пока пусто."}
            </p>
          ) : (
            list.map((slot) => (
              <BookingCard key={slot.id} slot={slot} settings={settings} accent={accent} focused={slot.id === focusId} onSlots={onSlots} onMessage={onMessage} />
            ))
          )}
        </div>
      </div>

      <aside className="h-fit rounded-[22px] border border-white/[0.07] bg-white/[0.03] p-4">
        <h3 className="flex items-center gap-2 text-[14.5px] font-semibold text-white">
          <Users className="h-4 w-4 text-white/50" />
          Постоянные артисты
        </h3>
        {regulars.length === 0 ? (
          <p className="mt-2 text-[12.5px] leading-relaxed text-white/45">Кто придёт больше одного раза, появится здесь — с числом сессий.</p>
        ) : (
          <div className="mt-3 space-y-2">
            {regulars.map((item) => (
              <div key={item.name} className="flex items-center gap-2.5">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-[13px] font-bold text-white" style={{ background: `${accent}55` }}>
                  {item.name.slice(0, 1).toUpperCase()}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13.5px] font-semibold text-white">{item.name}</p>
                  <p className="truncate text-[11.5px] text-white/45">{item.contact}</p>
                </div>
                <span className="rounded-full bg-white/[0.07] px-2 py-0.5 text-[11.5px] font-semibold tabular-nums text-white/75">×{item.visits}</span>
              </div>
            ))}
          </div>
        )}
      </aside>
    </div>
  );
}

function BookingCard({
  slot,
  settings,
  accent,
  focused,
  onSlots,
  onMessage
}: {
  slot: StudioSlot;
  settings: PartnerStudioSettings;
  accent: string;
  focused: boolean;
  onSlots: (slots: StudioSlot[]) => void;
  onMessage: (message: { ok: boolean; text: string } | null) => void;
}) {
  const [busy, setBusy] = React.useState<string | null>(null);
  const [noteOpen, setNoteOpen] = React.useState(false);
  const [note, setNote] = React.useState(slot.partnerNote ?? "");
  const now = new Date().toISOString();
  const started = slot.startsAt <= now;
  const status = slot.status === "free" ? null : STATUS[slot.status];
  const price = studioSlotPrice(settings, slotMinutes(slot));
  const contacts = slot.clientContact ? splitBookingContacts(slot.clientContact) : [];

  const act = async (action: "confirm" | "cancel" | "done" | "no_show" | "note") => {
    if (action === "cancel" && !window.confirm(`Отменить запись ${slot.artistName || slot.clientName || ""}? Окно снова станет свободным — напишите артисту сами.`)) return;
    setBusy(action);
    onMessage(null);
    try {
      const payload = await sendJson<{ slots: StudioSlot[] }>(`/api/partner/studio/slots/${slot.id}`, "PATCH", { action, note });
      onSlots(payload.slots);
      if (action === "note") {
        setNoteOpen(false);
        onMessage({ ok: true, text: "Заметка сохранена." });
      }
    } catch (error) {
      onMessage({ ok: false, text: error instanceof Error ? error.message : "Не удалось изменить запись." });
    } finally {
      setBusy(null);
    }
  };

  return (
    <article
      id={`booking-${slot.id}`}
      className={cn("rounded-[22px] border bg-white/[0.03] p-4 transition sm:p-5", focused ? "border-transparent" : "border-white/[0.07]")}
      style={focused ? { boxShadow: `inset 0 0 0 1.5px ${accent}` } : undefined}
    >
      <div className="flex flex-wrap items-start gap-4">
        <div className="w-[92px] shrink-0 rounded-2xl border border-white/[0.08] bg-black/25 px-2 py-2.5 text-center">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-white/45">
            {new Intl.DateTimeFormat("ru-RU", { weekday: "short", timeZone: "Europe/Moscow" }).format(new Date(slot.startsAt))}
          </p>
          <p className="text-[26px] font-bold leading-none text-white">
            {new Intl.DateTimeFormat("ru-RU", { day: "numeric", timeZone: "Europe/Moscow" }).format(new Date(slot.startsAt))}
          </p>
          <p className="text-[11.5px] text-white/55">
            {new Intl.DateTimeFormat("ru-RU", { month: "short", timeZone: "Europe/Moscow" }).format(new Date(slot.startsAt))}
          </p>
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="text-[17px] font-semibold text-white">{slot.artistName || slot.clientName}</h4>
            {status ? <span className={cn("rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold", status.className)}>{status.label}</span> : null}
          </div>
          <p className="mt-0.5 text-[13px] text-white/60">
            {slotTimeRange(slot)} · {formatDuration(slotMinutes(slot))}
            {slot.artistName && slot.clientName ? ` · ${slot.clientName}` : ""}
            {price ? ` · ${formatRubles(price.total)}${price.discount ? ` (−${price.discount.percent}%)` : ""}` : ""}
          </p>
          {contacts.length > 0 ? (
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <Phone className="h-3.5 w-3.5 text-white/45" />
              {contacts.map((contact) =>
                contact.href ? (
                  <a
                    key={contact.label}
                    href={contact.href}
                    target="_blank"
                    rel="noreferrer"
                    className="rounded-lg border border-white/[0.1] bg-black/20 px-2 py-0.5 text-[13px] font-semibold underline-offset-2 hover:underline"
                    style={{ color: accent }}
                  >
                    {contact.label}
                  </a>
                ) : (
                  <span key={contact.label} className="rounded-lg border border-white/[0.1] bg-black/20 px-2 py-0.5 text-[13px] text-white/85">
                    {contact.label}
                  </span>
                )
              )}
            </div>
          ) : null}
          {slot.services.length > 0 ? (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {slot.services.map((service) => (
                <span key={service} className="rounded-lg border border-white/[0.1] bg-black/20 px-2 py-0.5 text-[12px] text-white/75">
                  {service}
                </span>
              ))}
            </div>
          ) : null}
          {slot.clientComment ? (
            <p className="mt-2 flex gap-1.5 text-[13px] text-white/60">
              <MessageSquareText className="mt-0.5 h-3.5 w-3.5 shrink-0 text-white/35" />«{slot.clientComment}»
            </p>
          ) : null}
          {slot.partnerNote && !noteOpen ? (
            <p className="mt-2 flex gap-1.5 rounded-xl bg-amber-300/[0.07] px-3 py-2 text-[12.5px] text-amber-100/85">
              <StickyNote className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              {slot.partnerNote}
            </p>
          ) : null}
          {noteOpen ? (
            <div className="mt-2 space-y-2">
              <textarea
                value={note}
                onChange={(event) => setNote(event.target.value)}
                rows={2}
                maxLength={500}
                placeholder="Заметка только для вас: что писали, сколько заплатили, договорённости"
                className="w-full rounded-xl border border-white/[0.12] bg-black/25 px-3 py-2 text-[13px] text-white outline-none focus:border-white/30"
              />
              <div className="flex gap-2">
                <SmallButton onClick={() => void act("note")} busy={busy === "note"} tone="accent" accent={accent}>
                  Сохранить
                </SmallButton>
                <SmallButton onClick={() => setNoteOpen(false)}>Отмена</SmallButton>
              </div>
            </div>
          ) : null}
        </div>
      </div>

      <div className="mt-3 flex flex-wrap gap-2 sm:pl-[108px]">
        {slot.status === "booked" && !started ? (
          <SmallButton onClick={() => void act("confirm")} busy={busy === "confirm"} tone="success">
            <Check className="h-4 w-4" />
            Подтвердить
          </SmallButton>
        ) : null}
        {started ? (
          <>
            <SmallButton onClick={() => void act("done")} busy={busy === "done"} active={slot.status === "done"}>
              <UserCheck className="h-4 w-4" />
              Пришёл
            </SmallButton>
            <SmallButton onClick={() => void act("no_show")} busy={busy === "no_show"} active={slot.status === "no_show"}>
              <UserX className="h-4 w-4" />
              Не пришёл
            </SmallButton>
          </>
        ) : null}
        {!noteOpen ? (
          <SmallButton onClick={() => setNoteOpen(true)}>
            <StickyNote className="h-4 w-4" />
            {slot.partnerNote ? "Изменить заметку" : "Заметка"}
          </SmallButton>
        ) : null}
        {!started && (slot.status === "booked" || slot.status === "confirmed") ? (
          <SmallButton onClick={() => void act("cancel")} busy={busy === "cancel"}>
            <X className="h-4 w-4" />
            Отменить
          </SmallButton>
        ) : null}
      </div>
    </article>
  );
}

function SmallButton({
  children,
  onClick,
  busy = false,
  tone = "ghost",
  active = false,
  accent
}: {
  children: React.ReactNode;
  onClick: () => void;
  busy?: boolean;
  tone?: "ghost" | "success" | "accent";
  active?: boolean;
  accent?: string;
}) {
  return (
    <button
      type="button"
      disabled={busy}
      onClick={onClick}
      className={cn(
        "inline-flex h-9 items-center gap-1.5 rounded-xl px-3 text-[13px] font-semibold transition disabled:opacity-60",
        tone === "success" && "bg-emerald-500/90 text-white hover:bg-emerald-500",
        tone === "accent" && "text-white hover:opacity-90",
        tone === "ghost" && (active ? "border border-white/30 bg-white/[0.1] text-white" : "border border-white/[0.12] text-white/75 hover:text-white")
      )}
      style={tone === "accent" ? { background: accent } : undefined}
    >
      {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
      {children}
    </button>
  );
}

