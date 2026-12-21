import Image from "next/image";
import Link from "next/link";
import type { Metadata } from "next";
import { getServerSession } from "next-auth";
import { ArrowRight, ArrowUpRight } from "lucide-react";

import { FaqAccordion } from "@/components/landing/faq-accordion";
import { IcmHeader } from "@/components/landing/icm-header";
import { LandingScrollUnlock } from "@/components/landing/landing-scroll-unlock";
import { LandingSubscriptionSection } from "@/components/landing/landing-subscription-section";
import { SnippetShowcase } from "@/components/landing/snippet-showcase";
import {
  AppleMusicLogo,
  SoundCloudLogo,
  SpotifyLogo,
  TidalLogo,
  TikTokLogo,
  YouTubeMusicLogo
} from "@/components/landing/platform-logos";
import { TestimonialsColumns, type Testimonial } from "@/components/landing/testimonials-columns";
import { HeroV2 } from "@/components/landing-v2/hero-v2";
import { ReleasePath } from "@/components/landing-v2/release-path";
import {
  AiSection,
  CoverFlow,
  FeatureBento,
  PlatformMarquee,
  SectionTitle,
  PartnerSection,
  PathLinks,
  Spotlight,
  StatTiles,
  ToolsGrid
} from "@/components/landing-v2/sections-v2";
import { authOptions } from "@/lib/auth";
import { getGuide } from "@/lib/guides";
import { RELEASE_BASE_PRICE_RUB } from "@/lib/release-pricing";
import { ctaClass } from "@/components/ui/cta";
import { SiteFooter } from "@/components/landing-v2/site-footer";
import { GuideCover } from "@/components/guides/guide-cover";

/** Draft of the new main page. Not linked anywhere and kept out of search until it replaces «/». */
export const metadata: Metadata = {
  title: { absolute: "Черновик главной — ICECREAMMUSIC" },
  robots: { index: false, follow: false }
};

const PLATFORMS = [
  { name: "Яндекс Музыка", node: <Image src="/landing/platforms/yandex-music.png" alt="" width={38} height={38} className="rounded-full" /> },
  { name: "VK Музыка", node: <Image src="/landing/platforms/vk-music.webp" alt="" width={38} height={38} /> },
  { name: "Spotify", node: <SpotifyLogo size={36} /> },
  { name: "Apple Music", node: <AppleMusicLogo size={36} /> },
  { name: "YouTube Music", node: <YouTubeMusicLogo size={36} /> },
  { name: "TikTok", node: <TikTokLogo size={34} /> },
  { name: "МТС Музыка", node: <Image src="/landing/platforms/mts-music-user.png" alt="" width={36} height={36} /> },
  { name: "Shazam", node: <Image src="/landing/platforms/shazam-user.png" alt="" width={36} height={36} className="rounded-full" /> },
  { name: "SoundCloud", node: <SoundCloudLogo size={36} /> },
  { name: "Tidal", node: <TidalLogo size={34} /> }
];


const GUIDE_SLUGS = ["pitching-reliza", "smart-ssylka-dlya-muzyki", "skolko-platit-yandex-muzyka-za-proslushivanie"];

/** Each guide gets a cover made of the cabinet screen it talks about. */
const FAQ_ITEMS = [
  {
    q: "Можно ли выпустить первый релиз бесплатно?",
    a: "Да, первый сингл — бесплатно для новых артистов. Подпишите договор, привяжите ВКонтакте, подпишитесь на нашу группу и включите уведомления от сообщества."
  },
  {
    q: "Сколько процентов дохода остаётся артисту?",
    a: "На ENTERPRISE — 100%, на PRO — 95%, на STANDARD, разовых релизах и бесплатном сингле — 90%. Начисления видны в разделе «Кошелёк»."
  },
  {
    q: "Что будет с релизами, если подписка закончится?",
    a: "Ничего не удалится: выпущенные релизы остаются на площадках и приносят доход. Новые релизы можно выпускать разово за 449 ₽."
  },
  {
    q: "Как попасть в плейлисты?",
    a: "Подайте заявку в разделе «Промо» не позднее чем за 13 дней до выхода. Команда отправит релиз редакторам, а попадания будут видны в разделе «Плейлисты»."
  },
  {
    q: "Как и когда приходят выплаты?",
    a: "Доход начисляется по квартальным отчётам площадок. Вывести деньги можно по согласованным отчётам от 2 000 ₽."
  }
];

// Отзывы наших артистов из группы ВКонтакте, добавлены 21.12.2026 (тексты и имена подтвердил владелец).
const ARTIST_REVIEWS: Testimonial[] = [
  { name: "Олег Барабанов", avatar: null, text: "Выпускаю уже не первый релиз: всё стабильно, в срок, без сюрпризов. Удобно, что в кабинете сразу видно, на какой стадии трек." },
  { name: "Кирилл Лопатин", avatar: null, text: "Отправил сингл, на модерации подсказали, что поправить в обложке, — через день уже был принят. Быстро и по-человечески." },
  { name: "Рома Шуман", avatar: null, text: "Перешёл от другого дистрибьютора и не пожалел: интерфейс понятный, релизы выходят день в день." },
  { name: "Вадим Строгов", avatar: null, text: "Ребята на связи даже в выходные, помогли срочно поправить метаданные перед выходом трека. Спасибо команде ICECREAMMUSIC!" }
];

export default async function MainV2Page() {
  const session = await getServerSession(authOptions);
  const guides = GUIDE_SLUGS.map((slug) => getGuide(slug)).filter((guide): guide is NonNullable<typeof guide> => Boolean(guide));

  return (
    <main className="relative min-h-screen w-full max-w-full overflow-x-clip bg-[#0a0b12] text-white">
      <LandingScrollUnlock />
      <IcmHeader user={session?.user ?? null} newYear={false} />

      <HeroV2 basePrice={RELEASE_BASE_PRICE_RUB} />

      {/* Platforms */}
      <section className="relative pb-24">
        <PlatformMarquee items={PLATFORMS} />
      </section>

      {/* Release path: stacking cards */}
      <section className="relative mx-auto max-w-6xl px-6 pb-24 sm:px-8">
        <div className="mb-12 flex flex-wrap items-end justify-between gap-6">
          <SectionTitle
            first="Путь релиза"
            second="от файла до плейлистов"
            text="Четыре шага: от загрузки трека до первых подборок и слушателей."
          />
          <Link href="/guides/kak-podgotovit-reliz" className="inline-flex items-center gap-1.5 text-[15px] font-semibold text-[#c4b5fd] hover:text-white">
            Как подготовить релиз <ArrowUpRight className="h-4 w-4" />
          </Link>
        </div>
        <ReleasePath />
      </section>

      {/* Cover flow */}
      <section className="relative mx-auto max-w-7xl px-6 pb-28 sm:px-8">
        <div className="mb-12">
          <SectionTitle
            first="Работать с нами —"
            second="просто"
            text="Наши артисты попадают на обложки редакторских плейлистов, а мы ведём релиз на каждом шаге — от загрузки до питчинга."
          />
        </div>
        <CoverFlow />
      </section>

      {/* Bento with cabinet screenshots */}
      <section className="relative mx-auto max-w-7xl px-6 pb-28 sm:px-8">
        <div className="mb-12">
          <SectionTitle
            first="Всё для дистрибуции и управления"
            second="твоей музыкой"
            text="Релизы, промо, смарт-ссылки и аналитика в одном кабинете. Никаких таблиц и писем в поддержку."
          />
        </div>
        <FeatureBento />
      </section>

      {/* Pricing (live component of the current main page) */}
      <div>
        <LandingSubscriptionSection />
      </div>

      {/* Snippets: the same showcase as on the live main page */}
      <section id="snippets" className="relative mx-auto max-w-7xl px-6 pb-28 sm:px-8">
        <div className="relative overflow-hidden rounded-[32px] border border-white/[0.08] bg-[linear-gradient(180deg,#14151f,#0d0e16)] p-8 sm:p-10 lg:p-12">
          <div aria-hidden className="pointer-events-none absolute -right-24 -top-28 h-[380px] w-[560px] rounded-full bg-[#7b61ff]/14 blur-[130px]" />
          <SnippetShowcase badge={false} />
        </div>
      </section>

      {/* Partners */}
      <section id="partners" className="relative mx-auto max-w-7xl px-6 pb-28 sm:px-8">
        <div className="relative overflow-hidden rounded-[32px] border border-white/[0.08] bg-[linear-gradient(180deg,#14151f,#0d0e16)] p-8 pb-16 sm:p-10 sm:pb-16 lg:p-12 lg:pb-16">
          <div aria-hidden className="pointer-events-none absolute -left-24 -top-28 h-[380px] w-[560px] rounded-full bg-[#7b61ff]/14 blur-[130px]" />
          <PartnerSection />
        </div>
        <div className="mt-5">
          <PathLinks />
        </div>
      </section>

      {/* Tools */}
      <section className="relative mx-auto max-w-7xl px-6 pb-28 sm:px-8">
        <div className="mb-12">
          <SectionTitle first="Инструменты нового уровня" second="для каждого релиза" />
        </div>
        <ToolsGrid />
      </section>

      {/* AI studio */}
      <section id="ai-studio" className="relative mx-auto max-w-7xl px-6 pb-28 sm:px-8">
        <AiSection />
      </section>

      {/* Reviews */}
      <section id="reviews" className="relative mx-auto max-w-7xl px-6 pb-28 sm:px-8">
        <div className="mb-10">
          <SectionTitle first="Что говорят артисты" text="Настоящие отзывы тех, кто выпускает музыку с ICECREAMMUSIC." />
        </div>
        <TestimonialsColumns extra={ARTIST_REVIEWS} />
      </section>

      {/* Audiences + numbers */}
      <section className="relative mx-auto max-w-7xl px-6 pb-28 sm:px-8">
        <div className="mb-12">
          <SectionTitle
            first="Больше, чем"
            second="просто дистрибуция"
            text="Помогаем найти аудиторию: промо, плейлисты, конкурсы в сообществе и партнёры для совместных треков."
          />
        </div>
        <StatTiles />
      </section>

      {/* Journal */}
      <section className="relative mx-auto max-w-7xl px-6 pb-28 sm:px-8">
        <div className="mb-12 flex flex-wrap items-end justify-between gap-6">
          <SectionTitle first="Свежее в гайдах" text="Как выпустить релиз, попасть в плейлисты и вывести деньги со стримингов." />
          <Link href="/guides" className={ctaClass("outline", "md")}>
            Все статьи <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
        <div className="grid gap-5 md:grid-cols-3">
          {guides.map((guide) => (
            <Spotlight
              key={guide.slug}
              href={`/guides/${guide.slug}`}
              className="block overflow-hidden rounded-[32px] border border-white/[0.07] bg-[#0f1018] transition-[transform,border-color] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.98] [@media(hover:hover)]:hover:-translate-y-1 [@media(hover:hover)]:hover:border-[#7b61ff]/40"
            >
              <GuideCover slug={guide.slug} category={guide.category} />
              <div className="relative p-6">
                <p className="text-[13px] text-white/45">{guide.readingMinutes} мин чтения</p>
                <h3 className="mt-2 text-[18px] font-bold leading-snug transition-colors duration-150 group-hover:text-[#c4b5fd]">{guide.title}</h3>
                <p className="mt-2 line-clamp-2 text-[14px] leading-relaxed text-white/50">{guide.description}</p>
              </div>
            </Spotlight>
          ))}
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="relative mx-auto grid max-w-7xl gap-10 px-6 pb-28 sm:px-8 lg:grid-cols-[0.8fr_1.4fr] lg:gap-16">
        <div className="lg:sticky lg:top-28 lg:self-start">
          <SectionTitle first="Частые" second="вопросы" text="Не нашли ответ — напишите нам в Telegram или ВКонтакте." />
        </div>
        <FaqAccordion items={FAQ_ITEMS} />
      </section>

      {/* CTA */}
      <section className="relative mx-auto max-w-7xl px-6 pb-10 sm:px-8">
        <div className="relative overflow-hidden rounded-[32px] border border-white/[0.08] bg-[linear-gradient(135deg,#1a1440,#0f1018_60%)] p-10 text-center sm:p-16">
          <div className="pointer-events-none absolute -top-24 left-1/2 h-72 w-[800px] -translate-x-1/2 rounded-full bg-[#7b61ff]/35 blur-[120px]" />
          <h2 className="relative text-[34px] font-bold tracking-[-0.03em] sm:text-[52px]">Независимый — не значит один</h2>
          <p className="relative mx-auto mt-4 max-w-xl text-[17px] text-white/60">Первый сингл — бесплатно. Дальше — от 449 ₽ за релиз или по подписке.</p>
          <Link
            href="/register"
            className={ctaClass("white", "lg", "relative mt-8")}
          >
            Выпустить релиз <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </section>

      <SiteFooter />
    </main>
  );
}
