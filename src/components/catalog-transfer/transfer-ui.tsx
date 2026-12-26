import * as React from "react";

import { cn } from "@/lib/utils";

import { TransferScene } from "./transfer-scene";

export const INPUT =
  "h-12 w-full rounded-xl border border-white/[0.09] bg-white/[0.04] px-3.5 text-[16px] font-medium sm:text-[15px] text-white outline-none transition-[border-color,background-color] duration-150 placeholder:font-normal placeholder:text-white/40 focus:border-[#7b61ff] focus:bg-[#7b61ff]/[0.07]";
export const LINK =
  "inline-flex items-center gap-1.5 text-[14px] font-medium text-[#b7aaff] transition-[color,transform] duration-150 active:scale-[0.97] [@media(hover:hover)]:hover:text-white";

/** White first line, muted second: the heading style of the site. */
export function Heading({ first, second }: { first: string; second?: string }) {
  return (
    <h2 className="text-[20px] font-semibold leading-[1.2] tracking-[-0.02em] text-white">
      {first}
      {second ? <span className="mt-1 block text-[14px] font-normal tracking-normal text-white/60">{second}</span> : null}
    </h2>
  );
}

export function FieldError({ message }: { message?: string }) {
  return message ? <p className="mt-2 text-[13px] text-rose-300">{message}</p> : null;
}

/** One of several answers. */
export function Choice({ active, invalid, onClick, children }: { active: boolean; invalid?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      data-invalid={invalid ? true : undefined}
      onClick={onClick}
      className={cn(
        "h-11 rounded-xl border px-4 text-[14px] font-medium transition-[background-color,color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.97]",
        active ? "border-[#7b61ff]/70 bg-[#7b61ff]/15 text-white" : "border-white/[0.09] bg-white/[0.03] text-white/75 [@media(hover:hover)]:hover:bg-white/[0.1] [@media(hover:hover)]:hover:text-white",
        invalid && "ring-1 ring-rose-400/60"
      )}
    >
      {children}
    </button>
  );
}

/** Something that appears in place (one more name, a table): opens downwards instead of jumping in. */
export function Reveal({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("icm-reveal", className)}>
      <div className="min-h-0 min-w-0">{children}</div>
    </div>
  );
}

/** Three sheets that fan out while a file is held over the area (after 21st.dev «File Upload»). */
export function SheetStack({ lifted }: { lifted: boolean }) {
  const sheet = "absolute inset-0 rounded-[10px] border border-white/[0.14] bg-[#242425] transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none";
  return (
    <div aria-hidden className="relative h-[62px] w-[50px]">
      <span className={cn(sheet, lifted ? "-translate-x-6 -rotate-[14deg]" : "-translate-x-3 -rotate-[8deg]")} />
      <span className={cn(sheet, lifted ? "translate-x-6 rotate-[14deg]" : "translate-x-3 rotate-[8deg]")} />
      <span className={cn(sheet, "overflow-hidden bg-[#2c2c2d]", lifted && "-translate-y-1.5")}>
        <span className="block h-[11px] bg-white/25" />
        <span className="grid grid-cols-3 gap-px bg-white/[0.14] pb-px">
          {Array.from({ length: 12 }, (_, index) => (
            <span key={index} className="h-[12px] bg-[#2c2c2d]" />
          ))}
        </span>
      </span>
    </div>
  );
}

/** The cabinet's plain card, as on «Обзор». */
export function Card({ className, children }: { className?: string; children: React.ReactNode }) {
  return <section className={cn("rounded-2xl border border-white/[0.09] bg-[#151516] p-5 shadow-[0_20px_60px_-40px_rgba(0,0,0,0.9)] sm:p-6", className)}>{children}</section>;
}

/** The main action of the page: a plain cabinet card with the moving scene in it. */
export function HeroCard({ title, text, action }: { title: string; text: string; action: React.ReactNode }) {
  return (
    <Card className="flex flex-col justify-between gap-7 xl:flex-row xl:items-center xl:gap-12 xl:p-8">
      <div className="min-w-0">
        <h2 className="text-balance text-[24px] font-semibold leading-[1.15] tracking-[-0.02em] text-white sm:text-[30px]">{title}</h2>
        <p className="mt-2 max-w-[420px] text-[15px] leading-[1.55] text-white/65">{text}</p>
        <div className="mt-5">{action}</div>
      </div>
      <TransferScene />
    </Card>
  );
}
