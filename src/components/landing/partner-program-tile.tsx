import Link from "next/link";
import { ArrowUpRight, AudioLines } from "lucide-react";

import { Reveal } from "@/components/landing/reveal";

export function PartnerProgramTile() {
  if (process.env.PARTNERS_V2_ENABLED !== "true") return null;

  return (
    <section aria-labelledby="partner-program-heading" className="relative mx-auto max-w-7xl px-6 pb-18 sm:px-8 sm:pb-20 lg:pb-24">
      <Reveal className="rounded-[32px] border border-white/10 bg-[radial-gradient(ellipse_at_100%_0%,#302058_0%,transparent_65%),linear-gradient(145deg,#191428,#11121e)] p-6 sm:p-9">
        <div className="grid items-center gap-6 md:grid-cols-[1fr_auto]">
          <div className="flex items-start gap-4 sm:gap-6">
            <span className="hidden size-12 shrink-0 items-center justify-center rounded-2xl bg-[#7b61ff]/20 text-[#d3c9ff] sm:flex" aria-hidden="true">
              <AudioLines className="size-6" />
            </span>
            <div>
              <p className="text-sm font-semibold text-[#d3c9ff]">ICECREAMMUSIC Partners</p>
              <h2 id="partner-program-heading" className="mt-2 text-balance text-2xl font-bold tracking-tight sm:text-4xl">Твоё дело. Твои клиенты. Твои возможности.</h2>
              <p className="mt-3 max-w-2xl text-sm leading-relaxed text-white/75 sm:text-base">Витрина услуг и портфолио для студий, музыкальных специалистов и лейблов.</p>
            </div>
          </div>
          <Link href="/partners" className="inline-flex min-h-11 w-fit items-center gap-2 rounded-full bg-[#7b61ff] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#6a4ff0] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#c4b5fd]">
            О партнёрской программе <ArrowUpRight className="size-4" aria-hidden="true" />
          </Link>
        </div>
      </Reveal>
    </section>
  );
}
