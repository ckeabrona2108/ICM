"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";

import { PartnerApplicationForm } from "@/components/landing/partner-application-form";

const SERVICES = [
  ["Запись вокала", "1 500 ₽ / час"],
  ["Сведение трека", "4 500 ₽"],
  ["Мастеринг", "от 2 500 ₽"]
];

const STEPS = [
  { title: "Оставьте заявку", text: "Бренд, чем занимаетесь и пара слов о работе." },
  { title: "Дождитесь ответа", text: "Напишем вам в «Поддержку» и уточним условия." },
  { title: "Соберите витрину", text: "Фото, услуги и цены. После проверки её увидят артисты." }
];

/** An example of a partner's own page, as on the public partners page. */
function ShowcaseExample() {
  return (
    <div aria-hidden className="relative mx-auto w-full max-w-[400px] pb-10">
      <div className="overflow-hidden rounded-2xl border border-white/[0.12] bg-[#1b1b1c] shadow-[0_30px_70px_-40px_rgba(0,0,0,0.9)]">
        <p className="border-b border-white/[0.07] py-2.5 text-center text-[12px] text-white/55">northline.icecreammusic.net</p>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/partners/northline-studio.jpg" alt="" className="h-28 w-full object-cover sm:h-32" />
        <div className="px-4 pb-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/partners/northline-logo.jpg" alt="" className="relative -mt-7 size-14 rounded-2xl border-4 border-[#1b1b1c] bg-white object-cover" />
          <p className="mt-2 text-[17px] font-semibold text-white">Northline Studio</p>
          <p className="text-[13px] text-white/60">Запись и сведение · Санкт-Петербург</p>
          <ul className="mt-3 divide-y divide-white/[0.07] border-t border-white/[0.07]">
            {SERVICES.map(([title, price]) => (
              <li key={title} className="flex items-center justify-between py-2.5 text-[14px]">
                <span className="text-white/85">{title}</span>
                <span className="font-medium text-white">{price}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <div className="absolute bottom-0 left-4 right-10 flex items-center gap-3 rounded-2xl border border-white/[0.14] bg-[#272728] p-3 shadow-[0_18px_40px_-18px_rgba(0,0,0,0.9)] sm:-left-6">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/partners/request-avatar.jpg" alt="" className="size-10 shrink-0 rounded-full object-cover" />
        <div className="min-w-0">
          <p className="text-[13.5px] font-medium text-white">Новая заявка</p>
          <p className="truncate text-[13px] text-white/60">Миша Лис · Сведение трека</p>
        </div>
      </div>
    </div>
  );
}

export function BecomePartner() {
  const formRef = React.useRef<HTMLElement | null>(null);

  const toForm = () => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    formRef.current?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  };

  return (
    <div className="space-y-4 sm:space-y-5">
      <section className="grid items-center gap-8 rounded-2xl border border-white/[0.09] bg-[#151516] p-5 sm:p-8 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:gap-12 lg:p-10">
        <div>
          <h1 className="text-balance text-[30px] font-semibold leading-[1.1] tracking-[-0.03em] text-white sm:text-[42px]">Стать партнёром</h1>
          <p className="mt-4 max-w-md text-pretty text-[16px] leading-6 text-white/70">
            Своя страница с услугами и ценами. Артисты оставляют заявки, вы ведёте проект до мастера, а релиз выходит через ICECREAMMUSIC.
          </p>
          <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-3">
            <button
              type="button"
              onClick={toForm}
              className="h-11 rounded-xl bg-[#7b61ff] px-5 text-[15px] font-medium text-white transition-[background-color,transform] duration-150 hover:bg-[#8a73ff] active:scale-[0.97]"
            >
              Оставить заявку
            </button>
            <Link href="/partners" target="_blank" className="inline-flex items-center gap-1.5 text-[15px] font-medium text-white/75 hover:text-white">
              Подробнее <ArrowUpRight aria-hidden className="h-4 w-4" />
            </Link>
          </div>
        </div>
        <ShowcaseExample />
      </section>

      <section ref={formRef} className="grid scroll-mt-24 gap-8 rounded-2xl border border-white/[0.09] bg-[#151516] p-5 sm:p-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] lg:gap-12">
        <div>
          <h2 className="text-[20px] font-semibold tracking-[-0.02em] text-white">Заявка</h2>
          <ol className="mt-5 space-y-5">
            {STEPS.map((step, index) => (
              <li key={step.title} className="flex gap-3.5">
                <span className="grid size-7 shrink-0 place-items-center rounded-full bg-white/[0.08] text-[13px] font-semibold tabular-nums text-white">{index + 1}</span>
                <span>
                  <span className="block text-[15px] font-medium leading-7 text-white">{step.title}</span>
                  <span className="block text-[14px] leading-5 text-white/60">{step.text}</span>
                </span>
              </li>
            ))}
          </ol>
        </div>
        <PartnerApplicationForm />
      </section>
    </div>
  );
}
