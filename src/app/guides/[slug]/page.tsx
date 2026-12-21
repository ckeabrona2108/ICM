import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowRight, Clock3, Lightbulb } from "lucide-react";

import { IcmHeader } from "@/components/landing/icm-header";
import { LandingScrollUnlock } from "@/components/landing/landing-scroll-unlock";
import { SiteFooter } from "@/components/landing-v2/site-footer";
import { ctaClass } from "@/components/ui/cta";
import {
  GUIDE_CATEGORIES,
  GUIDES,
  getGuide,
  getRelatedGuides,
  parseGuideInline,
  stripGuideLinks,
  type GuideBlock
} from "@/lib/guides";
import { absoluteSiteUrl, serializeJsonLd, SITE_NAME } from "@/lib/site-metadata";

export function generateStaticParams() {
  return GUIDES.map((guide) => ({ slug: guide.slug }));
}

export function generateMetadata({ params }: { params: { slug: string } }): Metadata {
  const guide = getGuide(params.slug);
  if (!guide) return { title: "Гайд не найден", robots: { index: false, follow: false } };

  return {
    title: guide.seoTitle,
    description: guide.description,
    keywords: guide.keywords,
    alternates: { canonical: `/guides/${guide.slug}` },
    openGraph: {
      type: "article",
      url: `/guides/${guide.slug}`,
      title: guide.title,
      description: guide.description,
      publishedTime: guide.publishedAt,
      modifiedTime: guide.updatedAt,
      section: GUIDE_CATEGORIES.find((category) => category.id === guide.category)?.title,
      tags: guide.keywords,
      locale: "ru_RU",
      siteName: SITE_NAME,
      images: [{ url: absoluteSiteUrl("/icon-512.png"), width: 512, height: 512, alt: SITE_NAME }]
    }
  };
}

function registerHref(slug: string) {
  return `/register?utm_source=guides&utm_medium=article&utm_campaign=seo&utm_content=${slug}`;
}

function formatDate(value: string) {
  return new Date(value).toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric" });
}

function InlineText({ text }: { text: string }) {
  return (
    <>
      {parseGuideInline(text).map((part, index) =>
        part.type === "link" ? (
          <Link
            key={index}
            href={part.href}
            className="font-medium text-[#c4b5fd] underline decoration-[#7b61ff]/50 underline-offset-[3px] transition hover:text-white hover:decoration-white/60"
          >
            {part.text}
          </Link>
        ) : (
          part.text
        )
      )}
    </>
  );
}

function Block({ block, slug }: { block: GuideBlock; slug: string }) {
  switch (block.type) {
    case "h2":
      return <h2 className="mt-12 text-[24px] font-bold leading-tight tracking-[-0.025em] text-white sm:text-[30px]">{block.text}</h2>;
    case "p":
      return (
        <p className="mt-4 text-[16px] leading-[1.75] text-white/72 sm:text-[17px]">
          <InlineText text={block.text} />
        </p>
      );
    case "list": {
      const ListTag = block.ordered ? "ol" : "ul";
      return (
        <ListTag className="mt-5 space-y-3">
          {block.items.map((item, index) => (
            <li key={item} className="flex gap-3 text-[16px] leading-[1.65] text-white/72 sm:text-[17px]">
              {block.ordered ? (
                <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-[#7b61ff]/20 text-[12px] font-bold text-[#c4b5fd]">
                  {index + 1}
                </span>
              ) : (
                <span className="mt-[11px] h-1.5 w-1.5 shrink-0 rounded-full bg-[#a78bfa]" />
              )}
              <span>
                <InlineText text={item} />
              </span>
            </li>
          ))}
        </ListTag>
      );
    }
    case "tip":
      return (
        <aside className="mt-8 rounded-[20px] border border-amber-300/20 bg-amber-400/[0.06] p-5">
          <p className="flex items-center gap-2 text-[14px] font-bold text-amber-200">
            <Lightbulb className="h-4 w-4" />
            {block.title}
          </p>
          <p className="mt-2 text-[15px] leading-relaxed text-amber-50/80">
            <InlineText text={block.text} />
          </p>
        </aside>
      );
    case "cta":
      return (
        <aside className="mt-12 overflow-hidden rounded-[28px] border border-white/[0.08] bg-[linear-gradient(135deg,#1a1440,#0f1018_60%)] p-6 sm:p-8">
          <p className="text-[22px] font-bold leading-tight tracking-[-0.02em] text-white sm:text-[28px]">{block.title}</p>
          <p className="mt-3 max-w-xl text-[15px] leading-relaxed text-white/65">{block.text}</p>
          <Link
            href={registerHref(slug)}
            className={ctaClass("primary", "md", "mt-6")}
          >
            Выпустить свой первый трек
            <ArrowRight className="h-4 w-4" />
          </Link>
        </aside>
      );
  }
}

export default function GuidePage({ params }: { params: { slug: string } }) {
  const guide = getGuide(params.slug);
  if (!guide) notFound();

  const url = absoluteSiteUrl(`/guides/${guide.slug}`);
  const others = getRelatedGuides(guide, 3);
  const categoryTitle = GUIDE_CATEGORIES.find((category) => category.id === guide.category)?.title;
  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Article",
        headline: guide.title,
        description: guide.description,
        datePublished: guide.publishedAt,
        dateModified: guide.updatedAt,
        inLanguage: "ru-RU",
        mainEntityOfPage: url,
        articleSection: categoryTitle,
        keywords: guide.keywords.join(", "),
        image: absoluteSiteUrl("/icon-512.png"),
        author: { "@type": "Organization", name: SITE_NAME, url: absoluteSiteUrl("/") },
        publisher: {
          "@type": "Organization",
          name: SITE_NAME,
          logo: { "@type": "ImageObject", url: absoluteSiteUrl("/icon-512.png") }
        }
      },
      {
        "@type": "FAQPage",
        mainEntity: guide.faq.map((item) => ({
          "@type": "Question",
          name: item.q,
          acceptedAnswer: { "@type": "Answer", text: stripGuideLinks(item.a) }
        }))
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Главная", item: absoluteSiteUrl("/") },
          { "@type": "ListItem", position: 2, name: "Гайды", item: absoluteSiteUrl("/guides") },
          { "@type": "ListItem", position: 3, name: guide.title, item: url }
        ]
      }
    ]
  };

  return (
    <main className="relative min-h-screen w-full max-w-full overflow-x-clip bg-[linear-gradient(180deg,#0a0b12_0%,#0a0b12_60%,#090a10_100%)] text-white">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }} />
      <LandingScrollUnlock />
      <IcmHeader />

      <div className="pointer-events-none absolute -top-40 left-1/2 h-[520px] w-[min(1100px,100%)] -translate-x-1/2 rounded-full bg-[#7b61ff]/12 blur-[150px]" aria-hidden />
      <article className="relative mx-auto max-w-3xl px-6 pb-16 pt-[7rem] sm:px-8 sm:pt-36">
        <nav aria-label="Навигация" className="flex items-center gap-2 text-[13px] text-white/45">
          <Link href="/guides" className="inline-flex items-center gap-1.5 transition-colors hover:text-white">
            <ArrowLeft className="h-3.5 w-3.5" />
            Все гайды
          </Link>
        </nav>

        <h1 className="mt-6 text-balance text-[34px] font-bold leading-[1.05] tracking-[-0.035em] sm:text-[52px]">{guide.title}</h1>
        <p className="mt-5 text-[17px] font-normal leading-relaxed text-white/60 sm:text-[19px]">{guide.description}</p>
        <p className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-white/40">
          <span>{guide.kicker}</span>
          <span className="inline-flex items-center gap-1.5">
            <Clock3 className="h-3.5 w-3.5" />
            {guide.readingMinutes} мин чтения
          </span>
          <time dateTime={guide.updatedAt}>Обновлено {formatDate(guide.updatedAt)}</time>
        </p>

        <div className="mt-8 border-t border-white/[0.08] pt-2 font-normal">
          {guide.blocks.map((block, index) => (
            <Block key={index} block={block} slug={guide.slug} />
          ))}
        </div>

        <section className="mt-14">
          <h2 className="text-[24px] font-bold tracking-[-0.01em] text-white sm:text-[28px]">Частые вопросы</h2>
          <div className="mt-5 divide-y divide-white/[0.08] rounded-[22px] border border-white/[0.08] bg-white/[0.02]">
            {guide.faq.map((item) => (
              <details key={item.q} className="group px-5 py-4 [&_summary::-webkit-details-marker]:hidden">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-[16px] font-semibold text-white">
                  {item.q}
                  <span className="text-[20px] leading-none text-white/40 transition-transform duration-200 group-open:rotate-45">+</span>
                </summary>
                <p className="mt-3 text-[15px] font-normal leading-relaxed text-white/62">
                  <InlineText text={item.a} />
                </p>
              </details>
            ))}
          </div>
        </section>
      </article>

      {others.length > 0 ? (
        <section className="mx-auto max-w-7xl px-6 pb-24 sm:px-8">
          <h2 className="text-[28px] font-bold tracking-[-0.03em] sm:text-[34px]">Читайте также</h2>
          <div className="mt-8 grid gap-5 sm:grid-cols-3">
            {others.map((item) => (
              <Link
                key={item.slug}
                href={`/guides/${item.slug}`}
                className="group overflow-hidden rounded-[28px] border border-white/[0.07] bg-[linear-gradient(180deg,#14151f,#0d0e16)] transition-[transform,border-color] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.98] [@media(hover:hover)]:hover:-translate-y-1 [@media(hover:hover)]:hover:border-[#7b61ff]/40"
              >
                <div className="p-5">
                  <p className="text-[13px] text-white/45">{item.readingMinutes} мин чтения</p>
                  <p className="mt-2 text-[16px] font-bold leading-snug text-white transition-colors duration-150 group-hover:text-[#c4b5fd]">{item.title}</p>
                </div>
              </Link>
            ))}
          </div>
        </section>
      ) : null}
      <SiteFooter className="mt-0" />
    </main>
  );
}
