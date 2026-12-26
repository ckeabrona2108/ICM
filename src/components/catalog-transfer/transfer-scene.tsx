"use client";

import * as React from "react";
import Image from "next/image";
import { ArrowRight, Check } from "lucide-react";

import { cn } from "@/lib/utils";

const MOVING = [
  { cover: "/catalog-transfer/parking.webp", title: "Паркинг" },
  { cover: "/catalog-transfer/rooftop.webp", title: "Крыша" },
  { cover: "/catalog-transfer/rose.webp", title: "Роза" }
];
const STEP_MS = 900;
const HOLD_STEPS = 4;
/** After a few rounds the scene rests on its end state: endless motion next to text is tiring. */
const ROUNDS = 3;
const EASE = "duration-700 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none";

/** What the transfer is: covers leave the old distributor one by one and are accepted in our cabinet. */
export function TransferScene() {
  // Without JavaScript or with reduced motion everything has already arrived.
  const [tick, setTick] = React.useState(MOVING.length);

  React.useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const cycle = MOVING.length + HOLD_STEPS;
    let step = 0;
    setTick(0);
    const timer = window.setInterval(() => {
      step += 1;
      if (step >= cycle * ROUNDS - 1) window.clearInterval(timer);
      setTick(step % cycle);
    }, STEP_MS);
    return () => window.clearInterval(timer);
  }, []);

  const moved = Math.min(tick, MOVING.length);
  return (
    <div aria-hidden className="relative flex w-full shrink-0 items-stretch xl:w-[560px]">
      <div className="w-[88px] shrink-0 rounded-2xl border border-dashed border-white/[0.18] bg-black/20 p-3 sm:w-[190px] sm:p-4">
        <p className="flex h-9 items-center text-[12px] font-medium leading-[1.25] text-white/60 sm:text-[13px]">
          <span className="sm:hidden">Раньше</span>
          <span className="hidden sm:inline">Прежний дистрибьютор</span>
        </p>
        <div className="mt-3 space-y-2.5">
          {MOVING.map((item, index) => (
            <div key={item.title} className="flex h-[60px] items-center justify-center gap-3 sm:justify-start">
              <Image src={item.cover} alt="" width={96} height={96} className={cn("h-12 w-12 shrink-0 rounded-xl object-cover transition-[opacity,filter]", EASE, index < moved && "opacity-35 grayscale")} />
              <span className={cn("hidden truncate text-[14px] font-medium transition-colors sm:block", EASE, index < moved ? "text-white/40" : "text-white/85")}>{item.title}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="relative z-10 -mx-2.5 flex shrink-0 items-center sm:mx-0 sm:flex-1 sm:justify-center xl:flex-none xl:px-2">
        <span className="grid h-10 w-10 place-items-center rounded-full bg-[#7b61ff] text-white sm:h-11 sm:w-11">
          <ArrowRight className="h-5 w-5" />
        </span>
      </div>

      <div className="min-w-0 flex-1 rounded-2xl border border-[#7b61ff]/45 bg-[#1b1a22] p-3 sm:flex-[2] sm:p-4 xl:flex-1">
        <div className="flex h-9 items-center gap-2.5">
          <Image src="/brand/logo.png" alt="" width={317} height={400} className="h-8 w-auto object-contain" />
          <span className="truncate text-[13px] font-semibold text-white sm:text-[14px]">ICECREAMMUSIC</span>
        </div>
        <div className="mt-3 space-y-2.5">
          {MOVING.map((item, index) => {
            const here = index < moved;
            return (
              <div key={item.title} className="h-[60px] rounded-xl border border-dashed border-white/[0.1]">
                <div
                  className={cn(
                    "-m-px flex h-[60px] items-center gap-3 rounded-xl border border-white/[0.08] bg-[#29282f] px-1.5 pr-2.5 transition-[opacity,transform]",
                    EASE,
                    here ? "translate-x-0 opacity-100" : "-translate-x-24 opacity-0"
                  )}
                >
                  <Image src={item.cover} alt="" width={96} height={96} className="h-12 w-12 shrink-0 rounded-[10px] object-cover" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] font-semibold text-white">{item.title}</span>
                    <span className="hidden truncate text-[12px] text-white/60 sm:block">Те же коды</span>
                  </span>
                  <span
                    className={cn(
                      "inline-flex h-6 w-6 shrink-0 items-center justify-center gap-1 rounded-full bg-emerald-400/15 text-[12px] font-medium text-emerald-300 transition-[opacity,transform] sm:h-7 sm:w-auto sm:px-2.5",
                      EASE,
                      here ? "scale-100 opacity-100 delay-300" : "scale-90 opacity-0"
                    )}
                  >
                    <Check className="h-3.5 w-3.5" strokeWidth={2.5} />
                    <span className="hidden sm:inline">Принят</span>
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
