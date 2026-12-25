import * as React from "react";

import { cn } from "@/lib/utils";

export const INPUT =
  "h-12 w-full rounded-[14px] border border-white/[0.09] bg-white/[0.04] px-3.5 text-[16px] font-medium sm:text-[15px] text-white outline-none transition-[border-color,background-color] duration-150 placeholder:font-normal placeholder:text-white/25 focus:border-[#8b72ff] focus:bg-[#7b61ff]/[0.07]";
export const LINK =
  "inline-flex items-center gap-1.5 text-[14px] font-medium text-[#a99bff] transition-[color,transform] duration-150 active:scale-[0.97] [@media(hover:hover)]:hover:text-white";

/** White first line, muted second: the heading style of the site. */
export function Heading({ first, second }: { first: string; second?: string }) {
  return (
    <h2 className="text-[21px] font-semibold leading-[1.2] tracking-[-0.02em] text-white">
      {first}
      {second ? <span className="block text-white/35">{second}</span> : null}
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
        "h-11 rounded-full px-[18px] text-[14.5px] font-medium transition-[background-color,color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.97]",
        active ? "bg-white text-[#0a0b12]" : "bg-white/[0.06] text-white/70 [@media(hover:hover)]:hover:bg-white/[0.1] [@media(hover:hover)]:hover:text-white",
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
  const sheet = "absolute inset-0 rounded-[10px] border border-white/[0.14] bg-[#20212c] transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none";
  return (
    <div aria-hidden className="relative h-[62px] w-[50px]">
      <span className={cn(sheet, lifted ? "-translate-x-6 -rotate-[14deg]" : "-translate-x-3 -rotate-[8deg]")} />
      <span className={cn(sheet, lifted ? "translate-x-6 rotate-[14deg]" : "translate-x-3 rotate-[8deg]")} />
      <span className={cn(sheet, "overflow-hidden bg-[#2a2b38]", lifted && "-translate-y-1.5")}>
        <span className="block h-[11px] bg-[#7b61ff]" />
        <span className="grid grid-cols-3 gap-px bg-white/[0.14] pb-px">
          {Array.from({ length: 12 }, (_, index) => (
            <span key={index} className="h-[12px] bg-[#2a2b38]" />
          ))}
        </span>
      </span>
    </div>
  );
}
