"use client";

import * as React from "react";
import { ArrowUpRight, Copy } from "lucide-react";

import {
  APPLICATION_STATUSES,
  APPLICATION_STATUS_LABELS,
  CONTACT_LABELS,
  contactHref,
  type ApplicationStatus,
  type PartnerApplication
} from "@/lib/partner-guest-applications-shared";

const dateFormat = new Intl.DateTimeFormat("ru-RU", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Moscow" });
const STATUS_TONE: Record<ApplicationStatus, string> = {
  new: "bg-[#7b61ff]/25 text-[#d3c9ff]",
  contacted: "bg-sky-400/15 text-sky-200",
  accepted: "bg-emerald-400/15 text-emerald-200",
  declined: "bg-white/10 text-white/60",
  spam: "bg-red-400/15 text-red-200"
};

type Filter = "open" | "all" | ApplicationStatus;

export function AdminPartnerApplications({ initial }: { initial: PartnerApplication[] }) {
  const [items, setItems] = React.useState(initial);
  const [filter, setFilter] = React.useState<Filter>("open");
  const [busy, setBusy] = React.useState<string | null>(null);
  const [error, setError] = React.useState("");
  const [notes, setNotes] = React.useState<Record<string, string>>({});

  const visible = items.filter((item) => filter === "all" || (filter === "open" ? item.status === "new" || item.status === "contacted" : item.status === filter));
  const counts = Object.fromEntries(APPLICATION_STATUSES.map((status) => [status, items.filter((item) => item.status === status).length])) as Record<ApplicationStatus, number>;

  async function save(id: string, change: { status?: ApplicationStatus; note?: string | null }) {
    setBusy(id);
    setError("");
    try {
      const response = await fetch("/api/admin/partner-applications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, ...change })
      });
      const payload = (await response.json().catch(() => null)) as { application?: PartnerApplication; error?: string } | null;
      if (!response.ok || !payload?.application) throw new Error(payload?.error ?? "Не удалось сохранить.");
      setItems((current) => current.map((item) => (item.id === id ? payload.application! : item)));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Не удалось сохранить.");
    } finally {
      setBusy(null);
    }
  }

  const filters: Array<[Filter, string, number]> = [
    ["open", "В работе", counts.new + counts.contacted],
    ["accepted", "Приняли", counts.accepted],
    ["declined", "Отказали", counts.declined],
    ["spam", "Спам", counts.spam],
    ["all", "Все", items.length]
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {filters.map(([key, label, count]) => (
          <button
            key={key}
            type="button"
            onClick={() => setFilter(key)}
            className={`rounded-full border px-4 py-1.5 text-sm font-semibold ${filter === key ? "border-white bg-white text-black" : "border-white/15 text-white/70 hover:text-white"}`}
          >
            {label} <span className="ml-1 opacity-60">{count}</span>
          </button>
        ))}
      </div>
      {error ? <p role="alert" className="text-sm text-red-300">{error}</p> : null}
      {visible.length === 0 ? (
        <p className="rounded-2xl border border-white/10 p-5 text-sm text-white/70">Здесь пока пусто.</p>
      ) : (
        <ul className="space-y-4">
          {visible.map((item) => (
            <li key={item.id} className="space-y-4 rounded-2xl border border-white/10 bg-white/[0.025] p-4 sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="text-lg font-semibold text-white [overflow-wrap:anywhere]">{item.brand}</h2>
                  <p className="mt-1 text-sm text-white/65 [overflow-wrap:anywhere]">{item.specialty}</p>
                </div>
                <div className="flex items-center gap-3 text-sm text-white/60">
                  <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${STATUS_TONE[item.status]}`}>{APPLICATION_STATUS_LABELS[item.status]}</span>
                  <time dateTime={item.createdAt}>{dateFormat.format(new Date(item.createdAt))} МСК</time>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <a
                  href={contactHref(item.contactKind, item.contact)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 rounded-full bg-white px-3.5 py-1.5 text-sm font-semibold text-black"
                >
                  {CONTACT_LABELS[item.contactKind]}: {item.contact} <ArrowUpRight className="size-4" aria-hidden />
                </a>
                <button
                  type="button"
                  onClick={() => void navigator.clipboard?.writeText(item.contact)}
                  className="inline-flex items-center gap-1.5 rounded-full border border-white/15 px-3 py-1.5 text-sm text-white/75 hover:text-white"
                >
                  <Copy className="size-3.5" aria-hidden /> Копировать
                </button>
                {item.link ? (
                  <a href={item.link} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-1 text-sm text-[#d3c9ff] underline-offset-4 hover:underline [overflow-wrap:anywhere]">
                    Работы <ArrowUpRight className="size-3.5" aria-hidden />
                  </a>
                ) : null}
              </div>

              <p className="whitespace-pre-wrap text-sm leading-relaxed text-white/90 [overflow-wrap:anywhere]">{item.description}</p>

              <div className="grid gap-2">
                <textarea
                  value={notes[item.id] ?? item.note ?? ""}
                  onChange={(event) => setNotes((current) => ({ ...current, [item.id]: event.target.value }))}
                  onBlur={() => {
                    const value = notes[item.id];
                    if (value !== undefined && value !== (item.note ?? "")) void save(item.id, { note: value });
                  }}
                  maxLength={1000}
                  rows={2}
                  placeholder="Заметка для команды"
                  className="w-full rounded-xl border border-white/10 bg-black/30 p-3 text-sm text-white placeholder:text-white/35"
                />
              </div>

              <div className="flex flex-wrap gap-2">
                {APPLICATION_STATUSES.filter((status) => status !== item.status).map((status) => (
                  <button
                    key={status}
                    type="button"
                    disabled={busy === item.id}
                    onClick={() => void save(item.id, { status })}
                    className="rounded-full border border-white/15 px-3.5 py-1.5 text-sm font-semibold text-white/80 hover:bg-white/[0.06] hover:text-white disabled:opacity-50"
                  >
                    {APPLICATION_STATUS_LABELS[status]}
                  </button>
                ))}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
