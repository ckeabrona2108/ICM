"use client";

import * as React from "react";
import { Check, Copy } from "lucide-react";

import type { DeliveryRow } from "@/lib/release-delivery";

/** What to set in Zvonko's form for this release, field by field. Admin only: here Zvonko may be named. */
export function ReleaseDeliveryCard({ rows }: { rows: DeliveryRow[] }) {
  const [state, setState] = React.useState<"idle" | "copied" | "failed">("idle");

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(rows.map((row) => `${row.label}: ${row.value}${row.links ? ` (${row.links.map((link) => link.url).join(", ")})` : ""}`).join("\n"));
      setState("copied");
    } catch {
      setState("failed");
    }
    window.setTimeout(() => setState("idle"), 2000);
  };

  return (
    <section className="rounded-2xl border border-white/[0.08] bg-black/20 p-4 md:col-span-2">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-[14px] font-semibold text-white">Для отгрузки в Звонко</h3>
          <p className="mt-0.5 text-[12.5px] text-white/55">Поля названы так же, как в форме Звонко. Жёлтым выделено то, что нужно изменить вручную.</p>
        </div>
        <button
          type="button"
          onClick={() => void copy()}
          className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-white/[0.14] px-4 text-[13px] font-medium text-white/85 transition-colors hover:border-white/30 hover:text-white"
        >
          {state === "copied" ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
          <span aria-live="polite">{state === "copied" ? "Скопировано" : state === "failed" ? "Не получилось" : "Скопировать всё"}</span>
        </button>
      </div>
      <dl className="divide-y divide-white/[0.07] text-[13px]">
        {rows.map((row) => (
          <div key={row.label} className="grid gap-x-4 gap-y-0.5 py-2.5 sm:grid-cols-[230px_minmax(0,1fr)]">
            <dt className="text-white/50">{row.label}</dt>
            <dd className={row.attention ? "font-medium text-amber-200" : "text-white/88"}>{row.value}
              {row.links ? (
                <span className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
                  {row.links.map((link) => (
                    <a key={link.url} href={link.url} target="_blank" rel="noopener noreferrer" className="text-[#b8a8ff] underline-offset-4 hover:underline">
                      {link.label}
                    </a>
                  ))}
                </span>
              ) : null}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
