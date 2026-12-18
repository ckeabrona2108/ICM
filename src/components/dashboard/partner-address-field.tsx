"use client";

import { Check, Globe2, Loader2, TriangleAlert } from "lucide-react";
import { useEffect, useState } from "react";

const ROOT = ".icecreammusic.net";

type Check = { state: "idle" | "checking" | "ok" | "current" | "error"; message?: string };

/**
 * The partner's own address, name.icecreammusic.net. A new name is checked as it is typed and
 * goes to the moderator with the showcase; until approved the current address keeps working.
 */
export function PartnerAddressField({ name = "requestedAddress", current, value, onChange, pendingAddress }: {
  name?: string;
  /** The address the partner has now. */
  current: string;
  value?: string;
  onChange?: (value: string) => void;
  /** An address already sent to review and not approved yet. */
  pendingAddress?: string;
}) {
  const [address, setAddress] = useState(value || current);
  const [check, setCheck] = useState<Check>({ state: "current" });

  useEffect(() => {
    const wanted = address.trim().toLowerCase();
    if (!wanted || wanted === current) return setCheck({ state: "current" });
    setCheck({ state: "checking" });
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch("/api/partner/showcase/address?name=" + encodeURIComponent(wanted), { signal: controller.signal });
        const result = await response.json().catch(() => null) as { ok?: boolean; current?: boolean; error?: string } | null;
        if (!response.ok || !result) return setCheck({ state: "idle" });
        setCheck(result.ok ? { state: result.current ? "current" : "ok" } : { state: "error", message: result.error });
      } catch {
        if (!controller.signal.aborted) setCheck({ state: "idle" });
      }
    }, 400);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [address, current]);

  return (
    <div className="grid gap-2 sm:col-span-2">
      <label htmlFor={`partner-address-${name}`} className="text-sm font-medium text-white">Адрес вашей страницы</label>
      <div className="flex min-h-11 min-w-0 items-center overflow-hidden rounded-xl border border-white/15 bg-white/[0.04] focus-within:border-[var(--ux-accent)]">
        <Globe2 className="ml-3 size-4 shrink-0 text-white/45" aria-hidden />
        <input
          id={`partner-address-${name}`}
          name={name}
          value={address}
          onChange={(event) => {
            const next = event.target.value.toLowerCase().replace(/[^a-z0-9-]/gu, "");
            setAddress(next);
            onChange?.(next);
          }}
          minLength={3}
          maxLength={30}
          autoCapitalize="none"
          autoComplete="off"
          spellCheck={false}
          aria-describedby={`partner-address-${name}-hint`}
          className="min-w-0 flex-1 bg-transparent px-2 py-2.5 text-right text-white outline-none placeholder:text-white/35"
          placeholder="studio-name"
        />
        <span className="shrink-0 pr-3 text-sm text-white/55">{ROOT}</span>
      </div>
      <p id={`partner-address-${name}-hint`} className="flex items-start gap-1.5 text-sm leading-5" aria-live="polite">
        {check.state === "checking" ? <><Loader2 className="mt-0.5 size-4 shrink-0 animate-spin text-white/50" aria-hidden /><span className="text-white/60">Проверяем адрес…</span></>
          : check.state === "error" ? <><TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber-300" aria-hidden /><span className="text-amber-200">{check.message}</span></>
          : check.state === "ok" ? <><Check className="mt-0.5 size-4 shrink-0 text-emerald-300" aria-hidden /><span className="text-white/70">Адрес свободен. Он заработает после проверки витрины модератором, до этого остаётся {current}{ROOT}.</span></>
          : <span className="text-white/55">
              {pendingAddress && pendingAddress !== current
                ? <>На проверке новый адрес {pendingAddress}{ROOT}. Пока работает этот.</>
                : <>Латинские буквы, цифры и дефис, от 3 до 30 символов. Хотите другой адрес? Впишите его: модератор проверит вместе с витриной.</>}
            </span>}
      </p>
    </div>
  );
}
