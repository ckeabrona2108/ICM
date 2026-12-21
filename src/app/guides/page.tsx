import type { Metadata } from "next";

import { GuidesBrowser } from "@/components/guides/guides-browser";
import { IcmHeader } from "@/components/landing/icm-header";
import { LandingScrollUnlock } from "@/components/landing/landing-scroll-unlock";
import { SectionTitle } from "@/components/landing-v2/sections-v2";
import { SiteFooter } from "@/components/landing-v2/site-footer";
import { GUIDES, getGuidesByCategory } from "@/lib/guides";
import { absoluteSiteUrl, serializeJsonLd, SITE_NAME } from "@/lib/site-metadata";

const DESCRIPTION =
  "Гайды для музыкантов: как выпустить трек на Яндекс Музыку и VK Музыку, попасть в плейлисты, продвигать релиз, получать роялти и разобраться в правах.";

export const metadata: Metadata = {
  title: "Гайды для артистов",
  description: DESCRIPTION,
  alternates: {
    canonical: "/guides"
  },
  openGraph: {
    type: "website",
    url: "/guides",
    title: "Гайды для артистов — ICECREAMMUSIC",
    description: DESCRIPTION,
    locale: "ru_RU",
    siteName: SITE_NAME,
    images: [{ url: absoluteSiteUrl("/icon-512.png"), width: 512, height: 512, alt: SITE_NAME }]
  }
};

const JSON_LD = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "CollectionPage",
      name: "Гайды для артистов",
      description: DESCRIPTION,
      url: absoluteSiteUrl("/guides"),
      inLanguage: "ru-RU",
      mainEntity: {
        "@type": "ItemList",
        itemListElement: GUIDES.map((guide, index) => ({
          "@type": "ListItem",
          position: index + 1,
          url: absoluteSiteUrl(`/guides/${guide.slug}`),
          name: guide.title
        }))
      }
    },
    {
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Главная", item: absoluteSiteUrl("/") },
        { "@type": "ListItem", position: 2, name: "Гайды", item: absoluteSiteUrl("/guides") }
      ]
    }
  ]
};

export default function GuidesPage() {
  const groups = getGuidesByCategory().map((group) => ({
    id: group.id,
    title: group.title,
    description: group.description,
    guides: group.guides.map(({ slug, title, description, readingMinutes, category, kicker }) => ({
      slug,
      title,
      description,
      readingMinutes,
      category,
      kicker
    }))
  }));

  return (
    <main className="relative min-h-screen w-full max-w-full overflow-x-clip bg-[linear-gradient(180deg,#0a0b12_0%,#0a0b12_60%,#090a10_100%)] text-white">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(JSON_LD) }} />
      <LandingScrollUnlock />
      <IcmHeader />
      <div className="pointer-events-none absolute -top-40 left-1/2 h-[520px] w-[min(1100px,100%)] -translate-x-1/2 rounded-full bg-[#7b61ff]/14 blur-[150px]" aria-hidden />

      <section className="relative mx-auto max-w-7xl px-6 pb-24 pt-[7rem] sm:px-8 sm:pt-36">
        <SectionTitle
          as="h1"
          size="hero"
          first="Всё, что нужно знать"
          second="перед релизом"
          text="Простым языком о выпуске музыки: от подготовки трека до денег с прослушиваний."
        />
        <GuidesBrowser groups={groups} />
      </section>
      <SiteFooter />
    </main>
  );
}
