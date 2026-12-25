import * as React from "react";
import Image from "next/image";
import { ArrowRight, Check } from "lucide-react";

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

/** The cabinet's plain card, as on «Обзор». */
export function Card({ className, children }: { className?: string; children: React.ReactNode }) {
  return <section className={cn("rounded-[24px] border border-white/[0.09] bg-[#13151d] p-5 shadow-[0_20px_60px_-40px_rgba(0,0,0,0.9)] sm:p-6", className)}>{children}</section>;
}

const MOVING = [
  { cover: "/catalog-transfer/parking.webp", title: "Паркинг" },
  { cover: "/catalog-transfer/rooftop.webp", title: "Крыша" },
  { cover: "/catalog-transfer/rose.webp", title: "Роза" }
];

/** What the transfer is: the same releases on the left with the old distributor, on the right accepted into our cabinet. */
function TransferScene() {
  return (
    <div aria-hidden className="relative flex w-full shrink-0 items-stretch xl:w-[560px]">
      <div className="w-[88px] shrink-0 rounded-[22px] border border-dashed border-white/[0.18] bg-black/20 p-3 sm:w-[190px] sm:p-4">
        <p className="flex h-9 items-center text-[12px] font-medium leading-[1.25] text-white/55 sm:text-[13px]"><span className="sm:hidden">Раньше</span><span className="hidden sm:inline">Прежний дистрибьютор</span></p>
        <div className="mt-3 space-y-2.5">
          {MOVING.map((item) => (
            <div key={item.title} className="flex h-[60px] items-center justify-center gap-3 sm:justify-start">
              <Image src={item.cover} alt="" width={96} height={96} className="h-12 w-12 shrink-0 rounded-[12px] object-cover opacity-45 grayscale" />
              <span className="hidden truncate text-[14px] font-medium text-white/40 sm:block">{item.title}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="relative z-10 -mx-2.5 flex shrink-0 items-center sm:mx-0 sm:flex-1 sm:justify-center xl:flex-none xl:px-2">
        <span className="grid h-10 w-10 place-items-center rounded-full bg-[#7b61ff] text-white shadow-[0_10px_28px_-6px_rgba(123,97,255,0.9)] sm:h-11 sm:w-11">
          <ArrowRight className="h-5 w-5" />
        </span>
      </div>

      <div className="min-w-0 flex-1 rounded-[22px] border border-[#8b72ff]/45 bg-[#1b1733] p-3 shadow-[0_30px_70px_-30px_rgba(123,97,255,0.75)] sm:flex-[2] sm:p-4 xl:flex-1">
        <div className="flex h-9 items-center gap-2.5">
          <Image src="/brand/logo.png" alt="" width={317} height={400} className="h-8 w-auto object-contain" />
          <span className="truncate text-[13px] font-semibold text-white sm:text-[14px]">ICECREAMMUSIC</span>
        </div>
        <div className="mt-3 space-y-2.5">
          {MOVING.map((item, index) => (
            <div key={item.title} className="icm-arrive flex h-[60px] items-center gap-3 rounded-[16px] border border-white/[0.08] bg-white/[0.06] px-1.5 pr-2.5" style={{ animationDelay: `${350 + index * 380}ms` }}>
              <Image src={item.cover} alt="" width={96} height={96} className="h-12 w-12 shrink-0 rounded-[12px] object-cover" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px] font-semibold text-white">{item.title}</span>
                <span className="hidden truncate text-[12px] text-white/50 sm:block">Те же коды</span>
              </span>
              <span className="icm-accepted inline-flex h-6 w-6 shrink-0 items-center justify-center gap-1 rounded-full bg-emerald-400/15 text-[12px] font-medium text-emerald-300 sm:h-7 sm:w-auto sm:px-2.5" style={{ animationDelay: `${800 + index * 380}ms` }}>
                <Check className="h-3.5 w-3.5" strokeWidth={2.5} />
                <span className="hidden sm:inline">Принят</span>
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** The main action of the page on the violet card, as the PRO plan has it. */
export function HeroCard({ title, text, action }: { title: string; text: string; action: React.ReactNode }) {
  return (
    <section className="relative flex flex-col justify-between gap-8 overflow-hidden rounded-[28px] border border-[#7b61ff]/45 bg-[radial-gradient(90%_140%_at_85%_0%,rgba(123,97,255,0.30),transparent_65%),linear-gradient(180deg,#1a1830,#12121d)] p-6 sm:p-8 xl:flex-row xl:items-center xl:gap-12 xl:p-10">
      <div aria-hidden className="absolute inset-x-0 top-0 h-px bg-[linear-gradient(90deg,transparent,rgba(168,140,255,0.8),transparent)]" />
      <div className="relative min-w-0">
        <h2 className="text-balance text-[26px] font-bold leading-[1.1] tracking-[-0.03em] text-white sm:text-[34px] 2xl:text-[42px]">{title}</h2>
        <p className="mt-3 max-w-[400px] text-[15px] leading-[1.55] text-white/70 xl:mt-4 xl:text-[16px]">{text}</p>
        <div className="mt-6">{action}</div>
      </div>
      <TransferScene />
    </section>
  );
}
