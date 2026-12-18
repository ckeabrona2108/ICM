import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getServerSession } from "next-auth";
import { ArrowDown, ArrowUpRight, Briefcase, Disc3, Headphones, Link2, Mail, Mic2, Send } from "lucide-react";

import { VkIcon } from "@/components/auth/social-login-buttons";
import { FaqAccordion } from "@/components/landing/faq-accordion";
import { IcmHeader } from "@/components/landing/icm-header";
import { LandingScrollUnlock } from "@/components/landing/landing-scroll-unlock";
import { PartnerApplicationForm } from "@/components/landing/partner-application-form";
import { authOptions } from "@/lib/auth";
import { getActivePartnerAccount } from "@/lib/partner-account";
import { partnerWorkspaceEnabled } from "@/lib/partner-project-schema";
import { prisma } from "@/lib/prisma";
import { TEAM_TELEGRAM_URL } from "@/lib/team-contact";
import { absoluteSiteUrl } from "@/lib/site-metadata";

const description = "ICECREAMMUSIC Partners — профессиональное пространство для студий звукозаписи, звукорежиссёров, продюсеров, битмейкеров и музыкальных лейблов.";
const headline = "Выпускайте музыку. Работайте с артистами.";

export const metadata: Metadata = {
  title: "Партнёрская программа",
  description,
  alternates: { canonical: "/partners" },
  openGraph: {
    title: headline,
    description,
    url: absoluteSiteUrl("/partners"),
    siteName: "ICECREAMMUSIC",
    type: "website",
    locale: "ru_RU",
    images: [{ url: absoluteSiteUrl("/icon-512.png"), alt: "ICECREAMMUSIC" }]
  }
};

const audiences = [
  { icon: Mic2, title: "Студии и звукорежиссёры", description: "Запись вокала и инструментов, сведение, мастеринг и работа с артистами." },
  { icon: Headphones, title: "Битмейкеры и продюсеры", description: "Создание битов, аранжировки и продюсирование треков." },
  { icon: Disc3, title: "Лейблы и специалисты", description: "Дизайн обложек, видео, продвижение, обучение и другие музыкальные услуги." }
];

/** The community chat on VK: partnership requests are also taken there. */
const VK_COMMUNITY_CHAT_URL = "https://vk.me/icecreammusicru";

const faq = [
  { q: "Можно вступить без своей студии?", a: "Да. Программа подходит специалистам и командам, которые работают онлайн, офлайн или совмещают оба формата." },
  { q: "Когда мою витрину увидят клиенты?", a: "После проверки командой ICECREAMMUSIC вы сможете сами опубликовать витрину и делиться ссылкой." },
  { q: "Какие материалы подходят для портфолио?", a: "Добавляйте работы, на публикацию которых у вас есть разрешение. Например, ссылки на выпущенные треки, видео и изображения." },
  { q: "Какие условия действуют для релизов?", a: "Условия зависят от партнёрского тарифа и конкретного релиза. Команда уточнит их при рассмотрении заявки." }
];

const panel = "rounded-[26px] border border-white/[0.08] bg-white/[0.03] p-6";
const primaryLink = "inline-flex min-h-12 w-fit items-center justify-center gap-2 rounded-2xl bg-[#7b61ff] px-6 text-center text-[15px] font-semibold text-white shadow-[0_12px_36px_-10px_rgba(123,97,255,0.75)] transition hover:-translate-y-0.5 hover:bg-[#6a4ff0] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#7b61ff]";
const quietLink = "inline-flex min-h-12 w-fit items-center justify-center gap-2 rounded-2xl border border-white/[0.12] bg-white/[0.04] px-6 text-center text-[15px] font-semibold text-white transition hover:bg-white/[0.08] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#7b61ff]";
const sectionHeading = "text-balance text-3xl font-semibold leading-tight tracking-[-0.035em] sm:text-[40px]";
const eyebrow = "inline-flex items-center rounded-full border border-[#8b5cf6]/25 bg-[#8b5cf6]/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.22em] text-[#c4b5fd]";

/** A small live-looking example of a partner page: what a partner gets, without a stock photo. */
function ShowcaseExample() {
  const services = [
    { title: "Запись вокала", note: "Студия, Neumann U87", price: "1 500 ₽ / час" },
    { title: "Сведение трека", note: "3 дня, 2 правки", price: "4 500 ₽" },
    { title: "Мастеринг", note: "Под стриминги", price: "от 2 500 ₽" }
  ];
  return (
    <div className="relative mx-auto mb-16 w-full max-w-[460px] lg:mb-0" aria-hidden>
      <div className="pointer-events-none absolute -inset-8 rounded-[48px] bg-[radial-gradient(circle_at_60%_30%,rgba(123,97,255,0.35),transparent_60%)] blur-2xl" />
      <div className="relative overflow-hidden rounded-[28px] border border-white/[0.1] bg-[#10111b] shadow-[0_40px_100px_-40px_rgba(0,0,0,0.9)]">
        <div className="flex items-center gap-2 border-b border-white/[0.06] px-4 py-3">
          <span className="size-2.5 rounded-full bg-white/15" /><span className="size-2.5 rounded-full bg-white/15" /><span className="size-2.5 rounded-full bg-white/15" />
          <span className="ml-2 flex-1 truncate rounded-full bg-white/[0.05] px-3 py-1 text-center text-[11px] text-white/55">northline.icecreammusic.net</span>
        </div>
        <div className="relative h-36 overflow-hidden">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/partners/northline-studio.jpg" alt="" className="size-full object-cover" />
          <div className="absolute inset-0 bg-gradient-to-t from-[#10111b] via-transparent to-transparent" />
        </div>
        <div className="px-5 pb-5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/partners/northline-logo.jpg" alt="" className="relative -mt-8 size-16 rounded-[20px] border-4 border-[#10111b] bg-white object-cover" />
          <p className="mt-3 text-xl font-semibold tracking-tight text-white">Northline Studio</p>
          <p className="text-[13px] text-white/55">Запись и сведение · Санкт-Петербург</p>
          <div className="mt-4 space-y-2">
            {services.map((service) => (
              <div key={service.title} className="flex items-center justify-between gap-3 rounded-2xl border border-white/[0.06] bg-white/[0.03] px-3.5 py-2.5">
                <div className="min-w-0">
                  <p className="truncate text-[13.5px] font-semibold text-white">{service.title}</p>
                  <p className="truncate text-[11.5px] text-white/45">{service.note}</p>
                </div>
                <p className="shrink-0 text-[13px] font-semibold text-white">{service.price}</p>
              </div>
            ))}
          </div>
          <div className="mt-4 rounded-2xl bg-[#7b61ff] py-2.5 text-center text-[13px] font-semibold text-white">Оставить заявку</div>
        </div>
      </div>
      <div className="absolute -bottom-12 -left-2 flex animate-floatY motion-reduce:animate-none max-w-[260px] items-center gap-3 rounded-2xl border border-white/[0.1] bg-[#171826]/95 p-3 shadow-[0_20px_50px_-20px_rgba(0,0,0,0.9)] backdrop-blur-xl sm:-left-10">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/partners/request-avatar.jpg" alt="" className="size-10 shrink-0 rounded-full object-cover" />
        <div className="min-w-0">
          <p className="text-[12.5px] font-semibold text-white">Новая заявка</p>
          <p className="truncate text-[11.5px] text-white/55">Миша Лис · Сведение трека</p>
        </div>
      </div>
      <div className="absolute -bottom-6 -right-2 flex max-w-[300px] animate-floatY items-center gap-3 rounded-2xl border border-white/[0.1] bg-[#171826]/95 p-3 shadow-[0_20px_50px_-20px_rgba(0,0,0,0.9)] backdrop-blur-xl motion-reduce:animate-none sm:-right-12">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/partners/request-avatar-3.jpg" alt="" className="size-10 shrink-0 rounded-full object-cover" />
        <div className="min-w-0">
          <p className="text-[12.5px] font-semibold text-white">Новая заявка</p>
          <p className="truncate text-[11.5px] text-white/55">Lil Froze · Мастеринг</p>
        </div>
      </div>
      <div className="absolute -bottom-28 -right-2 flex animate-floatY motion-reduce:animate-none max-w-[310px] items-center gap-3 rounded-2xl border border-white/[0.1] bg-[#171826]/95 p-3 shadow-[0_20px_50px_-20px_rgba(0,0,0,0.9)] backdrop-blur-xl sm:-right-8">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/partners/request-avatar-2.jpg" alt="" className="size-10 shrink-0 rounded-full object-cover" />
        <div className="min-w-0">
          <p className="text-[12.5px] font-semibold text-white">Новая заявка</p>
          <p className="truncate text-[11.5px] text-white/55">Кира Нуар · Запись вокала</p>
        </div>
      </div>
      <div className="absolute -right-2 top-24 hidden animate-floatY motion-reduce:animate-none items-center gap-2 rounded-2xl border border-white/[0.1] bg-[#171826]/95 px-3 py-2 text-[12px] font-semibold text-white shadow-[0_20px_50px_-20px_rgba(0,0,0,0.9)] backdrop-blur-xl sm:flex sm:-right-8">
        <span className="size-2 rounded-full bg-[#2bd38a]" /> Мастер утверждён
      </div>
    </div>
  );
}

// The switch is read when the page is opened: at build time the server's settings are not there yet.
export const dynamic = "force-dynamic";

export default async function PartnersPage() {
  if (process.env.PARTNERS_V2_ENABLED !== "true") notFound();

  const session = await getServerSession(authOptions);
  const partner = session?.user?.id ? await getActivePartnerAccount(prisma, session.user.id).catch(() => null) : null;
  const encodedCallback = encodeURIComponent("/partners#application");
  const requestsEnabled = process.env.PARTNER_REQUESTS_ENABLED === "true";
  const workspaceEnabled = partnerWorkspaceEnabled();
  const steps = [
    { icon: Link2, title: "Соберите витрину", wording: "Добавьте фото, работы, услуги и цены. После проверки витрина откроется на вашем адресе." },
    { icon: Mail, title: requestsEnabled ? "Получите заявку" : "Поделитесь ссылкой", wording: requestsEnabled ? "Клиент опишет задачу и подтвердит email. Заявка появится в кабинете." : "Клиент свяжется с вами по контактам на витрине." },
    ...(workspaceEnabled ? [{ icon: Briefcase, title: "Согласуйте мастер", wording: "В закрытом проекте обсуждайте задачу, обменивайтесь версиями и утвердите мастер." }] : []),
    { icon: Disc3, title: "Подготовьте релиз", wording: workspaceEnabled ? "Артист откроет черновик с утверждённым аудио и заполнит данные для выпуска." : "Подготовьте треки и отправьте релиз через кабинет ICECREAMMUSIC." }
  ];

  return (
    <main className="relative min-h-screen bg-[radial-gradient(circle_at_50%_0%,rgba(94,76,255,0.18),transparent_30%),linear-gradient(180deg,#0a0b12_0%,#090a10_100%)] text-white">
      <LandingScrollUnlock />
      <IcmHeader />
      <div className="pointer-events-none absolute -top-20 left-1/2 h-72 w-[min(860px,100%)] -translate-x-1/2 rounded-full bg-[#7b61ff]/25 blur-[120px]" aria-hidden />
      <div className="relative mx-auto max-w-[1200px] px-4 pb-20 pt-[6.5rem] sm:px-8 sm:pt-32 lg:pb-24">
        <section className="grid items-center gap-14 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,.95fr)] lg:gap-10">
          <div className="min-w-0">
            <span className={eyebrow}>ICECREAMMUSIC Partners</span>
            <h1 className="mt-6 max-w-[14ch] text-balance text-[clamp(2.5rem,6vw,4.6rem)] font-semibold leading-[1.02] tracking-[-0.055em]">
              Выпускайте музыку. <span className="bg-gradient-to-r from-[#a78bfa] via-[#7b61ff] to-[#5d3dd1] bg-clip-text text-transparent">Работайте с артистами.</span>
            </h1>
            <p className="mt-5 max-w-lg text-pretty text-base leading-relaxed text-white/65 sm:text-lg">
              Своя страница с услугами и ценами на вашем адресе. Артисты оставляют заявки, вы ведёте проект до мастера, а релиз выходит на 150+ площадок.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              {partner ? <Link href="/dashboard/partner" className={primaryLink}>Открыть кабинет <ArrowUpRight className="size-4 shrink-0" aria-hidden /></Link> : <a href="#application" className={primaryLink}>Стать партнёром <ArrowUpRight className="size-4 shrink-0" aria-hidden /></a>}
              <a href="#benefits" className={quietLink}>Как это работает <ArrowDown className="size-4 shrink-0" aria-hidden /></a>
            </div>
          </div>
          <ShowcaseExample />
        </section>

        <section id="benefits" aria-labelledby="partner-benefits-heading" className="scroll-mt-24 pt-24 sm:pt-28">
          <h2 id="partner-benefits-heading" className={sectionHeading}>Как это работает</h2>
          <ol className={`mt-8 grid gap-3 sm:grid-cols-2 ${workspaceEnabled ? "lg:grid-cols-4" : "lg:grid-cols-3"}`}>
            {steps.map(({ icon: Icon, title, wording }, index) => (
              <li key={title} className={panel}>
                <div className="flex items-center justify-between">
                  <span className="grid size-11 place-items-center rounded-2xl bg-[#7b61ff]/12 text-[#d6cbff]"><Icon className="size-5" aria-hidden /></span>
                  <span className="text-sm font-semibold text-white/25">0{index + 1}</span>
                </div>
                <h3 className="mt-5 text-lg font-semibold">{title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-white/60">{wording}</p>
              </li>
            ))}
          </ol>
        </section>

        <section aria-labelledby="partner-audience-heading" className="py-24 sm:py-28">
          <h2 id="partner-audience-heading" className={sectionHeading}>Для кого программа</h2>
          <div className="mt-8 grid gap-3 md:grid-cols-3">
            {audiences.map(({ icon: Icon, title, description: audienceDescription }) => (
              <div key={title} className="rounded-[26px] border border-[#8b5cf6]/14 bg-[linear-gradient(180deg,rgba(123,97,255,0.08),rgba(13,13,20,0.92))] p-6">
                <span className="grid size-12 place-items-center rounded-2xl border border-white/[0.08] bg-[#7b61ff]/10 text-[#d6cbff]"><Icon className="size-6" aria-hidden="true" /></span>
                <h3 className="mt-5 text-lg font-semibold">{title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-white/60">{audienceDescription}</p>
              </div>
            ))}
          </div>
        </section>

        <section aria-labelledby="partner-connect-heading" className="mb-20 grid gap-8 rounded-[28px] border border-violet-400/20 bg-violet-400/[0.05] p-6 sm:p-10 lg:grid-cols-[1.15fr_1fr]">
          <div className="space-y-5">
            <span className={eyebrow}>В разработке</span>
            <h2 id="partner-connect-heading" className={sectionHeading}>Partner Connect — твои клиенты всегда на связи.</h2>
            <p className="text-lg leading-relaxed text-white/85">Общайтесь с клиентами через Telegram и ВКонтакте, управляйте заказами и выпускайте музыку, не выходя из партнёрского кабинета ICECREAMMUSIC.</p>
            <p className="text-sm leading-6 text-white/65">Мы расширяем возможности партнёрской платформы ICECREAMMUSIC. Partner Connect позволит музыкальным специалистам работать с клиентами через привычные мессенджеры без необходимости использовать несколько отдельных кабинетов.</p>
          </div>
          <div className="self-center">
            <h3 className="text-xl font-semibold">Что появится в кабинете</h3>
            <ul className="mt-4 divide-y divide-white/10">
              {["Заказ услуги без регистрации клиента", "Собственный Telegram-бот", "Сообщения сообщества VK", "Единый центр переписки", "Управление заказами", "Облачные ссылки на большие файлы", "Согласование готового мастера", "Интеграция с музыкальной дистрибуцией"].map((item) => (
                <li key={item} className="flex items-center gap-3 py-2.5 text-white/80">
                  <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-violet-300" />{item}
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* Conditions first, the questions under them: side by side the two read as one confusing block. */}
        <section aria-labelledby="partner-terms-heading" className="mx-auto max-w-3xl pb-16 sm:pb-20 lg:pb-24">
          <h2 id="partner-terms-heading" className={sectionHeading}>Условия вступления</h2>
          <ol className="mt-6 grid gap-3 sm:grid-cols-3">
            {[
              ["Войдите в аккаунт", "Или создайте его — это бесплатно."],
              ["Оставьте заявку", "Бренд, специализация и пара слов о работе — форма ниже."],
              ["Дождитесь ответа", "Команда уточнит условия. Витрина публикуется после отдельной проверки."]
            ].map(([title, text], index) => (
              <li key={title} className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
                <span className="grid size-7 place-items-center rounded-full bg-violet-400/15 text-sm font-semibold text-violet-200">{index + 1}</span>
                <p className="mt-3 font-semibold text-white">{title}</p>
                <p className="mt-1 text-sm leading-relaxed text-white/60">{text}</p>
              </li>
            ))}
          </ol>
          <h3 className="mb-4 mt-12 text-xl font-semibold">Частые вопросы</h3>
          <FaqAccordion items={faq} />
        </section>

        <section id="application" aria-labelledby="partner-application-heading" className="mt-24 grid scroll-mt-24 gap-7 rounded-[32px] border border-[#8b5cf6]/20 bg-[radial-gradient(circle_at_100%_0%,rgba(123,97,255,0.25),transparent_55%),rgba(255,255,255,0.03)] p-6 sm:p-10 lg:grid-cols-[0.85fr_1.15fr] lg:gap-12">
          <div>
            <h2 id="partner-application-heading" className={sectionHeading}>Заявка на партнёрство</h2>
            <p className="mt-3 text-sm leading-relaxed text-white/60 sm:text-base">Расскажите о специализации и поделитесь работами. Заявка придёт нашей команде, а ответ появится в разделе «Поддержка» вашего аккаунта.</p>
            <a
              href={VK_COMMUNITY_CHAT_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="group mt-6 flex max-w-md items-center gap-3.5 rounded-2xl border border-white/[0.08] bg-white/[0.03] px-4 py-3.5 transition hover:-translate-y-0.5 hover:border-[#0077FF]/50 hover:bg-[#0077FF]/[0.08]"
            >
              <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-[#0077FF]/15 [&_svg]:size-6"><VkIcon /></span>
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] font-semibold text-white">Написать во ВКонтакте</span>
                <span className="block text-[13px] text-white/55">Напишите «Хочу в партнёры» — ответим в сообщениях сообщества</span>
              </span>
              <ArrowUpRight className="size-4 shrink-0 text-white/40 transition group-hover:text-white" aria-hidden />
            </a>
            <a
              href={TEAM_TELEGRAM_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="group mt-3 flex max-w-md items-center gap-3.5 rounded-2xl border border-white/[0.08] bg-white/[0.03] px-4 py-3.5 transition hover:-translate-y-0.5 hover:border-[#2AABEE]/50 hover:bg-[#2AABEE]/[0.08]"
            >
              <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-[#2AABEE]/15 text-[#2AABEE]"><Send className="size-5" aria-hidden /></span>
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] font-semibold text-white">Написать в Telegram</span>
                <span className="block text-[13px] text-white/55">Наша группа @icecreammusicnews — пишите туда, ответим</span>
              </span>
              <ArrowUpRight className="size-4 shrink-0 text-white/40 transition group-hover:text-white" aria-hidden />
            </a>
          </div>
          {partner ? (
            // A partner does not apply again: say so, or the missing form looks like a bug (seen on mobile).
            <div className="self-center">
              <p className="text-sm leading-relaxed text-white/75">Вы уже партнёр ICECREAMMUSIC, поэтому форма заявки скрыта. Всё управление — в кабинете.</p>
              <Link href="/dashboard/partner" className={`${primaryLink} mt-4`}>Открыть кабинет <ArrowUpRight className="size-4 shrink-0" aria-hidden /></Link>
            </div>
          ) : session?.user?.id ? (
            <PartnerApplicationForm />
          ) : (
            <div className="self-center">
              <p className="text-sm leading-relaxed text-white/75">Войдите или создайте аккаунт, чтобы заполнить форму.</p>
              <div className="mt-4 flex flex-wrap gap-3">
                <Link href={`/login?callbackUrl=${encodedCallback}`} className={primaryLink}>Войти</Link>
                <Link href={`/register?callbackUrl=${encodedCallback}`} className={quietLink}>Создать аккаунт</Link>
              </div>
            </div>
          )}
        </section>
      </div>
      <footer className="relative border-t border-white/[0.06]">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-6 py-6 text-sm text-white/70 sm:px-8">
          <Link href="/" className="font-semibold text-white hover:underline">ICECREAMMUSIC</Link>
          <a href="/docs/%D0%9F%D0%BE%D0%BB%D0%B8%D1%82%D0%B8%D0%BA%D0%B0.pdf" className="hover:text-white hover:underline">Политика конфиденциальности</a>
        </div>
      </footer>
    </main>
  );
}
