import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getServerSession } from "next-auth";
import { ArrowDown, ArrowRight, ArrowUpRight, Send } from "lucide-react";

import { VkIcon } from "@/components/auth/social-login-buttons";
import { FaqAccordion } from "@/components/landing/faq-accordion";
import { IcmHeader } from "@/components/landing/icm-header";
import { LandingScrollUnlock } from "@/components/landing/landing-scroll-unlock";
import { PartnerApplicationForm } from "@/components/landing/partner-application-form";
import { SectionTitle } from "@/components/landing-v2/sections-v2";
import { SiteFooter } from "@/components/landing-v2/site-footer";
import { StepRail } from "@/components/landing-v2/step-rail";
import { PartnerTelegramDemo } from "@/components/landing-v2/partner-telegram-demo";
import { PartnerBotSetup } from "@/components/landing-v2/partner-bot-setup";
import { PartnerApiSection } from "@/components/landing-v2/partner-api-section";
import { ctaClass } from "@/components/ui/cta";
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


const terms = [
  { title: "Оставьте заявку", text: "Бренд, специализация, пара слов о работе и контакт — форма ниже, без регистрации." },
  { title: "Дождитесь ответа", text: "Команда напишет вам и уточнит условия." },
  { title: "Откройте кабинет", text: "После одобрения создадите аккаунт — витрина публикуется после отдельной проверки." }
];


/** The community chat on VK: partnership requests are also taken there. */
const VK_COMMUNITY_CHAT_URL = "https://vk.me/icecreammusicru";

const faq = [
  { q: "Можно вступить без своей студии?", a: "Да. Программа подходит специалистам и командам, которые работают онлайн, офлайн или совмещают оба формата." },
  { q: "Когда мою витрину увидят клиенты?", a: "После проверки командой ICECREAMMUSIC вы сможете сами опубликовать витрину и делиться ссылкой." },
  { q: "Какие материалы подходят для портфолио?", a: "Добавляйте работы, на публикацию которых у вас есть разрешение. Например, ссылки на выпущенные треки, видео и изображения." },
  { q: "Какие условия действуют для релизов?", a: "Условия зависят от партнёрского тарифа и конкретного релиза. Команда уточнит их при рассмотрении заявки." }
];

/** A small live-looking example of a partner page: what a partner gets, without a stock photo. */
function ShowcaseExample() {
  const services = [
    { title: "Запись вокала", note: "Студия, Neumann U87", price: "1 500 ₽ / час" },
    { title: "Сведение трека", note: "3 дня, 2 правки", price: "4 500 ₽" },
    { title: "Мастеринг", note: "Под стриминги", price: "от 2 500 ₽" }
  ];
  return (
    <div className="relative mx-auto mb-16 w-full max-w-[460px] lg:mb-0" aria-hidden>
      <div className="pointer-events-none absolute -inset-8 rounded-[48px] bg-[radial-gradient(circle_at_60%_30%,rgba(123,97,255,0.22),transparent_60%)] blur-2xl" />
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
      <div className="absolute -bottom-6 -right-2 hidden max-w-[300px] sm:flex animate-floatY items-center gap-3 rounded-2xl border border-white/[0.1] bg-[#171826]/95 p-3 shadow-[0_20px_50px_-20px_rgba(0,0,0,0.9)] backdrop-blur-xl motion-reduce:animate-none sm:-right-12">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/partners/request-avatar-3.jpg" alt="" className="size-10 shrink-0 rounded-full object-cover" />
        <div className="min-w-0">
          <p className="text-[12.5px] font-semibold text-white">Новая заявка</p>
          <p className="truncate text-[11.5px] text-white/55">Lil Froze · Мастеринг</p>
        </div>
      </div>
      <div className="absolute -bottom-28 -right-2 hidden animate-floatY sm:flex motion-reduce:animate-none max-w-[310px] items-center gap-3 rounded-2xl border border-white/[0.1] bg-[#171826]/95 p-3 shadow-[0_20px_50px_-20px_rgba(0,0,0,0.9)] backdrop-blur-xl sm:-right-8">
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
    { title: "Соберите витрину", wording: "Добавьте фото, работы, услуги и цены. После проверки витрина откроется на вашем адресе." },
    { title: requestsEnabled ? "Получите заявку" : "Поделитесь ссылкой", wording: requestsEnabled ? "Клиент опишет задачу и подтвердит email. Заявка появится в кабинете." : "Клиент свяжется с вами по контактам на витрине." },
    ...(workspaceEnabled ? [{ title: "Согласуйте мастер", wording: "В закрытом проекте обсуждайте задачу, обменивайтесь версиями и утвердите мастер." }] : []),
    { title: "Подготовьте релиз", wording: workspaceEnabled ? "Артист откроет черновик с утверждённым аудио и заполнит данные для выпуска." : "Подготовьте треки и отправьте релиз через кабинет ICECREAMMUSIC." }
  ];

  return (
    <main className="relative min-h-screen bg-[linear-gradient(180deg,#0a0b12_0%,#090a10_100%)] text-white">
      <LandingScrollUnlock />
      <IcmHeader />
      <div className="pointer-events-none absolute -top-40 left-1/2 h-[520px] w-[min(1100px,100%)] -translate-x-1/2 rounded-full bg-[#7b61ff]/14 blur-[150px]" aria-hidden />
      <div className="relative mx-auto max-w-7xl px-6 pb-24 pt-[7rem] sm:px-8 sm:pt-36">
        <section className="grid items-center gap-14 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,.95fr)] lg:gap-10">
          <div className="min-w-0">
            <SectionTitle as="h1" size="hero" first="Выпускайте музыку." second="Работайте с артистами." />
            <p className="mt-6 max-w-lg text-pretty text-[17px] leading-relaxed text-white/60 sm:text-[18px]">
              Своя страница с услугами и ценами на вашем адресе. Артисты оставляют заявки, вы ведёте проект до мастера, а релиз выходит на 150+ площадок.
            </p>
            <div className="mt-9 flex flex-wrap gap-3">
              {partner ? (
                <Link href="/dashboard/partner" className={ctaClass("white", "lg", "group")}>
                  Открыть кабинет <ArrowUpRight className="size-4 shrink-0" aria-hidden />
                </Link>
              ) : (
                <a href="#application" className={ctaClass("white", "lg", "group")}>
                  Стать партнёром <ArrowRight className="size-4 shrink-0" aria-hidden />
                </a>
              )}
              <a href="#benefits" className={ctaClass("outline", "lg")}>
                Как это работает <ArrowDown className="size-4 shrink-0" aria-hidden />
              </a>
            </div>
          </div>
          <ShowcaseExample />
        </section>

        <section id="benefits" aria-labelledby="partner-benefits-heading" className="scroll-mt-28 pt-28 sm:pt-36">
          <div id="partner-benefits-heading">
            <SectionTitle first="Как это работает" second="от витрины до релиза" />
          </div>
          <StepRail
            steps={steps.map(({ title, wording }) => ({ title, text: wording }))}
            columns={workspaceEnabled ? "sm:grid-cols-2 lg:grid-cols-4" : "sm:grid-cols-3"}
          />
        </section>

        {workspaceEnabled ? (
          <section aria-labelledby="partner-telegram-heading" className="pt-28 sm:pt-36">
            <div id="partner-telegram-heading" className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
              <SectionTitle first="Telegram, ВКонтакте или сайт" second="все заявки — в одном кабинете" />
              <p className="max-w-md text-[16px] font-normal leading-relaxed text-white/55">
                Клиент пишет туда, где ему удобно: боту студии в Telegram, сообществу ВКонтакте или прямо на сайте студии. Записи, заявки и покупки битов падают в кабинет, а ответ уходит клиенту обратно в тот же чат.
              </p>
            </div>
            <div className="mt-12">
              <PartnerTelegramDemo />
            </div>
            <div className="mt-4">
              <PartnerBotSetup />
            </div>
            <ul className="mt-8 grid gap-x-8 gap-y-6 sm:grid-cols-3">
              {[
                { title: "Своя страница", text: "Витрина с работами, услугами и ценами на вашем адресе." },
                { title: "Любые услуги", text: "Запись на студию, сведение, мастеринг, биты — каждая заявка со своим статусом." },
                { title: "Всё в одном проекте", text: "Переписка, файлы и версии мастера хранятся вместе с заявкой." }
              ].map((f) => (
                <li key={f.title} className="border-t border-white/[0.08] pt-5">
                  <p className="text-[17px] font-semibold tracking-[-0.02em]">{f.title}</p>
                  <p className="mt-1.5 text-[15px] font-normal leading-relaxed text-white/50">{f.text}</p>
                </li>
              ))}
            </ul>
          </section>
        ) : null}


        <PartnerApiSection />

        <section aria-labelledby="partner-terms-heading" className="pt-28 sm:pt-36">
          <div id="partner-terms-heading">
            <SectionTitle first="Условия вступления" second="три шага" />
          </div>
          <StepRail steps={terms} columns="sm:grid-cols-3" />
        </section>

        <section className="grid gap-10 pt-28 sm:pt-36 lg:grid-cols-[0.8fr_1.4fr] lg:gap-16">
          <div className="lg:sticky lg:top-28 lg:self-start">
            <SectionTitle first="Частые" second="вопросы" />
          </div>
          <FaqAccordion items={faq} />
        </section>

        <section id="application" aria-labelledby="partner-application-heading" className="mt-28 grid scroll-mt-28 gap-10 rounded-[32px] border border-white/[0.08] bg-[linear-gradient(180deg,#14151f,#0d0e16)] p-6 sm:mt-36 sm:p-10 lg:grid-cols-[0.85fr_1.15fr] lg:gap-14 lg:p-12">
          <div>
            <h2 id="partner-application-heading" className="text-[32px] font-bold leading-[1.05] tracking-[-0.035em] sm:text-[44px]">
              Заявка
              <span className="block text-white/35">на партнёрство</span>
            </h2>
            <p className="mt-4 text-[15.5px] leading-relaxed text-white/55">Расскажите о специализации и поделитесь работами. Регистрироваться для заявки не нужно: команда ответит туда, где вам удобно.</p>
            <a
              href={VK_COMMUNITY_CHAT_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="group mt-7 flex max-w-md items-center gap-3.5 rounded-2xl border border-white/[0.08] bg-white/[0.03] px-4 py-3.5 transition-[transform,border-color,background-color] duration-150 active:scale-[0.98] [@media(hover:hover)]:hover:border-[#0077FF]/50 [@media(hover:hover)]:hover:bg-[#0077FF]/[0.08]"
            >
              <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-[#0077FF]/15 [&_svg]:size-6"><VkIcon /></span>
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] font-semibold text-white">Написать во ВКонтакте</span>
                <span className="block text-[13px] text-white/55">Напишите «Хочу в партнёры» — ответим в сообщениях сообщества</span>
              </span>
              <ArrowUpRight className="size-4 shrink-0 text-white/40 transition-colors group-hover:text-white" aria-hidden />
            </a>
            <a
              href={TEAM_TELEGRAM_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="group mt-3 flex max-w-md items-center gap-3.5 rounded-2xl border border-white/[0.08] bg-white/[0.03] px-4 py-3.5 transition-[transform,border-color,background-color] duration-150 active:scale-[0.98] [@media(hover:hover)]:hover:border-[#2AABEE]/50 [@media(hover:hover)]:hover:bg-[#2AABEE]/[0.08]"
            >
              <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-[#2AABEE]/15 text-[#2AABEE]"><Send className="size-5" aria-hidden /></span>
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] font-semibold text-white">Написать в Telegram</span>
                <span className="block text-[13px] text-white/55">Наша группа @icecreammusicnews — пишите туда, ответим</span>
              </span>
              <ArrowUpRight className="size-4 shrink-0 text-white/40 transition-colors group-hover:text-white" aria-hidden />
            </a>
          </div>
          {partner ? (
            // A partner does not apply again: say so, or the missing form looks like a bug (seen on mobile).
            <div className="self-center">
              <p className="text-[15px] leading-relaxed text-white/70">Вы уже партнёр ICECREAMMUSIC, поэтому форма заявки скрыта. Всё управление — в кабинете.</p>
              <Link href="/dashboard/partner" className={ctaClass("primary", "lg", "mt-5")}>
                Открыть кабинет <ArrowUpRight className="size-4 shrink-0" aria-hidden />
              </Link>
            </div>
          ) : session?.user?.id ? (
            <PartnerApplicationForm />
          ) : (
            <PartnerApplicationForm guest loginHref={`/login?callbackUrl=${encodedCallback}`} />
          )}
        </section>
      </div>
      <SiteFooter className="mt-8" />
    </main>
  );
}
