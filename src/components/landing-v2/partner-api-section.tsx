"use client";

import * as React from "react";
import Image from "next/image";
import { AnimatePresence, motion, useInView, useReducedMotion } from "framer-motion";
import { BarChart3, Barcode, Check, Disc3, Inbox, Library, Webhook } from "lucide-react";

import { SectionTitle } from "@/components/landing-v2/sections-v2";
import { cn } from "@/lib/utils";

const EASE = [0.23, 1, 0.32, 1] as const;

/** Everything the cabinet does, the API does too: not only sending releases. */
const GROUPS = [
  {
    icon: Disc3,
    title: "Релизы",
    text: "Обложка, WAV или FLAC, авторы и текст — из вашей формы сразу на модерацию, с вашим импринтом.",
    calls: ["POST /uploads", "POST /releases", "POST /releases/:id/send"]
  },
  {
    icon: Webhook,
    title: "Статусы и уведомления",
    text: "Принят, вернули на правки, отклонён — ваш сервер узнаёт сразу.",
    calls: ["GET /releases/:id", "webhook release.approved"]
  },
  {
    icon: Barcode,
    title: "Коды",
    text: "UPC и ISRC выдаём сами, ваши проверяем до отправки — без дублей.",
    calls: ["GET /codes/check"]
  },
  {
    icon: Library,
    title: "Каталог и ссылки",
    text: "Релизы лейбла со смарт-ссылками на 150+ площадок — для витрины на вашем сайте или в Tilda.",
    calls: ["GET /releases", "виджет Tilda"]
  },
  {
    icon: BarChart3,
    title: "Статистика и отчёты",
    text: "Прослушивания по дням, площадкам, странам и релизам, квартальные отчёты — в вашу учётную систему.",
    calls: ["GET /stats", "GET /reports"]
  },
  {
    icon: Inbox,
    title: "Заявки с вашего сайта",
    text: "Форма «Хочу выпуститься» на вашем сайте отправляет заявку прямо в кабинет.",
    calls: ["POST /applications", "webhook application.created"]
  }
];

/** The White Label cabinet itself, shown muted: an example, not the focus of the section. */
const CABINET_SHOTS = [
  { src: "/landing/partner-cabinet/01-label-home.webp", title: "Главная", text: "релизы на проверке, новые артисты, к выплате" },
  { src: "/landing/partner-cabinet/02-label-review.webp", title: "Проверка релизов", text: "в том числе пришедшие через API" },
  { src: "/landing/partner-cabinet/05-label-look.webp", title: "Оформление", text: "логотип, цвет и тема под ваш бренд" }
];

type Example = { id: string; label: string; lines: Array<[string, string]>; card: { title: string; meta: string; done: string } };

const EXAMPLES: Example[] = [
  {
    id: "release",
    label: "Релиз",
    lines: [
      ["POST", " /api/v1/releases"],
      ["", "{"],
      ['  "title"', ': "Луна",'],
      ['  "artists"', ': [{ "name": "Кира Нуар" }],'],
      ['  "releaseDate"', ': "2027-01-16",'],
      ['  "tracks"', ': [{ "audio": "uploads/…/luna.wav" }]'],
      ["", "}"]
    ],
    card: { title: "Релиз «Луна» на модерации", meta: "Выйдет 16 января на 150+ площадках · UPC и ISRC выдадим сами", done: "Вебхук: релиз принят" }
  },
  {
    id: "request",
    label: "Заявка",
    lines: [
      ["POST", " /api/v1/applications"],
      ["", "{"],
      ['  "name"', ': "Кира Нуар",'],
      ['  "contact"', ': "@kira_noir",'],
      ['  "message"', ': "Хочу выпустить EP",'],
      ['  "source"', ': "tilda"'],
      ["", "}"]
    ],
    card: { title: "Новая заявка с сайта", meta: "Кира Нуар · @kira_noir · хочет выпустить EP", done: "Заявка во вкладке «Артисты»" }
  },
  {
    id: "stats",
    label: "Статистика",
    lines: [
      ["GET", " /api/v1/stats?from=2026-11-01"],
      ["", "{"],
      ['  "streams"', ": 184320,"],
      ['  "platforms"', ': [{ "platform": "yandex", … }],'],
      ['  "countries"', ': [{ "country": "RU", … }],'],
      ['  "releases"', ": [ … ]"],
      ["", "}"]
    ],
    card: { title: "Прослушивания за месяц", meta: "184 320 прослушиваний · по площадкам, странам и релизам", done: "Выгружено в вашу учётную систему" }
  }
];

/**
 * «API на всё» on /partners: releases from the partner's own form, statuses, code checks, catalog,
 * statistics, reports and applications from the partner's site — every call listed here exists
 * (see /developers). Access is for partners only, so the copy promises a conversation, not a key.
 */
export function PartnerApiSection() {
  const ref = React.useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, amount: 0.35 });
  const shotsRef = React.useRef<HTMLDivElement>(null);
  const shotsInView = useInView(shotsRef, { once: true, amount: 0.25 });
  const reduce = useReducedMotion();
  const [tab, setTab] = React.useState(0);
  const [done, setDone] = React.useState(false);
  const [touched, setTouched] = React.useState(false);

  // The examples turn over by themselves until the visitor picks one.
  React.useEffect(() => {
    if (!inView || touched || reduce) return;
    const timer = window.setInterval(() => setTab((current) => (current + 1) % EXAMPLES.length), 5200);
    return () => window.clearInterval(timer);
  }, [inView, touched, reduce]);

  React.useEffect(() => {
    setDone(false);
    if (!inView) return;
    const timer = window.setTimeout(() => setDone(true), reduce ? 0 : 1300);
    return () => window.clearTimeout(timer);
  }, [tab, inView, reduce]);

  const example = EXAMPLES[tab];

  return (
    <section id="api" aria-labelledby="partner-api-heading" className="scroll-mt-28 pt-28 sm:pt-36">
      <div id="partner-api-heading" className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
        <SectionTitle first="API на всё" second="не только отправка релизов" />
        <p className="max-w-md text-[16px] font-normal leading-relaxed text-white/55">
          Два способа в одной подписке: готовый кабинет под вашим брендом или API — ваша форма отправляет релизы нам, а сайт получает статусы, коды, каталог, статистику и отчёты.
        </p>
      </div>

      <div ref={ref} className="mt-12 grid gap-4 lg:grid-cols-[1.15fr_1fr]">
        <ul className="grid gap-3 sm:grid-cols-2">
          {GROUPS.map((group, index) => (
            <motion.li
              key={group.title}
              initial={{ opacity: 0, y: 14 }}
              animate={inView ? { opacity: 1, y: 0 } : undefined}
              transition={{ duration: 0.5, delay: index * 0.06, ease: EASE }}
              className="flex flex-col rounded-[24px] border border-white/[0.07] bg-[linear-gradient(180deg,#14151f,#0d0e16)] p-5"
            >
              <span className="flex items-center gap-2.5">
                <span className="grid size-9 shrink-0 place-items-center rounded-full bg-[#7b61ff]/15 text-[#c4b5fd]">
                  <group.icon className="size-[17px]" />
                </span>
                <span className="text-[17px] font-semibold tracking-[-0.02em]">{group.title}</span>
              </span>
              <span className="mt-2.5 text-[14.5px] leading-relaxed text-white/50">{group.text}</span>
              <span className="mt-auto flex flex-wrap gap-1.5 pt-3">
                {group.calls.map((call) => (
                  <code key={call} className="rounded-full bg-white/[0.05] px-2.5 py-0.5 font-mono text-[11.5px] text-white/55">
                    {call}
                  </code>
                ))}
              </span>
            </motion.li>
          ))}
        </ul>

        <div className="relative flex flex-col overflow-hidden rounded-[28px] border border-white/[0.07] bg-[#0b0c13] p-5 sm:p-6">
          <div aria-hidden className="pointer-events-none absolute -right-40 -top-40 size-[416px] bg-[radial-gradient(closest-side,rgba(123,97,255,0.2),transparent)]" />
          <div className="relative flex flex-wrap items-center justify-between gap-3">
            <span className="text-[12px] text-white/40">ваш сервис → ICECREAMMUSIC</span>
            <div role="tablist" aria-label="Пример запроса" className="flex gap-1 rounded-full bg-white/[0.05] p-1">
              {EXAMPLES.map((item, index) => (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={tab === index}
                  onClick={() => {
                    setTouched(true);
                    setTab(index);
                  }}
                  className={cn(
                    "h-7 rounded-full px-3 text-[12.5px] font-medium transition-[background-color,color,transform] duration-150 active:scale-[0.97]",
                    tab === index ? "bg-white text-[#0a0b12]" : "text-white/60 hover:text-white"
                  )}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={example.id}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.2, ease: EASE }}
              className="relative mt-4 flex flex-1 flex-col gap-4"
            >
              <pre className="overflow-x-auto rounded-[18px] border border-white/[0.06] bg-black/30 p-4 font-mono text-[12.5px] leading-6 text-white/75">
                {example.lines.map(([key, value], index) => (
                  <span key={index} className="block">
                    <span className={key === "POST" || key === "GET" ? "font-semibold text-emerald-300" : "text-[#c4b5fd]"}>{key}</span>
                    {value}
                  </span>
                ))}
              </pre>
              <div className="rounded-[20px] border border-white/10 bg-[#14151f] p-4">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[14px] font-semibold">{example.card.title}</span>
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.05] px-2.5 py-0.5 text-[12px] text-white/75">
                    <span className={cn("size-1.5 rounded-full", done ? "bg-emerald-300" : "bg-[#a78bfa]")} />
                    {done ? "Готово" : "В пути"}
                  </span>
                </div>
                <p className="mt-1.5 text-[13px] text-white/60">{example.card.meta}</p>
                <p className={cn("mt-2 flex items-center gap-1.5 text-[12.5px] text-emerald-200/85 transition-opacity duration-300", done ? "opacity-100" : "opacity-0")}>
                  <Check className="size-3.5" /> {example.card.done}
                </p>
              </div>
            </motion.div>
          </AnimatePresence>

          <div className="relative mt-4 grid grid-cols-3 gap-2 border-t border-white/[0.06] pt-4 text-[12px] text-white/50">
            <span><span className="block text-[14px] font-semibold text-white">REST + JSON</span>ключ Bearer</span>
            <span><span className="block text-[14px] font-semibold text-white">Вебхуки</span>на каждое событие</span>
            <span><span className="block text-[14px] font-semibold text-white">White Label</span>ваш бренд</span>
          </div>
        </div>
      </div>

      <div ref={shotsRef} className="mt-10">
        <p className="text-[13px] text-white/40">Так выглядит кабинет лейбла — если не хотите писать код</p>
        <ul className="mt-4 grid gap-3 sm:grid-cols-3">
          {CABINET_SHOTS.map((shot, index) => (
            <motion.li
              key={shot.src}
              initial={{ opacity: 0, y: 12 }}
              animate={shotsInView ? { opacity: 1, y: 0 } : undefined}
              transition={{ duration: 0.5, delay: [0, 0.07, 0.12][index], ease: EASE }}
              className="group"
            >
              <div className="relative overflow-hidden rounded-[20px] border border-white/[0.07] bg-[#0d0e16]">
                <Image
                  src={shot.src}
                  alt={`Кабинет лейбла: ${shot.title}`}
                  width={1400}
                  height={867}
                  sizes="(min-width: 640px) 33vw, 100vw"
                  className="h-auto w-full opacity-55 saturate-[0.8] transition-[opacity,filter] duration-200 ease-out [@media(hover:hover)]:group-hover:opacity-90 [@media(hover:hover)]:group-hover:saturate-100"
                />
                <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-2/5 bg-gradient-to-t from-[#0b0c12] to-transparent" />
              </div>
              <p className="mt-2.5 px-1 text-[13.5px] font-medium text-white/70">
                {shot.title} <span className="font-normal text-white/40">· {shot.text}</span>
              </p>
            </motion.li>
          ))}
        </ul>
      </div>

      <p className="mt-6 text-[14px] text-white/45">
        API и White Label — для партнёров, от 1 499 ₽ в месяц, первые 7 дней бесплатно. Подключаем по заявке —{" "}
        <a href="#application" className="text-[#c4b5fd] underline-offset-4 hover:underline">оставьте её внизу страницы</a>
        {" · "}
        <a href="/developers" className="text-[#c4b5fd] underline-offset-4 hover:underline">документация API</a>.
      </p>
    </section>
  );
}

