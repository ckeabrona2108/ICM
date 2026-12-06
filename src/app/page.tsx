import Image from "next/image";
import Link from "next/link";
import type { Metadata } from "next";
import { getServerSession } from "next-auth";
import {
  ArrowRight,
  BadgeCheck,
  BarChart3,
  Clock3,
  Globe2,
  Headset,
  Layers3,
  ShieldCheck,
  Sparkles,
  Wallet
} from "lucide-react";

import { FaqAccordion } from "@/components/landing/faq-accordion";
import { HeroCollage } from "@/components/landing/hero-collage";
import { HowItWorks } from "@/components/landing/how-it-works";
import { IcmHeader } from "@/components/landing/icm-header";
import { LandingSubscriptionSection } from "@/components/landing/landing-subscription-section";
import { LandingScrollUnlock } from "@/components/landing/landing-scroll-unlock";
import { SnippetShowcase } from "@/components/landing/snippet-showcase";
import { TestimonialsColumns } from "@/components/landing/testimonials-columns";
import { StandaloneSessionRedirect } from "@/components/pwa/standalone-session-redirect";
import { NewYearBranch } from "@/components/seasonal/new-year-branch";
import { NewYearHat } from "@/components/seasonal/new-year-hat";
import { NewYearSnow } from "@/components/seasonal/new-year-snow";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { isNewYearThemeEnabled } from "@/lib/seasonal-theme";
import { RELEASE_BASE_PRICE_RUB } from "@/lib/release-pricing";
import {
  AppleMusicLogo,
  SoundCloudLogo,
  SpotifyLogo,
  TidalLogo,
  TikTokLogo,
  YouTubeMusicLogo
} from "@/components/landing/platform-logos";
import { Reveal, Stagger, StaggerItem } from "@/components/landing/reveal";
import {
  absoluteSiteUrl,
  serializeJsonLd,
  SITE_DESCRIPTION,
  SITE_NAME
} from "@/lib/site-metadata";

/** Covers made in our AI Studio, shown as a slow strip on the main page. */
const AI_GALLERY_COVERS = [
  { src: "/landing/ai-gallery/ai-cover-1.webp", alt: "Обложка: персонаж в капюшоне на крыше под луной" },
  { src: "/landing/ai-gallery/ai-cover-2.webp", alt: "Обложка: артист под красной луной" },
  { src: "/landing/ai-gallery/ai-cover-8.webp", alt: "Обложка: 3D-персонаж в жёлтом худи с цепью" },
  { src: "/landing/ai-gallery/ai-cover-5.webp", alt: "Обложка: неоновый переулок с граффити" },
  { src: "/landing/ai-gallery/ai-cover-10.webp", alt: "Обложка: двое персонажей в неоновой студии звукозаписи" },
  { src: "/landing/ai-gallery/ai-cover-3.webp", alt: "Обложка: цепь с бриллиантами" },
  { src: "/landing/ai-gallery/ai-cover-7.webp", alt: "Обложка: гитара у штормового моря" },
  { src: "/landing/ai-gallery/ai-cover-4.webp", alt: "Обложка: двое в ночном переулке" },
  { src: "/landing/ai-gallery/ai-cover-9.webp", alt: "Обложка: девушка в розовой кепке на жёлтом фоне" }
];

export const metadata: Metadata = {
  title: {
    absolute: "ICECREAMMUSIC - Дистрибуция музыки"
  },
  description: SITE_DESCRIPTION,
  alternates: {
    canonical: "/"
  }
};

const COMPANY_STATS = [
  {
    kicker: "Старт",
    value: "2023",
    label: "год запуска",
    note: "помогаем артистам пройти путь от подготовки релиза до публикации и сопровождения"
  },
  {
    kicker: "Релизы",
    value: "1 500+",
    label: "релизов",
    note: "выпустили — от первых синглов до полноформатных альбомов"
  },
  {
    kicker: "Доход",
    value: "100%",
    label: "дохода артисту",
    note: "на ENTERPRISE. На PRO — 95%, на STANDARD — 90%"
  },
  {
    kicker: "Охват",
    value: "240+",
    label: "площадок",
    note: "мировые стриминговые сервисы, социальные платформы и локальные музыкальные витрины"
  },
  {
    kicker: "На связи",
    value: "7/7",
    label: "поддержка",
    note: "помогаем с релизами, модерацией, правками и вопросами по выплатам"
  }
] as const;

const WHY_US = [
  {
    icon: ShieldCheck,
    title: "Контроль на каждом этапе",
    description:
      "Вы всегда видите, что происходит с релизом: отправлен ли он на проверку, требует ли правок или уже готов к публикации."
  },
  {
    icon: Clock3,
    title: "Понятный процесс",
    description:
      "Без сложных инструкций и лишней путаницы. Каждый этап релиза последовательно ведёт к публикации."
  },
  {
    icon: Headset,
    title: "Поддержка реальных людей",
    description:
      "Если возникают вопросы, вы можете обратиться к команде и получить помощь по конкретной ситуации."
  },
  {
    icon: Wallet,
    title: "Всё под рукой",
    description:
      "Релизы, статистика, выплаты и история работы находятся в одном кабинете."
  }
] as const;

const SERVICE_STACK = [
  {
    icon: BarChart3,
    title: "Аналитика и отчёты",
    description:
      "Следите за показателями релизов и динамикой прослушиваний."
  },
  {
    icon: Sparkles,
    title: "AI и промо-инструменты",
    description:
      "Используйте дополнительные возможности для продвижения своей музыки."
  },
  {
    icon: Layers3,
    title: "Удобный кабинет",
    description:
      "Вся информация по релизам, выплатам и обращениям собрана в одном месте."
  },
  {
    icon: BadgeCheck,
    title: "Поддержка команды",
    description:
      "Если возникают вопросы или сложности, мы остаёмся на связи и помогаем разобраться."
  }
] as const;

const PLATFORM_MARQUEE_ITEMS = [
  { name: "SoundCloud", Logo: SoundCloudLogo, logoSize: 38 },
  { name: "Tidal", Logo: TidalLogo, logoSize: 36 },
  { name: "Shazam", imageSrc: "/landing/platforms/shazam-user.png", rounded: true, imageClassName: "h-[37px] w-[37px]" },
  { name: "VK Музыка", imageSrc: "/landing/platforms/vk-music.webp", imageClassName: "h-[38px] w-[38px]" },
  { name: "Яндекс Музыка", imageSrc: "/landing/platforms/yandex-music.png", rounded: true, imageClassName: "h-[38px] w-[38px]" },
  { name: "Apple Music", Logo: AppleMusicLogo, logoSize: 38 },
  { name: "Spotify", Logo: SpotifyLogo, logoSize: 38 },
  { name: "YouTube Music", Logo: YouTubeMusicLogo, logoSize: 38 },
  { name: "TikTok", Logo: TikTokLogo, logoSize: 37 },
  { name: "МТС Музыка", imageSrc: "/landing/platforms/mts-music-user.png", imageClassName: "h-[36px] w-[36px]" }
] as const;

const PROMO_CARDS = [
  {
    title: "Громкие новинки",
    subtitle: "VK Музыка",
    imageSrc: "/landing/promo/vk-music-cover.png",
    rotate: "-rotate-[7deg]",
    shift: "translate-y-6 md:translate-y-8",
    textRotate: "-rotate-[2deg]"
  },
  {
    title: "Популярное",
    subtitle: "Яндекс Музыка",
    imageSrc: "/landing/promo/yandex-music-cover.jpg",
    rotate: "rotate-[6deg]",
    shift: "-translate-y-2 md:-translate-y-4",
    textRotate: "rotate-[1deg]"
  }
] as const;

const FAQ_ITEMS = [
  {
    q: "Можно ли выпустить первый релиз бесплатно?",
    a: "Да, первый сингл — бесплатно для новых артистов. Подпишите договор, привяжите ВКонтакте, подпишитесь на нашу группу и включите уведомления от сообщества."
  },
  {
    q: "Сколько процентов дохода остаётся артисту?",
    a: "Зависит от тарифа: на ENTERPRISE — 100%, на PRO — 95%, на STANDARD, разовых релизах и бесплатном сингле — 90%. Доля закрепляется за релизом: считается по тарифу, с которым релиз был отправлен на модерацию. Начисления видны в разделе «Кошелёк» личного кабинета."
  },
  {
    q: "Что будет с релизами, если подписка закончится?",
    a: "Ничего не удалится. Все выпущенные релизы остаются на площадках и продолжают приносить доход, а ваша доля по ним не меняется: она закреплена за тарифом, с которым релиз был отправлен. Без подписки новые релизы можно выпускать разово за 450 ₽ или продлить подписку в любой момент."
  },
  {
    q: "За сколько дней до релиза нужно загрузить трек?",
    a: "Выгрузка на площадки занимает до 5 дней на тарифе STANDARD, до 3 дней на PRO и от 24 часов на ENTERPRISE. Чтобы успеть с правками и питчингом в подборки, загружайте релиз хотя бы за 1–2 недели до даты выхода."
  },
  {
    q: "Как и когда приходят выплаты?",
    a: "Доход начисляется по квартальным отчётам площадок. Вывести деньги можно по согласованным отчётам от 2 000 ₽: физлицо подписывает расписку, самозанятый присылает чек из «Мой налог»."
  },
  {
    q: "Как понять, что релиз принят?",
    a: "Статус виден в кабинете на каждом этапе: проверка, модерация, отгрузка, публикация. Если нужны правки, вы увидите, что именно исправить."
  },
  {
    q: "Какие права передаёт артист?",
    a: "Права на музыку остаются за вами как за правообладателем. Мы распространяем релиз на площадки по условиям договора."
  },
  {
    q: "Можно ли выпускать ремиксы и каверы?",
    a: "Да, если у вас есть разрешение правообладателя оригинала или лицензия на кавер. Без этого площадки снимут релиз."
  }
] as const;

const HOME_PAGE_JSON_LD = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": absoluteSiteUrl("/#organization"),
      name: SITE_NAME,
      url: absoluteSiteUrl("/"),
      logo: absoluteSiteUrl("/icon-512.png"),
      foundingDate: "2023",
      sameAs: ["https://vk.com/icecreammusicru"],
      contactPoint: {
        "@type": "ContactPoint",
        contactType: "customer support",
        availableLanguage: ["Russian"]
      }
    },
    {
      "@type": "WebSite",
      "@id": absoluteSiteUrl("/#website"),
      url: absoluteSiteUrl("/"),
      name: SITE_NAME,
      inLanguage: "ru-RU",
      publisher: {
        "@id": absoluteSiteUrl("/#organization")
      }
    },
    {
      "@type": "Service",
      "@id": absoluteSiteUrl("/#music-distribution"),
      name: "Дистрибуция музыки ICECREAMMUSIC",
      description: SITE_DESCRIPTION,
      serviceType: "Дистрибуция и продвижение музыки",
      provider: {
        "@id": absoluteSiteUrl("/#organization")
      },
      areaServed: "Worldwide",
      audience: {
        "@type": "Audience",
        audienceType: "Независимые артисты, продюсеры и музыкальные лейблы"
      }
    },
    {
      "@type": "FAQPage",
      "@id": absoluteSiteUrl("/#faq-schema"),
      mainEntity: FAQ_ITEMS.map((item) => ({
        "@type": "Question",
        name: item.q,
        acceptedAnswer: {
          "@type": "Answer",
          text: item.a
        }
      }))
    }
  ]
};

const SURFACE_PANEL =
  "border border-white/[0.08] bg-[linear-gradient(180deg,rgba(17,18,28,0.92),rgba(11,13,21,0.88))] shadow-[0_30px_120px_-60px_rgba(91,75,255,0.32)] backdrop-blur-xl";

const SURFACE_PANEL_GLOW =
  "border border-white/[0.08] bg-[linear-gradient(180deg,rgba(17,18,28,0.92),rgba(11,13,21,0.88))] shadow-[0_30px_120px_-60px_rgba(91,75,255,0.32)] backdrop-blur-xl";

type PlatformMarqueeItem = (typeof PLATFORM_MARQUEE_ITEMS)[number];

function isImagePlatformItem(
  item: PlatformMarqueeItem
): item is Extract<PlatformMarqueeItem, { imageSrc: string }> {
  return "imageSrc" in item;
}

function SectionEyebrow({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center rounded-full border border-[#8b5cf6]/25 bg-[#8b5cf6]/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.26em] text-[#c4b5fd]">
      {children}
    </span>
  );
}

export default async function HomePage() {
  const session = await getServerSession(authOptions);
  const newYear = await isNewYearThemeEnabled(prisma);
  const standaloneRedirectTarget = session?.user?.id
    ? session.user.role === "ADMIN"
      ? "/admin"
      : "/dashboard"
    : null;

  return (
    <main className="relative min-h-screen w-full max-w-full bg-[radial-gradient(circle_at_50%_0%,rgba(94,76,255,0.18),transparent_26%),linear-gradient(180deg,#0a0b12_0%,#0a0b12_58%,#090a10_100%)] text-white">
      <LandingScrollUnlock />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(HOME_PAGE_JSON_LD) }}
      />
      <StandaloneSessionRedirect href={standaloneRedirectTarget} />
      <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="blob-a absolute -top-40 left-1/2 h-[600px] w-[1100px] rounded-full bg-[#7b61ff]/15 blur-[160px]" />
        <div className="ambient-orbit-left absolute left-1/2 top-[14%] h-[420px] w-[760px] -translate-x-1/2 rounded-full border border-[#7b61ff]/10 bg-[#7b61ff]/10 blur-[140px]" />
      </div>

      {newYear ? (
        <>
          <NewYearSnow />
          <NewYearBranch className="absolute -left-6 top-0 z-[3] w-32 opacity-90 sm:w-48 lg:w-60" />
          <NewYearBranch mirrored className="absolute -right-6 top-0 z-[3] w-32 opacity-90 sm:w-48 lg:w-60" />
        </>
      ) : null}
      <IcmHeader user={session?.user ?? null} newYear={newYear} />

      <section id="hero" className="relative overflow-x-clip">
        <div className="relative mx-auto grid max-w-7xl gap-10 px-6 pb-8 pt-28 sm:px-8 sm:pb-12 sm:pt-32 lg:grid-cols-[1fr_1.05fr] lg:gap-10 lg:pb-32 lg:pt-36">
          <Reveal>
            <h1 className="max-w-2xl text-balance text-[44px] font-bold leading-[1.04] tracking-[-0.02em] sm:text-[56px] md:text-[68px] lg:text-[76px]">
              <span className="relative inline-block">
                О
                {newYear ? (
                  <NewYearHat className="absolute left-[-0.06em] top-[-0.2em] w-[0.72em] -rotate-[14deg]" />
                ) : null}
              </span>
              т первого трека до первого хита —
              <span className={`block bg-gradient-to-r bg-clip-text text-transparent ${newYear ? "from-[#a78bfa] via-[#8ce8ff] to-[#7b61ff]" : "from-[#a78bfa] via-[#7b61ff] to-[#5d3dd1]"}`}>
                один кабинет
              </span>
            </h1>
            <p className="mt-6 max-w-xl text-[15px] leading-relaxed text-white/65 sm:text-[17px]">
              Релиз на 240+ площадок, смарт-линки со сниппетами, промо и аналитика. Всё,
              чтобы вашу музыку не просто выпустили, а услышали.
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:mt-10 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-5 sm:gap-y-3">
              <Link
                href="/register"
                className="group inline-flex w-full items-center justify-center gap-2.5 rounded-2xl bg-[#7b61ff] px-6 py-4 text-[16px] font-semibold text-white transition-colors hover:bg-[#6a4ff0] sm:w-auto sm:px-7"
              >
                Выпустить релиз бесплатно
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
              </Link>
              <div className="flex items-baseline justify-center gap-2 leading-tight sm:block">
                <div className="flex items-baseline gap-2">
                  <span className="text-[17px] font-semibold tabular-nums text-white sm:text-[24px]">0 ₽</span>
                  <span className="text-[14px] tabular-nums text-white/40 line-through sm:text-[15px]">
                    {RELEASE_BASE_PRICE_RUB} ₽
                  </span>
                </div>
                <div className="text-[13px] text-white/55 sm:mt-0.5">за первый релиз</div>
              </div>
            </div>

            <div
              aria-hidden
              className="pointer-events-none mt-12 overflow-hidden rounded-[18px] [mask-image:linear-gradient(to_right,black_60%,transparent)] lg:hidden"
            >
              <Image
                src="/landing/cabinet/analytics-kpi.webp"
                alt=""
                width={2244}
                height={352}
                sizes="(min-width: 640px) 1200px, 760px"
                className="h-auto w-[200%] max-w-none"
              />
            </div>

            <div aria-hidden className="pointer-events-none relative mt-12 hidden lg:block">
              <div className="absolute -left-8 top-0 w-[1080px] [perspective:1800px] xl:-left-16">
                <div className="origin-top [transform:rotateX(26deg)_rotateZ(-5deg)] [mask-image:linear-gradient(to_right,black_65%,transparent_96%)]">
                  <Image
                    src="/landing/cabinet/analytics-kpi.webp"
                    alt=""
                    width={2244}
                    height={352}
                    sizes="1080px"
                    className="h-auto w-full opacity-[0.85]"
                  />
                </div>
              </div>
            </div>
          </Reveal>

          <div className="relative">
            <HeroCollage />
          </div>
        </div>
      </section>

      <section
        id="company"
        className="relative mx-auto -mt-12 max-w-7xl px-6 pb-18 pt-0 sm:-mt-16 sm:px-8 sm:pb-20 lg:-mt-20 lg:pb-24"
      >
        <Reveal className={`rounded-[34px] p-8 sm:p-10 lg:p-12 ${SURFACE_PANEL}`}>
          <div className="flex flex-col items-center gap-6 text-center">
            <div className="max-w-2xl">
              <SectionEyebrow>Статистика компании</SectionEyebrow>
              <h2 className="mt-4 text-[34px] font-bold leading-[1.02] tracking-tight sm:text-[42px] lg:text-[54px]">
                Работаем с 2023 года
              </h2>
            </div>
            <p className="max-w-2xl text-[15px] leading-relaxed text-white/60 sm:text-[16px]">
              Каждый релиз — это не просто загрузка музыки на площадки. Мы помогаем артистам пройти путь от подготовки релиза до его публикации и дальнейшего сопровождения.
            </p>
          </div>

          <Stagger className="mt-10 grid gap-4 md:grid-cols-2 xl:grid-cols-5" stagger={0.06}>
            {COMPANY_STATS.map((item) => (
              <StaggerItem key={item.label}>
                <div className="flex h-full flex-col rounded-[26px] border border-[#8b5cf6]/14 bg-[linear-gradient(180deg,rgba(123,97,255,0.08),rgba(13,13,20,0.92))] p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
                  <div className="inline-flex self-start rounded-full border border-[#8b5cf6]/20 bg-[#8b5cf6]/10 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.22em] text-[#cfc0ff]">
                    {item.kicker}
                  </div>
                  <div className="mt-4 whitespace-nowrap text-[38px] font-bold leading-none tracking-[-0.04em] text-white sm:text-[42px]">
                    {item.value}
                  </div>
                  <div className="mt-3 text-[12px] font-semibold uppercase tracking-[0.22em] text-[#c4b5fd]">
                    {item.label}
                  </div>
                  <p className="mt-3 text-[13px] leading-relaxed text-white/55">{item.note}</p>
                </div>
              </StaggerItem>
            ))}
          </Stagger>
        </Reveal>
      </section>

      <section id="snippets" className="relative mx-auto max-w-7xl px-6 pb-18 sm:px-8 sm:pb-20 lg:pb-24">
        <Reveal className={`relative overflow-hidden rounded-[36px] p-8 sm:p-10 lg:p-12 ${SURFACE_PANEL_GLOW}`}>
          <div aria-hidden className="pointer-events-none absolute -right-24 -top-28 h-[380px] w-[560px] rounded-full bg-[#7b61ff]/14 blur-[130px]" />
          <SnippetShowcase />
        </Reveal>
      </section>

      <section id="ai-studio" className="relative mx-auto max-w-7xl px-6 pb-18 sm:px-8 sm:pb-20 lg:pb-24">
        <Reveal className={`relative overflow-hidden rounded-[36px] p-8 sm:p-10 lg:p-12 ${SURFACE_PANEL_GLOW}`}>
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_18%_24%,rgba(123,97,255,0.16),transparent_24%),radial-gradient(circle_at_82%_32%,rgba(82,208,255,0.10),transparent_20%)]" />
          <div className="pointer-events-none absolute inset-x-0 top-6 flex justify-center overflow-hidden">
            <span className="select-none whitespace-nowrap text-center text-[64px] font-semibold uppercase tracking-[0.28em] text-white/[0.05] sm:text-[88px] lg:text-[132px]">
              ICECREAM AI
            </span>
          </div>

          <div className="relative mx-auto max-w-4xl text-center">
            <SectionEyebrow>AI-студия</SectionEyebrow>
            <h2 className="mt-4 text-balance text-[34px] font-bold leading-[1.04] tracking-tight sm:text-[42px] lg:text-[54px]">
              Ваша AI-студия для{" "}
              <span className="bg-gradient-to-r from-[#a78bfa] via-[#7b61ff] to-[#5d3dd1] bg-clip-text text-transparent">
                любого контента
              </span>
            </h2>
            <p className="mx-auto mt-6 max-w-3xl text-[15px] leading-relaxed text-white/64 sm:text-[17px]">
              От идеи до готового результата за несколько минут. Генерируйте изображения, видео,
              музыку, тексты, озвучку и многое другое на базе лучших мировых AI-моделей.
            </p>

            <div className="mt-8 flex flex-wrap justify-center gap-3">
              <Link
                href={session?.user?.id ? "/dashboard/ai-studio" : "/register"}
                className="group inline-flex items-center gap-2 rounded-xl bg-[#7b61ff] px-7 py-3.5 text-[15px] font-semibold text-white shadow-[0_12px_36px_-10px_rgba(123,97,255,0.75)] transition-all duration-200 hover:-translate-y-0.5 hover:bg-[#6a4ff0]"
              >
                Начать создавать
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
              </Link>
            </div>

            <div className="mx-auto mt-5 max-w-3xl overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_12%,black_88%,transparent)]">
              <div className="icm-marquee flex min-w-max items-center gap-10 whitespace-nowrap text-[12.5px] leading-relaxed text-white/46 sm:text-[13px]">
                <span>FLUX • GPT Image • Gemini • Imagen • Seedream • Ideogram • Krea • Google Veo 3 • Kling 4.0 / 3.0 / 2.6 • Grok Imagine • ByteDance Seedance 2.0 • Runway Gen-4 • Luma Dream Machine / Ray • MiniMax Hailuo • PixVerse • Vidu • Wan 2.2 • Nano Banana • Suno • Lyria • Mureka • MiniMax Music • ElevenLabs • GPT • Claude • DeepSeek</span>
                <span aria-hidden="true">FLUX • GPT Image • Gemini • Imagen • Seedream • Ideogram • Krea • Google Veo 3 • Kling 4.0 / 3.0 / 2.6 • Grok Imagine • ByteDance Seedance 2.0 • Runway Gen-4 • Luma Dream Machine / Ray • MiniMax Hailuo • PixVerse • Vidu • Wan 2.2 • Nano Banana • Suno • Lyria • Mureka • MiniMax Music • ElevenLabs • GPT • Claude • DeepSeek</span>
              </div>
            </div>
          </div>

          <div className="relative -mx-8 mt-10 overflow-hidden sm:-mx-10 lg:-mx-12 [mask-image:linear-gradient(to_right,transparent,black_8%,black_92%,transparent)]">
            <div className="icm-gallery-marquee flex w-max gap-4">
              {[...AI_GALLERY_COVERS, ...AI_GALLERY_COVERS].map((cover, index) => (
                <div
                  key={`${cover.src}-${index}`}
                  aria-hidden={index >= AI_GALLERY_COVERS.length}
                  className="relative h-[200px] w-[200px] shrink-0 overflow-hidden rounded-[22px] border border-white/[0.08] bg-white/[0.03] shadow-[0_18px_40px_-20px_rgba(0,0,0,0.8)] sm:h-[240px] sm:w-[240px]"
                >
                  <Image src={cover.src} alt={index < AI_GALLERY_COVERS.length ? cover.alt : ""} fill sizes="240px" className="object-cover" />
                </div>
              ))}
            </div>
          </div>
          <p className="relative mt-4 text-center text-[12.5px] text-white/40">Обложки, созданные в AI-студии ICECREAMMUSIC</p>
        </Reveal>
      </section>

      <section className="relative mx-auto max-w-7xl px-6 pb-18 sm:px-8 sm:pb-20 lg:pb-24">
        <div className="grid gap-10 lg:grid-cols-[0.9fr_1.1fr] lg:items-start">
          <Reveal className="lg:sticky lg:top-24">
            <SectionEyebrow>Почему артисты выбирают нас</SectionEyebrow>
            <h2 className="mt-4 text-[34px] font-bold leading-[1.04] tracking-tight sm:text-[42px] lg:text-[54px]">
              Всё необходимое для выпуска музыки в одном месте
            </h2>
            <p className="mt-5 max-w-xl text-[15px] leading-relaxed text-white/60 sm:text-[16px]">
              Мы стараемся сделать процесс выпуска музыки понятным и спокойным — независимо от того, выпускаете вы первый трек или работаете с релизами регулярно.
            </p>
          </Reveal>

          <Stagger className="grid gap-4 md:grid-cols-2" stagger={0.08}>
            {WHY_US.map((item) => {
              const Icon = item.icon;
              return (
                <StaggerItem key={item.title}>
                  <div className="group h-full rounded-[28px] border border-white/[0.08] bg-white/[0.025] p-6 transition-colors hover:border-white/[0.14] hover:bg-white/[0.04]">
                    <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-white/[0.08] bg-[#7b61ff]/10 text-[#d6cbff] shadow-[0_0_40px_-14px_rgba(123,97,255,0.55)]">
                      <Icon className="h-5 w-5" strokeWidth={1.6} />
                    </div>
                    <h3 className="mt-5 text-[22px] font-semibold tracking-tight text-white">
                      {item.title}
                    </h3>
                    <p className="mt-3 text-[14px] leading-relaxed text-white/60">
                      {item.description}
                    </p>
                  </div>
                </StaggerItem>
              );
            })}
          </Stagger>
        </div>
      </section>

      <section id="how" className="relative mx-auto max-w-7xl px-6 pb-18 sm:px-8 sm:pb-20 lg:pb-24">
        <Reveal className="text-center">
          <SectionEyebrow>Процесс</SectionEyebrow>
          <h2 className="mt-4 text-[34px] font-bold tracking-tight sm:text-[42px] lg:text-[54px]">
            Как проходит выпуск релиза
          </h2>
          <p className="mx-auto mt-4 max-w-2xl text-[15px] leading-relaxed text-white/58 sm:text-[16px]">
            Понятный путь от регистрации до публикации и дальнейшей работы с релизом.
          </p>
        </Reveal>

        <Reveal delay={0.08} className="mt-12">
          <HowItWorks />
        </Reveal>
      </section>

      <section className="relative mx-auto max-w-7xl px-6 pb-18 sm:px-8 sm:pb-20 lg:pb-24">
        <Reveal className={`rounded-[34px] p-8 sm:p-10 lg:p-12 ${SURFACE_PANEL_GLOW}`}>
          <div className="grid gap-10 lg:grid-cols-[0.95fr_1.05fr] lg:items-start">
            <div>
              <SectionEyebrow>Не просто дистрибуция</SectionEyebrow>
              <h2 className="mt-4 text-[34px] font-bold leading-[1.04] tracking-tight sm:text-[42px] lg:text-[54px]">
                Помогаем не только выпустить музыку, но и работать с ней дальше
              </h2>
              <p className="mt-5 max-w-xl text-[15px] leading-relaxed text-white/60 sm:text-[16px]">
                После публикации релиз продолжает жить. Поэтому в ICECREAMMUSIC доступны инструменты, которые помогают следить за результатами и управлять дальнейшей работой.
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              {SERVICE_STACK.map((item) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.title}
                    className="rounded-[26px] border border-white/[0.08] bg-[#0d0d14]/90 p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]"
                  >
                    <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white/[0.05] text-white">
                      <Icon className="h-5 w-5" strokeWidth={1.6} />
                    </div>
                    <h3 className="mt-4 text-[19px] font-semibold text-white">{item.title}</h3>
                    <p className="mt-2 text-[14px] leading-relaxed text-white/58">
                      {item.description}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        </Reveal>
      </section>

      <section id="platforms" className="relative mx-auto max-w-7xl px-6 pb-18 sm:px-8 sm:pb-20 lg:pb-24">
        <Reveal className={`overflow-hidden rounded-[36px] py-10 sm:py-12 ${SURFACE_PANEL_GLOW}`}>
          <div className="px-6 text-center sm:px-8">
            <SectionEyebrow>Площадки</SectionEyebrow>
            <h2 className="mt-4 text-[34px] font-bold tracking-tight sm:text-[42px] lg:text-[54px]">
              Выпускайте музыку там, где её слушают
            </h2>
            <p className="mx-auto mt-4 max-w-3xl text-[15px] leading-relaxed text-white/60 sm:text-[16px]">
              Мы доставляем релизы на популярные мировые и локальные музыкальные площадки — от
              глобальных стримингов до российских витрин и соцсетей.
            </p>
            <div className="mt-6 inline-flex items-center gap-3 rounded-[22px] border border-white/[0.08] bg-white/[0.03] px-4 py-3 text-left">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#7b61ff]/10 text-[#d7ccff]">
                <Globe2 className="h-5 w-5" strokeWidth={1.6} />
              </div>
              <div>
                <div className="text-[15px] font-semibold text-white">240+ площадок</div>
                <div className="text-[13px] text-white/55">
                  Spotify, Apple Music, YouTube Music, VK Музыка, Яндекс Музыка, TikTok, Shazam и другие.
                </div>
              </div>
            </div>
          </div>

          <div className="mt-10 space-y-4">
            {[false, true].map((reverse, rowIndex) => {
              const items = [...PLATFORM_MARQUEE_ITEMS, ...PLATFORM_MARQUEE_ITEMS];
              return (
                <div
                  key={rowIndex}
                  className="[mask-image:linear-gradient(to_right,transparent,black_8%,black_92%,transparent)]"
                >
                  <div
                    className={`flex w-max gap-4 whitespace-nowrap ${
                      reverse ? "animate-marqueeReverse" : "animate-marqueeSlow"
                    }`}
                  >
                    {items.map((item, index) => (
                      <div
                        key={`${item.name}-${rowIndex}-${index}`}
                        className="flex items-center gap-3 rounded-full border border-white/[0.08] bg-white/[0.04] px-5 py-3 text-[15px] font-semibold text-white/78 backdrop-blur-md"
                      >
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full border border-white/[0.08] bg-black/20">
                          {"Logo" in item && item.Logo ? (
                            <item.Logo size={"logoSize" in item ? item.logoSize : 38} />
                          ) : isImagePlatformItem(item) ? (
                            <Image
                              src={item.imageSrc}
                              alt={item.name}
                              width={32}
                              height={32}
                              className={`${"imageClassName" in item ? item.imageClassName : "h-8 w-8"} object-contain ${"rounded" in item && item.rounded ? "rounded-[9px]" : ""}`}
                            />
                          ) : null}
                        </div>
                        <span className="text-[20px] font-semibold tracking-tight text-white/72 sm:text-[24px]">
                          {item.name}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </Reveal>
      </section>

      <section id="reviews" className="relative mx-auto max-w-7xl px-6 pb-18 sm:px-8 sm:pb-20 lg:pb-24">
        <Reveal className="text-center">
          <SectionEyebrow>Отзывы</SectionEyebrow>
          <h2 className="mt-4 text-[34px] font-bold tracking-tight sm:text-[42px] lg:text-[54px]">
            Нам доверяют артисты
          </h2>
          <p className="mx-auto mt-4 max-w-2xl text-[15px] leading-relaxed text-white/58 sm:text-[16px]">
            Настоящие отзывы артистов, которые выпускают музыку с ICECREAMMUSIC.
          </p>
        </Reveal>

        <Reveal delay={0.08} className="mt-10">
          <TestimonialsColumns />
        </Reveal>
      </section>

      <section className="relative mx-auto max-w-7xl px-6 pb-18 sm:px-8 sm:pb-20 lg:pb-24">
        <Reveal className={`overflow-hidden rounded-[34px] p-8 sm:p-10 lg:p-12 ${SURFACE_PANEL_GLOW}`}>
          <div className="grid gap-10 lg:grid-cols-[0.9fr_1.1fr] lg:items-center">
            <div className="text-center">
              <SectionEyebrow>Promo</SectionEyebrow>
              <h2 className="mt-4 text-[34px] font-bold leading-[1.04] tracking-tight sm:text-[42px] lg:text-[54px]">
                Поддержка редакторов
              </h2>
              <p className="mx-auto mt-5 max-w-xl text-[15px] leading-relaxed text-white/62 sm:text-[16px]">
                Наша promo-команда отправляет твои релизы напрямую редакторам площадок и помогает
                усиливать шанс на питчинг в заметные подборки.
              </p>
              <p className="mx-auto mt-4 max-w-xl text-[15px] leading-relaxed text-white/62 sm:text-[16px]">
                VK Музыка, Яндекс Музыка и другие витрины получают релизы в аккуратной подаче,
                чтобы качественная музыка не терялась в общем потоке.
              </p>
              <div className="mt-8 flex flex-wrap justify-center gap-3">
                <Link
                  href="/register"
                  className="group inline-flex items-center gap-2 rounded-xl bg-[#7b61ff] px-7 py-3.5 text-[15px] font-semibold text-white shadow-[0_12px_36px_-10px_rgba(123,97,255,0.7)] transition-all duration-200 hover:-translate-y-0.5 hover:bg-[#6a4ff0]"
                >
                  Отправить релиз
                  <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
                </Link>
                <Link
                  href="https://vk.com/icecreammusicru"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-2 rounded-xl border border-white/[0.08] px-5 py-3.5 text-[15px] font-medium text-white/85 transition-colors hover:border-white/[0.16] hover:text-white"
                >
                  Узнать подробнее
                </Link>
              </div>
            </div>

            <div className="relative min-h-[320px] md:min-h-[360px]">
              <div className="pointer-events-none absolute inset-0 rounded-[34px] bg-[radial-gradient(circle_at_62%_36%,rgba(123,97,255,0.24),transparent_34%),radial-gradient(circle_at_80%_18%,rgba(255,255,255,0.08),transparent_18%)] blur-2xl" />
              <div className="absolute inset-0 flex items-center justify-end">
                <div className="relative h-[300px] w-full max-w-[520px] md:h-[340px]">
                  {PROMO_CARDS.map((card, index) => {
                    return (
                      <div
                        key={card.title}
                        className={`absolute top-6 w-[220px] rounded-[30px] border border-white/[0.1] bg-[linear-gradient(180deg,rgba(22,23,36,0.96),rgba(15,16,26,0.94))] p-4 shadow-[0_28px_72px_-34px_rgba(0,0,0,0.82)] backdrop-blur-xl md:w-[248px] ${card.rotate} ${card.shift} ${
                          index === 0 ? "right-[35%]" : "right-[6%]"
                        }`}
                        style={{ animation: `float-soft ${6.8 + index}s ease-in-out ${index * 0.6}s infinite` }}
                      >
                        <div className="relative">
                          <div
                            className="relative h-36 overflow-hidden rounded-[22px] border border-white/10 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] md:h-40"
                          >
                            <Image
                              src={card.imageSrc}
                              alt={card.title}
                              fill
                              sizes="(max-width: 768px) 220px, 248px"
                              className="object-cover"
                            />
                          </div>
                          <div className={`mt-4 text-[28px] font-bold leading-[0.95] tracking-tight text-white ${card.textRotate}`}>
                            {card.title}
                          </div>
                          <div className="mt-2 text-[16px] font-medium text-white/58">
                            {card.subtitle}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </Reveal>
      </section>

      <section id="plugins" className="relative mx-auto max-w-7xl px-6 pb-18 sm:px-8 sm:pb-20 lg:pb-24">
        <Reveal className="relative overflow-hidden rounded-[34px] border border-[#3b82f6]/20 bg-[linear-gradient(135deg,rgba(10,16,34,0.96),rgba(9,10,18,0.94))] p-8 shadow-[0_30px_120px_-50px_rgba(59,130,246,0.6)] sm:p-10 lg:p-12">
          <div aria-hidden className="pointer-events-none absolute -right-20 -top-24 h-[360px] w-[560px] rounded-full bg-[#2563eb]/20 blur-[120px]" />
          <div className="relative grid gap-10 lg:grid-cols-[0.9fr_1.1fr] lg:items-center">
            <div>
              <span className="inline-flex items-center rounded-full border border-[#3b82f6]/30 bg-[#3b82f6]/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.26em] text-[#93c5fd]">
                Новинка · GLAZE Plugins
              </span>
              <h2 className="mt-4 text-[34px] font-bold leading-[1.04] tracking-tight sm:text-[42px] lg:text-[50px]">
                Плагины для вокала и битов
              </h2>
              <p className="mt-5 max-w-xl text-[15px] leading-relaxed text-white/60 sm:text-[16px]">
                <span className="font-semibold text-white/85">GLAZE Vocal</span> — тюн, чистка и
                характер вокала одной ручкой. <span className="font-semibold text-white/85">GLAZE Downloader</span> —
                бит с YouTube сразу в DAW с BPM и тональностью. VST3/AU для macOS и Windows.
              </p>
              <Link
                href="/plugins"
                className="group mt-8 inline-flex items-center gap-2 rounded-xl bg-[linear-gradient(90deg,#2563eb,#6d5dfc)] px-7 py-3.5 text-[15px] font-semibold text-white shadow-[0_14px_40px_-12px_rgba(59,130,246,0.8)] transition-all duration-200 hover:-translate-y-0.5 hover:brightness-110"
              >
                Смотреть плагины
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
              </Link>
            </div>
            <Link href="/plugins" className="grid grid-cols-2 gap-3 py-4 sm:gap-5" aria-label="Плагины GLAZE">
              {[
                { src: "/plugins/glaze-vocal.webp", alt: "GLAZE Vocal", width: 1536, height: 1024, tilt: "-rotate-[3deg]", offset: "" },
                { src: "/plugins/glaze-downloader.webp", alt: "GLAZE Downloader", width: 1672, height: 941, tilt: "rotate-[3deg]", offset: "sm:mt-8" }
              ].map((shot, index) => (
                <div
                  key={shot.src}
                  className={`${shot.tilt} ${shot.offset}`}
                  style={{ animation: `float-soft ${6.8 + index}s ease-in-out ${index * 0.6}s infinite` }}
                >
                  <Image
                    src={shot.src}
                    alt={shot.alt}
                    width={shot.width}
                    height={shot.height}
                    sizes="(min-width: 1024px) 28vw, 50vw"
                    className="aspect-[4/3] h-full w-full rounded-[22px] border border-white/10 object-cover shadow-[0_28px_72px_-34px_rgba(59,130,246,0.85)]"
                  />
                </div>
              ))}
            </Link>
          </div>
        </Reveal>
      </section>

      <LandingSubscriptionSection />

      <section id="faq" className="relative mx-auto max-w-7xl px-6 pb-18 sm:px-8 sm:pb-20 lg:pb-24">
        <Reveal className="text-center">
          <SectionEyebrow>FAQ</SectionEyebrow>
          <h2 className="mt-4 text-[34px] font-bold tracking-tight sm:text-[42px] lg:text-[54px]">
            Частые вопросы
          </h2>
        </Reveal>

        <Reveal delay={0.08} className="mt-12">
          <FaqAccordion items={[...FAQ_ITEMS]} />
        </Reveal>
      </section>

      <section className="relative mx-auto max-w-7xl px-6 pb-20 sm:px-8 lg:pb-28">
        <Reveal className={`relative overflow-hidden rounded-[32px] p-10 text-center sm:p-14 ${SURFACE_PANEL_GLOW}`}>
          <div className="pointer-events-none absolute -top-20 left-1/2 h-72 w-[800px] -translate-x-1/2 rounded-full bg-[#7b61ff]/30 blur-[120px]" />
          <div className="relative">
            <h2 className="mt-4 text-[30px] font-bold tracking-tight sm:text-[40px] lg:text-[48px]">
              Выпускайте музыку вместе с ICECREAMMUSIC
            </h2>
            <p className="mx-auto mt-4 max-w-2xl text-[15px] leading-relaxed text-white/64 sm:text-[16px]">
              Независимый артист — не значит один.
            </p>
            <div className="mt-8 flex flex-wrap justify-center gap-3">
              <Link
                href="/register"
                className="group inline-flex items-center gap-2 rounded-xl bg-[#7b61ff] px-7 py-3.5 text-[15px] font-semibold text-white shadow-[0_12px_36px_-10px_rgba(123,97,255,0.75)] transition-all duration-200 hover:-translate-y-0.5 hover:bg-[#6a4ff0]"
              >
                Выпустить релиз
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
              </Link>
              <Link
                href="https://vk.com/icecreammusicru"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-2 rounded-xl border border-white/[0.08] px-5 py-3.5 text-[15px] font-medium text-white/85 transition-colors hover:border-white/[0.16] hover:text-white"
              >
                Задать вопрос
              </Link>
            </div>
          </div>
        </Reveal>
      </section>

      <footer className="relative border-t border-white/[0.06] bg-transparent">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-4 px-6 py-8 text-[12.5px] text-white/45 sm:flex-row sm:px-8">
          <div className="flex items-center gap-2.5">
            <span className="relative flex h-7 shrink-0 items-center">
              <Image
                src="/brand/logo.png"
                alt="ICM"
                width={317}
                height={400}
                className="h-7 w-auto object-contain"
              />
            </span>
            <span>© 2026 ICECREAMMUSIC</span>
          </div>
          <nav aria-label="Полезное" className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2">
            <Link href="/guides" className="transition hover:text-white">Гайды для артистов</Link>
            <Link href="/plugins" className="transition hover:text-white">Плагины</Link>
          </nav>
        </div>
        <div className="mx-auto max-w-7xl border-t border-white/[0.06] px-6 pb-8 pt-5 text-center text-[12.5px] leading-relaxed text-white/55 sm:px-8">
          <p>ИП Шманцарь Вячеслав Васильевич</p>
          <p>ОГРН: 324390000034601</p>
          <p>ИНН: 391301950740</p>
          <p>+79024226647 (Поддержка по телефону не осуществляется)</p>
        </div>
      </footer>
    </main>
  );
}
