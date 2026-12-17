"use client";

import * as React from "react";
import { CalendarDays, ExternalLink, Inbox, Loader2, Settings2 } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { PartnerCopyButton } from "@/components/dashboard/partner-copy-button";
import type { PartnerStudioSettings, StudioSlot } from "@/lib/partner-studio";
import { cn } from "@/lib/utils";

import { StudioBookings } from "./studio-bookings";
import { StudioCalendar } from "./studio-calendar";
import { StudioSettingsForm } from "./studio-settings-form";
import { sendJson } from "./studio-ui";

type Tab = "calendar" | "bookings" | "settings";

/** The partner's studio section: link and status, then the calendar, the bookings and the studio card. */
export function StudioManager({
  initialSettings,
  initialSlots,
  publicUrl,
  guidedSetup = false,
  brandName,
  logoUrl,
  accent,
  fallbackCover
}: {
  initialSettings: PartnerStudioSettings;
  initialSlots: StudioSlot[];
  publicUrl: string;
  guidedSetup?: boolean;
  brandName: string;
  logoUrl: string | null;
  accent: string;
  fallbackCover: string | null;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const tabParam = searchParams?.get("tab");
  const firstRun = !initialSettings.title;
  const [tab, setTab] = React.useState<Tab>(tabParam === "bookings" || tabParam === "settings" || tabParam === "calendar" ? tabParam : firstRun ? "settings" : "calendar");
  const [saved, setSaved] = React.useState(initialSettings);
  const [settings, setSettings] = React.useState(initialSettings);
  const [slots, setSlots] = React.useState(initialSlots);
  const [saving, setSaving] = React.useState(false);
  const [message, setMessage] = React.useState<{ ok: boolean; text: string } | null>(null);
  const [focusId, setFocusId] = React.useState<string | null>(null);

  const dirty = JSON.stringify(settings) !== JSON.stringify(saved);
  const showBookingControls = !guidedSetup || Boolean(saved.title) || saved.enabled;

  React.useEffect(() => {
    if (!message?.ok) return;
    const timer = window.setTimeout(() => setMessage(null), 4000);
    return () => window.clearTimeout(timer);
  }, [message]);

  const go = (next: Tab) => {
    setTab(next);
    router.replace(`${pathname}?tab=${next}`, { scroll: false });
  };

  /** keepForm: opening or closing the booking keeps unsaved edits of the studio form as they are. */
  const save = async (next: PartnerStudioSettings, okText: string, keepForm = false) => {
    setSaving(true);
    setMessage(null);
    try {
      const payload = await sendJson<{ settings: PartnerStudioSettings }>("/api/partner/studio", "PUT", next);
      setSaved(payload.settings);
      setSettings((current) => (keepForm ? { ...current, enabled: payload.settings.enabled } : payload.settings));
      setMessage({ ok: true, text: okText });
    } catch (error) {
      setMessage({ ok: false, text: error instanceof Error ? error.message : "Не удалось сохранить." });
    } finally {
      setSaving(false);
    }
  };

  const toggle = () => {
    if (!saved.enabled && !saved.title) {
      go("settings");
      setMessage({ ok: false, text: "Сначала заполните и сохраните студию — название увидят артисты." });
      return;
    }
    void save({ ...saved, enabled: !saved.enabled }, saved.enabled ? "Запись закрыта." : "Запись открыта — отправляйте ссылку артистам.", true);
  };

  const now = new Date().toISOString();
  const weekAhead = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  const monthAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  const fresh = slots.filter((slot) => slot.status === "booked" && slot.endsAt >= now).length;
  const upcoming = slots.filter((slot) => slot.status === "confirmed" && slot.endsAt >= now).length;
  const freeWeek = slots.filter((slot) => slot.status === "free" && slot.startsAt > now && slot.startsAt < weekAhead).length;
  const heldMonth = slots.filter((slot) => (slot.status === "done" || slot.status === "confirmed") && slot.startsAt < now && slot.startsAt > monthAgo).length;

  const tabs: Array<{ id: Tab; label: string; icon: React.ComponentType<{ className?: string }>; badge?: number }> = [
    { id: "calendar", label: "Календарь", icon: CalendarDays },
    { id: "bookings", label: "Записи", icon: Inbox, badge: fresh },
    { id: "settings", label: "Студия", icon: Settings2 }
  ];

  return (
    <div className="space-y-5">
      <section className="rounded-[26px] border border-white/[0.07] bg-white/[0.03] p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="flex items-center gap-2 text-[13px] text-white/55">
              <span className={cn("h-2.5 w-2.5 rounded-full", saved.enabled ? "bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.7)]" : "bg-white/25")} />
              {saved.enabled ? "Запись открыта" : "Запись закрыта"}
            </p>
            {showBookingControls ? <div className="mt-2 flex flex-wrap items-center gap-2">
              <span className="max-w-full break-all rounded-xl border border-white/[0.1] bg-black/25 px-3 py-2 font-mono text-[13px] text-white/85">{publicUrl.replace(/^https?:\/\//u, "")}</span>
              <PartnerCopyButton value={publicUrl} label="Скопировать ссылку записи" />
              <a
                href={publicUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/[0.12] bg-white/[0.06] px-3 text-[13px] font-semibold text-white/85 hover:text-white"
              >
                <ExternalLink className="h-4 w-4" />
                Открыть страницу записи
              </a>
            </div> : (
              <p className="mt-2 text-sm leading-6 text-white/75">Сохраните название студии и добавьте интервалы в календарь, чтобы открыть запись.</p>
            )}
          </div>
          {showBookingControls ? <button
            type="button"
            disabled={saving}
            onClick={toggle}
            className={cn(
              "inline-flex h-11 items-center gap-2 rounded-2xl px-5 text-[14px] font-semibold transition disabled:opacity-60",
              saved.enabled ? "border border-white/[0.12] bg-white/[0.05] text-white/85 hover:text-white" : "text-white hover:opacity-90"
            )}
            style={saved.enabled ? undefined : { background: accent }}
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {saved.enabled ? "Закрыть запись" : "Открыть запись"}
          </button> : null}
        </div>

        {showBookingControls || slots.length > 0 ? <div className="mt-5 grid grid-cols-2 gap-2.5 md:grid-cols-4">
          <Stat label="Новые заявки" value={fresh} tone={fresh > 0 ? "warn" : undefined} onClick={() => go("bookings")} />
          <Stat label="Сессий впереди" value={upcoming} onClick={() => go("bookings")} />
          <Stat label="Свободно на 7 дней" value={freeWeek} onClick={() => go("calendar")} />
          <Stat label="Сессий за 30 дней" value={heldMonth} />
        </div> : null}
      </section>

      <div className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-white/[0.07] bg-white/[0.03] p-1.5 sm:w-fit">
        {tabs.map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => go(item.id)}
              className={cn(
                "inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-xl px-4 text-[14px] font-semibold transition sm:flex-none",
                active ? "text-white" : "text-white/55 hover:text-white"
              )}
              style={active ? { background: accent } : undefined}
            >
              <Icon className="h-4 w-4" />
              {item.label}
              {item.badge ? <span className="rounded-full bg-amber-400 px-1.5 text-[11px] font-bold text-black">{item.badge}</span> : null}
              {item.id === "settings" && dirty ? <span className="h-2 w-2 rounded-full bg-amber-300" /> : null}
            </button>
          );
        })}
      </div>

      {message ? (
        <p className={cn("rounded-xl px-4 py-2.5 text-[13.5px]", message.ok ? "bg-emerald-400/10 text-emerald-200" : "bg-rose-400/10 text-rose-200")}>
          {message.text}
        </p>
      ) : null}

      {tab === "calendar" ? (
        <StudioCalendar
          slots={slots}
          defaultMinutes={saved.slotMinutes}
          accent={accent}
          onSlots={setSlots}
          onMessage={setMessage}
          onOpenBooking={(slot) => {
            setFocusId(slot.id);
            go("bookings");
          }}
        />
      ) : tab === "bookings" ? (
        <StudioBookings slots={slots} settings={saved} accent={accent} focusId={focusId} onSlots={setSlots} onMessage={setMessage} />
      ) : (
        <StudioSettingsForm
          settings={settings}
          onChange={setSettings}
          onSave={() => void save(settings, "Студия сохранена.")}
          saving={saving}
          dirty={dirty}
          brandName={brandName}
          logoUrl={logoUrl}
          accent={accent}
          fallbackCover={fallbackCover}
        />
      )}
    </div>
  );
}

function Stat({ label, value, tone, onClick }: { label: string; value: number; tone?: "warn"; onClick?: () => void }) {
  const Element = onClick ? "button" : "div";
  return (
    <Element
      {...(onClick ? { type: "button" as const, onClick } : {})}
      className={cn(
        "rounded-2xl border px-4 py-3 text-left transition",
        tone === "warn" ? "border-amber-300/25 bg-amber-400/[0.07]" : "border-white/[0.06] bg-black/20",
        onClick && "hover:border-white/20"
      )}
    >
      <p className={cn("text-[24px] font-semibold tabular-nums leading-none", tone === "warn" ? "text-amber-200" : "text-white")}>{value}</p>
      <p className="mt-1.5 text-[12px] text-white/50">{label}</p>
    </Element>
  );
}
