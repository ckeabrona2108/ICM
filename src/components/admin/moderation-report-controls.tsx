"use client";

import { useRouter } from "next/navigation";
import * as React from "react";

import { Button } from "@/components/ui/button";
import { PaymentBadge } from "@/components/admin/shipment-payment-badge";
import type { Shipper, UnmarkedRelease } from "@/lib/moderation-report";
import { cn } from "@/lib/utils";

const selectClass =
  "h-10 min-w-0 rounded-lg border border-white/[0.12] bg-[#12141c] px-3 text-[13px] font-medium text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7b61ff]/60 disabled:opacity-60";

/** The choice that takes a release out of the report. */
const NOBODY = "nobody";

function useAssign() {
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const assign = async (body: { moderatorId: string | null; shipmentId?: string; releaseIds?: string[] }) => {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/admin/moderation-report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
      });
      const payload = (await response.json().catch(() => null)) as { error?: string } | null;
      if (!response.ok) {
        setError(payload?.error ?? "Не удалось сохранить. Попробуйте ещё раз.");
        return false;
      }
      router.refresh();
      return true;
    } catch {
      setError("Нет связи с сервером. Попробуйте ещё раз.");
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, assign };
}

/** Who shipped one release: a report line (`shipmentId`) or the release itself (`releaseId`). */
export function ShipperSelect({
  people,
  current,
  shipmentId,
  releaseId,
  label
}: {
  people: Shipper[];
  current: Shipper | null;
  shipmentId?: string;
  releaseId?: string;
  label: string;
}) {
  const { busy, error, assign } = useAssign();
  const [value, setValue] = React.useState(current?.id ?? "");
  React.useEffect(() => setValue(current?.id ?? ""), [current?.id]);
  // Somebody whose access was closed stays in their old lines.
  const options = current && !people.some((person) => person.id === current.id) ? [current, ...people] : people;

  return (
    <div className="min-w-0">
      <select
        aria-label={label}
        value={value}
        disabled={busy}
        onChange={async (event) => {
          const next = event.target.value;
          setValue(next);
          if (!(await assign({ moderatorId: next === NOBODY ? null : next, ...(shipmentId ? { shipmentId } : { releaseIds: [releaseId!] }) }))) setValue(current?.id ?? "");
        }}
        className={cn(selectClass, "w-full")}
      >
        {!current ? (
          <option value="" disabled>
            ICM
          </option>
        ) : (
          <option value={NOBODY}>ICM (без модератора)</option>
        )}
        {options.map((person) => (
          <option key={person.id} value={person.id}>
            {person.name}
          </option>
        ))}
      </select>
      {error ? (
        <p role="alert" className="mt-1 text-[12px] text-rose-200">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** Releases of the month nobody has in their report: tick them and write them to a moderator. */
export function UnmarkedReleases({ releases, people, monthTitle }: { releases: UnmarkedRelease[]; people: Shipper[]; monthTitle: string }) {
  const { busy, error, assign } = useAssign();
  const [picked, setPicked] = React.useState<ReadonlySet<string>>(new Set());
  const [person, setPerson] = React.useState("");
  const chosen = releases.filter((release) => picked.has(release.id));
  const all = chosen.length === releases.length;

  const toggle = (id: string) =>
    setPicked((before) => {
      const next = new Set(before);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  return (
    <section className="mt-8 max-w-5xl">
      <h2 className="text-[18px] font-semibold text-white">Отгружено под ICM: {releases.length}</h2>
      <p className="mt-1 text-[13px] text-white/55">
        {monthTitle}: релизы, принятые без модератора. Ему они не засчитываются.{" "}
        {people.length > 0 ? "Если отгрузил модератор, отметьте релизы и выберите его." : "Чтобы засчитать их модератору, сначала пригласите его в разделе «Модераторы»."}
      </p>
      <div className="mt-4 overflow-hidden rounded-2xl border border-white/[0.1] bg-[#0d0f16]">
        <div className="flex flex-col gap-3 border-b border-white/[0.1] bg-white/[0.03] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <label className="flex min-h-10 cursor-pointer items-center gap-3 text-[13px] font-medium text-white/80">
            <input
              type="checkbox"
              checked={all}
              ref={(node) => {
                if (node) node.indeterminate = chosen.length > 0 && !all;
              }}
              onChange={() => setPicked(all ? new Set() : new Set(releases.map((release) => release.id)))}
              className="h-4 w-4 accent-[#7b61ff]"
            />
            {chosen.length > 0 ? `Выбрано: ${chosen.length}` : "Выбрать все"}
          </label>
          <div className="flex gap-2">
            <select aria-label="Кто отгрузил" value={person} onChange={(event) => setPerson(event.target.value)} className={cn(selectClass, "flex-1 sm:w-52")}>
              <option value="" disabled>
                Кто отгрузил
              </option>
              {people.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
            <Button
              type="button"
              className="h-10 shrink-0"
              disabled={busy || !person || chosen.length === 0}
              onClick={async () => {
                if (await assign({ moderatorId: person, releaseIds: chosen.map((release) => release.id) })) setPicked(new Set());
              }}
            >
              {busy ? "Сохраняем…" : "Отметить"}
            </Button>
          </div>
        </div>
        {error ? (
          <p role="alert" className="px-4 pt-3 text-[13px] text-rose-200">
            {error}
          </p>
        ) : null}
        <ul className="divide-y divide-white/[0.06]">
          {releases.map((release) => (
            <li key={release.id}>
              <label className="flex cursor-pointer items-center gap-3 px-4 py-2.5 transition-colors hover:bg-white/[0.03]">
                <input type="checkbox" checked={picked.has(release.id)} onChange={() => toggle(release.id)} className="h-4 w-4 shrink-0 accent-[#7b61ff]" />
                <span className="w-11 shrink-0 text-[13px] tabular-nums text-white/55">{release.date}</span>
                <span className="flex min-w-0 flex-1 flex-col gap-1 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                  <span className="min-w-0">
                    <span className="block break-words text-[14px] font-medium leading-5 text-white">{release.title}</span>
                    {release.artist ? <span className="block break-words text-[13px] leading-5 text-white/55">{release.artist}</span> : null}
                  </span>
                  <span className="flex shrink-0 items-center gap-3">
                    <PaymentBadge group={release.group} label={release.payment} />
                    <span className="text-[13px] font-semibold text-white/80">ICM</span>
                  </span>
                </span>
              </label>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
