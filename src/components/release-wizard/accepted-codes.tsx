"use client";

import * as React from "react";
import { LockKeyhole } from "lucide-react";

import { readIsrc } from "@/lib/release-codes";
import type { ReleaseSubmissionData } from "@/lib/release-policy";

import { TextInput } from "./wizard-ui";

const AcceptedCodesContext = React.createContext<ReadonlySet<string>>(new Set());

/** UPC and ISRC of the accepted release under edit: they stay with it and are not typed over. */
export function AcceptedCodesProvider({ original, children }: { original?: ReleaseSubmissionData | null; children: React.ReactNode }) {
  const codes = React.useMemo(
    () => new Set([original?.upc ?? "", ...(original?.tracks ?? []).map((track) => readIsrc(track.isrc))].filter(Boolean)),
    [original]
  );
  return <AcceptedCodesContext.Provider value={codes}>{children}</AcceptedCodesContext.Provider>;
}

export function CodeInput({ value, onChange, placeholder, label }: { value: string; onChange: (value: string) => void; placeholder: string; label: string }) {
  const accepted = React.useContext(AcceptedCodesContext);
  const fixed = Boolean(value) && (accepted.has(value) || accepted.has(readIsrc(value)));
  if (!fixed) return <TextInput value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} aria-label={label} className="w-full" />;
  return (
    <>
      <div className="relative">
        <TextInput value={value} readOnly aria-label={label} className="w-full pr-11 tabular-nums" />
        <LockKeyhole aria-hidden className="pointer-events-none absolute right-4 top-1/2 h-4 w-4 -translate-y-1/2 text-white/50" />
      </div>
      <p className="mt-2 text-[12.5px] leading-5 text-white/60">Код уже присвоен и останется прежним.</p>
    </>
  );
}
