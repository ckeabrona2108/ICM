"use client";

import * as React from "react";
import { BellRing, Check, Loader2 } from "lucide-react";

import type { PartnerFeature } from "@/lib/partner-interest";
import { cn } from "@/lib/utils";

/** "Хочу первым": the partner asks to be told when a feature in development opens. */
export function PartnerInterestButton({ feature, initialOn }: { feature: PartnerFeature; initialOn: boolean }) {
  const [on, setOn] = React.useState(initialOn);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const toggle = async () => {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/partner/interest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ feature, on: !on })
      });
      if (!response.ok) throw new Error();
      setOn(!on);
    } catch {
      setError("Не получилось. Попробуйте ещё раз.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <button
        type="button"
        onClick={toggle}
        disabled={busy}
        className={cn(
          "inline-flex h-11 items-center gap-2 rounded-xl px-5 text-[14px] font-semibold transition disabled:opacity-60",
          on ? "border border-emerald-300/30 bg-emerald-400/10 text-emerald-200 hover:bg-emerald-400/15" : "bg-[var(--ux-accent)] text-white hover:brightness-110"
        )}
      >
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : on ? <Check className="h-4 w-4" /> : <BellRing className="h-4 w-4" />}
        {on ? "Вы в списке — сообщим первыми" : "Хочу подключить первым"}
      </button>
      {on ? <p className="mt-1.5 text-[12px] text-white/45">Нажмите ещё раз, если передумаете.</p> : null}
      {error ? <p className="mt-1.5 text-[12.5px] text-rose-300">{error}</p> : null}
    </div>
  );
}
