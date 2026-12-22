"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { motion } from "framer-motion";
import { ArrowRight } from "lucide-react";

import { HeroCollage } from "@/components/landing/hero-collage";
import { ctaClass } from "@/components/ui/cta";


const EASE = [0.23, 1, 0.32, 1] as const;

/** The current main page's first screen (title, collage of real releases, cabinet strip) in the new look. */
export function HeroV2({ basePrice }: { basePrice: number }) {
  return (
    <section className="relative overflow-x-clip">
      <div aria-hidden className="pointer-events-none absolute inset-0">
        <div className="absolute -top-[352px] left-1/2 h-[960px] w-[1520px] -translate-x-1/2 bg-[radial-gradient(closest-side,rgba(123,97,255,0.2),transparent)]" />
        <div className="absolute right-[calc(-10%-140px)] top-[calc(30%-140px)] h-[700px] w-[800px] bg-[radial-gradient(closest-side,rgba(230,106,168,0.1),transparent)]" />
      </div>

      <div className="relative mx-auto grid max-w-7xl gap-10 px-6 pb-16 pt-28 sm:px-8 sm:pt-32 lg:grid-cols-[1fr_1.05fr] lg:items-center lg:gap-10 lg:pb-6 lg:pt-36">
        <div>
          <h1 className="text-[42px] font-bold leading-[1] tracking-[-0.045em] sm:text-[58px] md:text-[66px] lg:text-[58px] xl:text-[68px]">
            {["От первого трека", "до первого хита\u00a0—"].map((line, i) => (
              <span key={line} className="block overflow-hidden pb-[0.06em] lg:whitespace-nowrap">
                <motion.span
                  className="block"
                  initial={{ y: "105%" }}
                  animate={{ y: "0%" }}
                  transition={{ duration: 0.9, delay: 0.1 + i * 0.1, ease: EASE }}
                >
                  {line}
                </motion.span>
              </span>
            ))}
            <span className="block overflow-hidden pb-[0.08em]">
              <motion.span
                className="block bg-gradient-to-r from-[#c4b5fd] via-[#8b74ff] to-[#52d0ff] bg-clip-text text-transparent"
                initial={{ y: "105%" }}
                animate={{ y: "0%" }}
                transition={{ duration: 0.9, delay: 0.3, ease: EASE }}
              >
                один кабинет
              </motion.span>
            </span>
          </h1>

          <motion.p
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.8, delay: 0.45, ease: EASE }}
            className="mt-6 max-w-xl text-[16px] leading-relaxed text-white/60 sm:text-[18px]"
          >
            Релиз на 150+ площадок, смарт-линки со сниппетами, промо и аналитика. Всё, чтобы вашу музыку не просто
            выпустили, а услышали.
          </motion.p>

          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.8, delay: 0.55, ease: EASE }}
            className="mt-9 flex flex-col gap-4 sm:flex-row sm:items-center sm:gap-6"
          >
            <Link
              href="/register"
              className={ctaClass("primary", "lg", "group")}
            >
              Выпустить релиз бесплатно
              <ArrowRight className="h-4 w-4 transition-transform duration-150 [@media(hover:hover)]:group-hover:translate-x-0.5" />
            </Link>
            <div className="flex items-baseline justify-center gap-2 sm:block">
              <div className="flex items-baseline gap-2">
                <span className="text-[22px] font-bold tabular-nums">0 ₽</span>
                <span className="text-[15px] tabular-nums text-white/40 line-through">{basePrice} ₽</span>
              </div>
              <div className="text-[13px] text-white/50">за первый релиз</div>
            </div>
          </motion.div>

          <motion.div
            aria-hidden
            initial={{ opacity: 0, y: 30 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 1, delay: 0.7, ease: EASE }}
            className="pointer-events-none relative mt-10 hidden h-[170px] lg:block"
          >
            <div className="absolute -left-8 top-0 w-[900px] [perspective:1800px] xl:-left-16">
              <div className="origin-top [mask-image:linear-gradient(to_right,black_60%,transparent_92%)] [transform:rotateX(26deg)_rotateZ(-5deg)]">
                <Image src="/landing/cabinet/analytics-kpi.webp" alt="" width={2244} height={352} sizes="900px" className="h-auto w-full opacity-[0.85]" />
              </div>
            </div>
          </motion.div>
        </div>

        <div className="relative lg:-mb-12">
          <HeroCollage />
        </div>
      </div>
    </section>
  );
}

