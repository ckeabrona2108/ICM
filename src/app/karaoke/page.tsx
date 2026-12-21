import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";

import { KaraokeStudio } from "@/components/karaoke/karaoke-studio";
import { IcmHeader } from "@/components/landing/icm-header";
import { FaqAccordion } from "@/components/landing/faq-accordion";
import { LandingScrollUnlock } from "@/components/landing/landing-scroll-unlock";
import { KaraokeVisual, SectionTitle } from "@/components/landing-v2/sections-v2";
import { SiteFooter } from "@/components/landing-v2/site-footer";
import { ctaClass } from "@/components/ui/cta";
import { ArrowDown } from "lucide-react";
import { serializeJsonLd } from "@/lib/site-metadata";

const TITLE = "Караоке из своего трека: видео с текстом для историй и TTML бесплатно";
const DESCRIPTION =
  "Бесплатно сделайте караоке для своего трека: разметьте текст под музыку, скачайте TTML для Apple Music и Spotify и соберите вертикальное видео с текстом песни для историй, VK Клипов, Reels и Shorts.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: {
    canonical: "/karaoke"
  },
  openGraph: {
    type: "website",
    url: "/karaoke",
    title: TITLE,
    description: DESCRIPTION
  }
};

const STEPS = [
  {
    title: "Загрузите трек и текст",
    text: "Выберите файл WAV, MP3, FLAC или M4A и вставьте текст песни — по одной строке на фразу. Трек остаётся у вас в браузере и никуда не загружается."
  },
  {
    title: "Разметьте строки под музыку",
    text: "Нажмите Play. Когда начинается строка, зажмите Пробел и держите, пока она звучит, — отпустите в конце. На телефоне вместо Пробела большая кнопка."
  },
  {
    title: "Скачайте TTML или видео",
    text: "TTML с синхронизированным текстом — для Apple Music и Spotify. Или соберите вертикальное MP4 на 15 или 30 секунд для историй, VK Клипов, Reels и Shorts."
  }
];

const FAQ = [
  {
    q: "Это правда бесплатно?",
    a: "Да. Регистрация не нужна, ограничений по количеству треков нет. В углу видео стоит небольшая подпись icecreammusic.net."
  },
  {
    q: "Мой трек куда-то загружается?",
    a: "Нет. Трек открывается и обрабатывается прямо в вашем браузере, а видео собирается на вашем устройстве. На наш сервер файл не отправляется."
  },
  {
    q: "Какие форматы аудио подходят?",
    a: "WAV, MP3, FLAC и M4A. Лучше брать финальный мастер — тот же файл, что уходит на площадки."
  },
  {
    q: "Что такое TTML и зачем он нужен?",
    a: "TTML — файл с текстом песни, где у каждой строки есть время начала и конца. По нему Apple Music и Spotify подсвечивают текст в такт музыке. Такой файл можно приложить к релизу при выпуске через ICECREAMMUSIC."
  },
  {
    q: "Какое видео получится?",
    a: "Вертикальное MP4 1080×1920, 60 кадров в секунду, на 15 или 30 секунд — под истории ВКонтакте и Instagram, VK Клипы, Reels и YouTube Shorts. Можно выбрать фон (размытая обложка, тёмный, градиент или светлый), цвет текста и акцента, эффекты и анимацию плеера в начале."
  },
  {
    q: "Можно сделать с телефона?",
    a: "Да. Вместо Пробела на телефоне есть большая кнопка: держите её, пока звучит строка. С компьютера размечать немного удобнее — видна вся волна трека."
  },
  {
    q: "Можно сделать караоке на чужую песню?",
    a: "Инструмент сделан для своих треков. Публиковать видео с чужой песней можно только с разрешения правообладателя — иначе площадки его удалят."
  }
];

const FAQ_JSON_LD = {
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: FAQ.map((item) => ({
    "@type": "Question",
    name: item.q,
    acceptedAnswer: { "@type": "Answer", text: item.a }
  }))
};

export default function KaraokePage() {
  return (
    <main className="relative min-h-screen w-full max-w-full overflow-x-clip bg-[linear-gradient(180deg,#0a0b12_0%,#0a0b12_60%,#090a10_100%)] text-white">
      <LandingScrollUnlock />
      <IcmHeader />
      <div className="pointer-events-none absolute -top-40 left-1/2 h-[520px] w-[min(1100px,100%)] -translate-x-1/2 rounded-full bg-[#7b61ff]/14 blur-[150px]" aria-hidden />

      <section className="relative mx-auto max-w-7xl px-6 pt-[7rem] sm:px-8 sm:pt-36">
        <div className="grid items-center gap-10 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:gap-14">
          <div className="min-w-0">
            <SectionTitle as="h1" size="hero" first="Караоке-видео" second="из своего трека" />
            <p className="mt-6 max-w-xl text-[17px] leading-relaxed text-white/60 sm:text-[18px]">
              Разметьте текст под музыку — и получите вертикальное видео с текстом песни для историй, VK Клипов, Reels и
              Shorts, а также TTML для Apple Music и Spotify. Бесплатно и без регистрации — трек не покидает ваш браузер.
            </p>
            <a href="#studio" className={ctaClass("primary", "lg", "mt-9")}>
              Сделать караоке <ArrowDown className="size-4" />
            </a>
          </div>
          <div className="relative mx-auto w-full max-w-[460px]">
            <div aria-hidden className="absolute -inset-8 -z-10 rounded-full bg-[#7b61ff]/18 blur-[90px]" />
            <div className="relative overflow-hidden rounded-[32px] border border-white/[0.08] bg-[#0d0e16] py-10">
              <Image src="/wizard/synced-lyrics-demo-cover.jpg" alt="" fill sizes="460px" className="scale-125 object-cover opacity-50 blur-2xl" />
              <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(13,14,22,0.35),rgba(13,14,22,0.85))]" />
              <div className="relative">
                <KaraokeVisual />
              </div>
            </div>
          </div>
        </div>
      </section>

      <section id="studio" className="relative mx-auto max-w-4xl scroll-mt-28 px-6 pb-28 pt-20 sm:px-8 sm:pt-28">
        <KaraokeStudio />
      </section>

      <section className="relative mx-auto max-w-7xl px-6 pb-28 sm:px-8">
        <SectionTitle first="Караоке" second="за три шага" />
        <ol className="mt-12 grid gap-x-8 gap-y-10 sm:grid-cols-3">
          {STEPS.map((step) => (
            <li key={step.title} className="border-t border-white/[0.12] pt-6">
              <h3 className="text-[19px] font-semibold tracking-[-0.02em]">{step.title}</h3>
              <p className="mt-2 text-[15px] leading-relaxed text-white/55">{step.text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="relative mx-auto grid max-w-7xl gap-10 px-6 pb-16 sm:px-8 lg:grid-cols-[0.8fr_1.4fr] lg:gap-16">
        <div className="lg:sticky lg:top-28 lg:self-start">
          <SectionTitle first="Частые" second="вопросы" />
          <p className="mt-6 max-w-sm text-[15px] leading-relaxed text-white/55">
            Подробнее — в гайде{" "}
            <Link href="/guides/tekst-pesni-i-karaoke" className="text-[#c4b5fd] underline-offset-4 hover:underline">
              «Как добавить текст песни и караоке на Яндекс Музыку и VK Музыку»
            </Link>
            .
          </p>
        </div>
        <FaqAccordion items={FAQ} />
      </section>

      <SiteFooter />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(FAQ_JSON_LD) }} />
    </main>
  );
}
