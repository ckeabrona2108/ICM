import Image from "next/image";
import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import {
  ArrowLeft,
  ArrowUpRight,
  AudioWaveform,
  BadgeCheck,
  Clapperboard,
  Clock3,
  Disc3,
  Globe2,
  ImageIcon,
  Inbox,
  MapPin,
  Mic2,
  Music2,
  SlidersHorizontal,
  Sparkles,
  type LucideIcon
} from "lucide-react";

import { LandingScrollUnlock } from "@/components/landing/landing-scroll-unlock";
import { LegacyPassportBadge } from "@/components/legacy/passport-card";
import { SmartLinkShareButton } from "@/components/smart-link/smart-link-share-button";
import type { PassportBadge } from "@/lib/legacy/passport";
import type { readPublicShowcase } from "@/lib/partner-showcase";
import { embedHeight, isAudioFile, portfolioEmbed } from "@/lib/partner-embed";
import { showcaseKind, type ShowcaseKind } from "@/lib/partner-showcase-kind";
import { weekdays, zoneLabel } from "@/lib/partner-week";
import type { Portfolio, Profile, Service } from "@/lib/partner-showcase-schema";
import { showcaseContact, showcaseMediaUrl, showcaseShareLinks } from "./showcase-links";
import { channelNames } from "./channel-notice";
import { ShowcaseLicensePicker } from "./showcase-license-picker";
import { ShowcasePlayerProvider, TrackRow, type ShowcaseTrack } from "./showcase-player";
import { ShowcaseRequestForm } from "./showcase-request-form";
import { ShowcaseSheet } from "./showcase-sheet";

type Showcase = NonNullable<Awaited<ReturnType<typeof readPublicShowcase>>>;

const workModes: Record<Profile["workMode"], string> = {
  online: "Онлайн",
  offline: "В студии",
  hybrid: "Онлайн и в студии"
};

const portfolioKinds: Record<Portfolio["kind"], string> = {
  audio: "Аудио",
  release: "Релиз",
  image: "Изображение",
  video: "Видео",
  platform: "На площадках",
  icm: "Релиз ICECREAMMUSIC"
};

const card = "rounded-[24px] border border-white/[0.08] bg-white/[0.03]";
const focus = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7b61ff]/70";
const primary = `inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-[var(--showcase-accent)] px-6 text-[15px] font-semibold text-white shadow-[0_12px_36px_-12px_rgba(123,97,255,0.8)] transition hover:-translate-y-0.5 hover:brightness-110 ${focus}`;
const secondary = `inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl border border-white/[0.12] bg-white/[0.04] px-6 text-[15px] font-semibold text-white transition hover:bg-white/[0.08] ${focus}`;
const eyebrow = "text-[11px] font-semibold uppercase tracking-[0.2em] text-[#c4b5fd]";
const sectionTitle = "text-[26px] font-semibold tracking-[-0.03em] text-white sm:text-[30px]";

export function servicePrice(service: Pick<Service, "priceType" | "amount" | "currency">): string {
  if (service.priceType === "free") return "Бесплатно";
  if (service.priceType === "quote" || service.amount == null) return "По договорённости";
  const price = new Intl.NumberFormat("ru-RU", {
    style: "currency",
    currency: service.currency,
    maximumFractionDigits: 2,
    minimumFractionDigits: 0
  }).format(service.amount);
  if (service.priceType === "from") return `от ${price}`;
  if (service.priceType === "hourly") return `${price} / час`;
  return price;
}

function initials(name: string) {
  return name.split(/\s+/u).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("") || "★";
}

function ShowcaseImage({ src, alt, sizes, eager = false }: { src: string; alt: string; sizes: string; eager?: boolean }) {
  const validSrc = showcaseMediaUrl(src);
  if (!validSrc) return null;
  return (
    <Image
      src={validSrc}
      alt={alt}
      fill
      unoptimized
      sizes={sizes}
      loading={eager ? "eager" : "lazy"}
      referrerPolicy="no-referrer"
      className="object-cover"
    />
  );
}

function Avatar({ profile, className }: { profile: Profile; className: string }) {
  return (
    <div className={`relative grid shrink-0 place-items-center overflow-hidden bg-[linear-gradient(135deg,var(--showcase-accent),#18152b)] font-semibold text-white ${className}`}>
      {showcaseMediaUrl(profile.logoUrl) ? <ShowcaseImage src={profile.logoUrl} alt="" sizes="96px" eager /> : initials(profile.brandName)}
    </div>
  );
}

function ShowcaseFrame({ profile, siteUrl, share, actions, children }: {
  profile: Profile;
  siteUrl: string;
  share: string | null;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <main style={{ "--showcase-accent": profile.accent ?? "#7b61ff" } as CSSProperties} className="relative min-h-screen bg-[radial-gradient(circle_at_50%_0%,rgba(94,76,255,0.2),transparent_32%),linear-gradient(180deg,#0a0b12_0%,#090a10_100%)] text-white">
      {share && <LandingScrollUnlock />}
      {showcaseMediaUrl(profile.backgroundUrl ?? "") ? (
        // The partner's own background stays still behind the page, darkened so cards and text read on any picture.
        <div aria-hidden className="pointer-events-none fixed inset-0 overflow-hidden">
          <div className="absolute -inset-4 blur-[3px]"><ShowcaseImage src={profile.backgroundUrl ?? ""} alt="" sizes="100vw" eager /></div>
          <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(9,10,16,0.62)_0%,rgba(9,10,16,0.82)_40%,rgba(9,10,16,0.9)_100%)]" />
        </div>
      ) : (
        <div className="pointer-events-none absolute left-1/2 top-0 h-72 w-[min(900px,100%)] -translate-x-1/2 rounded-full bg-[var(--showcase-accent)] opacity-20 blur-[120px]" aria-hidden />
      )}
      <div className="relative mx-auto max-w-[1120px] px-4 pb-10 pt-4 sm:px-8 sm:pt-6">
        <nav className="mb-5 flex min-w-0 items-center justify-between gap-3" aria-label="Витрина">
          <a href={siteUrl} className={`flex min-w-0 items-center gap-2.5 rounded-xl ${focus}`}>
            <Avatar profile={profile} className="size-9 rounded-xl text-sm" />
            <span className="truncate text-[15px] font-semibold">{profile.brandName || "Витрина"}</span>
          </a>
          <div className="flex shrink-0 items-center gap-2">
            {share ? <SmartLinkShareButton {...showcaseShareLinks(share)} /> : null}
            {actions}
          </div>
        </nav>
        {children}
        <footer className="mt-16 flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] pt-6 text-sm text-white/45">
          <span>{profile.brandName}</span>
          <Link href="/partners" className={`inline-flex items-center gap-1.5 rounded-md hover:text-white ${focus}`}>
            Работает на ICECREAMMUSIC <ArrowUpRight className="size-3.5" aria-hidden />
          </Link>
        </footer>
      </div>
    </main>
  );
}

function Notes({ text }: { text: string }) {
  return <p className="whitespace-pre-line break-words text-[15px] leading-relaxed text-white/70">{text}</p>;
}

function Facts({ items }: { items: Array<[string, string]> }) {
  const available = items.filter(([, value]) => value);
  if (!available.length) return null;
  return (
    <dl className="divide-y divide-white/[0.06]">
      {available.map(([label, value]) => (
        <div key={label} className="flex items-start justify-between gap-4 py-2.5 text-sm first:pt-0 last:pb-0">
          <dt className="shrink-0 text-white/50">{label}</dt>
          <dd className="min-w-0 break-words text-right font-medium text-white/90">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function hasContacts(profile: Profile) {
  return profile.contacts.some(Boolean) || profile.socialLinks.some(Boolean);
}

function ContactCard({ profile }: { profile: Profile }) {
  if (!hasContacts(profile)) return null;
  return (
    <section id="contacts" className={`scroll-mt-6 p-5 ${card}`}>
      <h2 className="text-base font-semibold">Контакты</h2>
      <ContactList profile={profile} />
    </section>
  );
}

/** Everything a client needs to reach the partner, shown in the «Связаться» window. */
function ContactPanel({ showcase, preview, canRequest, serviceSlug, subject }: {
  showcase: Showcase; preview: boolean; canRequest: boolean; serviceSlug?: string;
  /** A short request about one thing on the page, such as work with a team member. */
  subject?: string;
}) {
  const { profile, services } = showcase;
  const channels = preview ? [] : showcase.channels ?? [];
  const contacts = hasContacts(profile);
  const service = serviceSlug ? services.find((item) => item.slug === serviceSlug) : undefined;
  return (
    <div className="space-y-6">
      <p className="text-[15px] leading-relaxed text-white/70">
        {service ? <>Услуга: <b className="font-semibold text-white">{service.title}</b>. </> : null}
        {subject ? <><b className="font-semibold text-white">{subject}</b>. </> : null}
        {canRequest
          ? "Оставьте заявку: опишите задачу, и студия ответит удобным для вас способом. Или напишите напрямую."
          : contacts || channels.length ? "Напишите студии напрямую, удобным для вас способом." : "Студия пока не добавила контакты."}
      </p>
      {channels.length ? (
        <div className="flex flex-wrap gap-2">
          {channels.map(({ channel, url }) => (
            <a key={channel} href={url} target="_blank" rel="noreferrer" className={primary}>
              Написать в {channelNames[channel]} <ArrowUpRight aria-hidden className="size-4" />
            </a>
          ))}
        </div>
      ) : null}
      {contacts ? (
        <section>
          <h3 className="text-sm font-semibold text-white/60">Контакты</h3>
          <ContactList profile={profile} />
        </section>
      ) : null}
      {canRequest ? (
        <ShowcaseRequestForm
          partnerSlug={profile.slug}
          channels={showcase.channels?.map(({ channel }) => channel)}
          serviceSlug={serviceSlug}
          subject={subject}
          services={serviceSlug ? undefined : services.map((item) => ({ slug: item.slug, title: `${item.title} · ${servicePrice(item)}` }))}
        />
      ) : preview ? (
        <p className="rounded-2xl border border-dashed border-white/15 p-4 text-sm leading-relaxed text-white/60">
          Это предпросмотр. На опубликованной витрине здесь будет форма заявки: клиент опишет задачу и оставит контакт,
          а заявка придёт в кабинет в раздел «Заявки».
        </p>
      ) : null}
    </div>
  );
}

function ContactList({ profile }: { profile: Profile }) {
  const channels = [...new Set([...profile.contacts, ...profile.socialLinks])]
    .filter(Boolean)
    .map((value) => ({ value, ...showcaseContact(value) }));
  return (
      <ul className="mt-3 space-y-1.5">
        {channels.map(({ value, label, href }) => (
          <li key={value}>
            {href ? (
              <a
                href={href}
                target={href.startsWith("https:") ? "_blank" : undefined}
                rel="noreferrer noopener"
                className={`flex min-h-10 items-center justify-between gap-2 rounded-xl bg-white/[0.04] px-3 text-sm font-medium text-white/85 transition hover:bg-white/[0.08] hover:text-white ${focus}`}
              >
                <span className="min-w-0 truncate">{label}</span>
                <ArrowUpRight aria-hidden className="size-4 shrink-0 text-white/40" />
              </a>
            ) : (
              <span className="block break-words rounded-xl bg-white/[0.04] px-3 py-2.5 text-sm text-white/75">{label}</span>
            )}
          </li>
        ))}
      </ul>
  );
}

/** The whole service, as it opens in its window from the showcase. */
function ServiceDetails({ service, showcase }: { service: Service; showcase: Showcase }) {
  const image = showcaseMediaUrl(service.imageUrl) ? service.imageUrl : null;
  const terms = [
    { label: "Что входит", value: service.included },
    { label: "Что подготовить", value: service.requirements },
    { label: "Дополнительно", value: service.options }
  ].filter(({ value }) => value);
  return (
    <div className="space-y-5">
      {image ? (
        <div className="relative -mx-5 -mt-5 aspect-[2/1] bg-white/[0.04] sm:-mx-6">
          <ShowcaseImage src={image} alt="" sizes="640px" />
        </div>
      ) : null}
      <div>
        {service.category ? <p className={eyebrow}>{service.category}</p> : null}
        <h3 className="mt-1.5 break-words text-[26px] font-semibold leading-tight tracking-[-0.03em]">{service.title}</h3>
        {service.summary ? <p className="mt-2 break-words text-[15px] leading-relaxed text-white/70">{service.summary}</p> : null}
      </div>
      <section className={`p-4 ${card}`}>
        <p className="text-sm text-white/50">Стоимость</p>
        <p className="mt-0.5 text-[24px] font-semibold tracking-tight">{servicePrice(service)}</p>
        <div className="mt-3">
          <Facts items={[
            ["Срок", service.turnaround],
            ["Правки", service.revisions != null ? String(service.revisions) : ""],
            ["Формат", workModes[service.workMode]]
          ]} />
        </div>
      </section>
      {service.description ? <section><h4 className="mb-2 font-semibold">Об услуге</h4><Notes text={service.description} /></section> : null}
      {terms.map(({ label, value }) => <section key={label}><h4 className="mb-2 font-semibold">{label}</h4><Notes text={value} /></section>)}
      {service.studio && showcase.studioUrl ? (
        <a href={showcase.studioUrl} className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-sm font-semibold text-[#c4b5fd] hover:text-white ${focus}`}>
          <Mic2 aria-hidden className="size-3.5" /> Выбрать время в студии
        </a>
      ) : null}
    </div>
  );
}

function ServiceCard({ service, href, details, contact, contactLabel }: {
  service: Service; href: string; details: ReactNode; contact: ReactNode; contactLabel: string;
}) {
  return (
    <ShowcaseSheet href={href} title={service.title} details={details} contact={contact} contactLabel={contactLabel}
      className={`group flex min-w-0 flex-col overflow-hidden ${card} transition hover:-translate-y-0.5 hover:border-[#7b61ff]/40 hover:bg-white/[0.05] ${focus}`}>
      <div className="flex flex-1 flex-col p-5">
        {(() => {
          const Icon = serviceIcon(service);
          return (
            <span aria-hidden className="mb-4 grid size-11 place-items-center rounded-[14px] bg-[color-mix(in_srgb,var(--showcase-accent)_16%,transparent)] text-[#c4b5fd]">
              <Icon className="size-5" />
            </span>
          );
        })()}
        {service.category ? <p className={eyebrow}>{service.category}</p> : null}
        <h3 className="mt-1.5 break-words text-lg font-semibold tracking-tight">{service.title}</h3>
        {service.summary ? <p className="mt-1.5 line-clamp-2 break-words text-sm leading-relaxed text-white/60">{service.summary}</p> : null}
        <div className="mt-auto pt-5">
          <p className="break-words text-[20px] font-semibold tracking-tight">{servicePrice(service)}</p>
          {service.turnaround ? (
            <p className="mt-0.5 flex items-center gap-1.5 text-xs text-white/50"><Clock3 className="size-3 shrink-0" aria-hidden />{service.turnaround}</p>
          ) : null}
        </div>
        <span className="mt-4 inline-flex min-h-10 items-center justify-center rounded-xl bg-[var(--showcase-accent)] px-4 text-sm font-semibold text-white transition group-hover:brightness-110">
          {contactLabel === "Связаться" ? "Подробнее" : "Заказать"}
        </span>
      </div>
    </ShowcaseSheet>
  );
}

function ShowcasePortfolio({ items, services, serviceHref }: {
  items: Showcase["portfolio"]; services: Showcase["services"]; serviceHref: (slug: string) => string;
}) {
  const featured = items.filter((item) => item.featured).slice(0, 10);
  const rest = items.filter((item) => !featured.includes(item));
  const cards = (works: typeof items) => (
      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        {works.map((item) => {
          const image = item.coverUrl || (item.kind === "image" ? item.url : "");
          const resource = showcaseMediaUrl(item.url);
          const detail = [item.client, item.role].filter(Boolean).join(" · ");
          const embed = item.kind !== "image" ? portfolioEmbed(item.url) : null;
          const linked = services.find((s) => s.slug === item.serviceSlug);
          const tags = [item.genre, item.year, item.bpm && `${item.bpm} BPM`, item.musicalKey].filter(Boolean).join(" · ");
          return (
            <article key={item.id} className={`min-w-0 overflow-hidden ${card}`}>
              {showcaseMediaUrl(image) ? (
                <div className="relative aspect-[16/10] bg-white/[0.04]">
                  <ShowcaseImage src={image} alt={item.title} sizes="(min-width: 1024px) 360px, (min-width: 640px) 45vw, 100vw" />
                </div>
              ) : null}
              <div className="space-y-2 p-5">
                <p className={eyebrow}>{portfolioKinds[item.kind]}</p>
                <h3 className="break-words text-lg font-semibold">{item.title}</h3>
                {detail ? <p className="break-words text-sm text-white/75">{detail}</p> : null}
                {item.description ? <Notes text={item.description} /> : null}
                {tags ? <p className="break-words text-sm text-white/45">{tags}</p> : null}
                {embed && <iframe title={`Слушать «${item.title}»`} src={embed} loading="lazy"
                  sandbox="allow-scripts allow-same-origin allow-presentation" referrerPolicy="strict-origin"
                  allow="encrypted-media; fullscreen" className={`${embedHeight(embed)} w-full rounded-xl border-0`} />}
                {resource && !embed && item.kind === "audio" ? (
                  <audio controls preload="none" src={resource} aria-label={item.title} className="mt-2 w-full" />
                ) : null}
                {resource ? (
                  <a href={resource} target="_blank" rel="noreferrer noopener" className={`inline-flex items-center gap-1 rounded-md pt-1 text-sm font-semibold text-[#c4b5fd] hover:text-white ${focus}`}>
                    {item.kind === "image" ? "Открыть работу" : "Послушать"} <ArrowUpRight aria-hidden className="size-3.5" />
                  </a>
                ) : null}
                {linked && <Link href={serviceHref(linked.slug)} className={`block break-words text-sm text-white/85 underline ${focus}`}>
                  {linked.title} · {servicePrice(linked)}
                </Link>}
              </div>
            </article>
          );
        })}
      </div>
  );
  return <section id="portfolio" className="scroll-mt-6">
    <h2 className={sectionTitle}>{featured.length ? "Избранные работы" : "Портфолио"}</h2>
    {cards(featured.length ? featured : items)}
    {featured.length > 0 && rest.length > 0 && <details className="mt-6">
      <summary className="cursor-pointer font-semibold">Ещё работы из портфолио ({rest.length})</summary>
      {cards(rest)}
    </details>}
  </section>;
}

function StudioDetails({ studio }: { studio: NonNullable<Profile["studioDetails"]> }) {
  return <section className={`space-y-3 p-5 ${card}`}>
    <h2 className={sectionTitle}>{studio.title || "Студия"}</h2>
    {studio.description && <Notes text={studio.description} />}
    <Facts items={[
      ["Адрес", [studio.country, studio.city, studio.address].filter(Boolean).join(", ")],
      ["Помещения", String(studio.rooms ?? "")], ["Оборудование", studio.equipment || ""],
      ["Инструменты", studio.instruments || ""], ["Услуги", studio.services || ""],
      ["Формат", studio.format || ""], ["Особенности", studio.features || ""],
      ["Цена", studio.pricePerHour ? studio.pricePerHour + " ₽/час" : ""], ["Телефон", studio.phone || ""]
    ]} />
  </section>;
}

function Schedule({ week }: { week: NonNullable<Profile["schedule"]> }) {
  return <section className={`space-y-3 p-5 ${card}`}>
    <h2 className="text-base font-semibold">График работы</h2>
    <p className="text-sm text-white/70">Время: {zoneLabel(week.timezone)}</p>
    <dl>{week.days.map((d, i) => <div key={i} className="flex justify-between py-1 text-sm">
      <dt>{weekdays[i]}</dt><dd>{d ? d.start + "–" + (d.end === "23:59" ? "24:00" : d.end) : "Выходной"}</dd>
    </div>)}</dl>
    <Facts items={[["Время ответа", week.response], ["Срок работы", week.turnaround],
      ["Срочные заказы", week.urgent ? "Да" : "Нет"]]} />
    {week.appointment && <p className="text-sm">По предварительной договорённости</p>}
  </section>;
}

function ChannelLinks({ channels }: Pick<Showcase, "channels">) {
  if (!channels?.length) return null;
  return (
    <div className="mt-4">
      <div className="flex flex-wrap gap-2">
        {channels.map(({ channel, url }) => (
          <a key={channel} href={url} target="_blank" rel="noreferrer" className={secondary}>
            Написать в {channelNames[channel]} <ArrowUpRight aria-hidden className="size-4" />
          </a>
        ))}
      </div>
    </div>
  );
}

type PortfolioItem = Showcase["portfolio"][number];

const iconRules: Array<[RegExp, LucideIcon]> = [
  [/мастер/iu, AudioWaveform],
  [/свед|микс|аранж/iu, SlidersHorizontal],
  [/запис|вокал|микрофон/iu, Mic2],
  [/бит|минус|музык|продакшн/iu, Music2],
  [/обложк|дизайн|арт|лого/iu, ImageIcon],
  [/видео|клип|анимац|съёмк/iu, Clapperboard],
  [/демо|лейбл|релиз|дистриб/iu, Inbox]
];

function serviceIcon(service: Pick<Service, "title" | "category">): LucideIcon {
  const text = `${service.category} ${service.title}`;
  return iconRules.find(([rule]) => rule.test(text))?.[1] ?? Sparkles;
}

function toTrack(item: PortfolioItem, partnerName: string, logoUrl = ""): ShowcaseTrack {
  const tags = [item.genre, item.bpm && `${item.bpm} BPM`, item.musicalKey].filter(Boolean).join(" · ");
  const who = [item.client || (item.forSale ? partnerName : ""), item.role].filter(Boolean).join(" · ");
  return {
    id: item.id,
    title: item.title,
    subtitle: item.forSale ? tags || who : [who, tags].filter(Boolean).join(" · "),
    url: item.url,
    beforeUrl: item.beforeUrl || undefined,
    // A beat without its own cover shows the partner's logo rather than an empty tile.
    cover: showcaseMediaUrl(item.coverUrl) ?? (item.forSale ? showcaseMediaUrl(logoUrl) ?? undefined : undefined),
    buyId: item.forSale && !item.store?.soldOut ? `buy-${item.id}` : undefined
  };
}

/** Played on the page: a file, or a link to a platform with an official player. */
function playable(item: PortfolioItem) {
  return item.kind !== "image" && (isAudioFile(item.url) || (item.kind !== "video" && portfolioEmbed(item.url) !== null));
}

function visual(item: PortfolioItem) {
  return Boolean(showcaseMediaUrl(item.kind === "image" ? item.url : item.coverUrl)) && (item.kind === "image" || item.kind === "release" || item.kind === "icm");
}

function Section({ id, title, note, children }: { id?: string; title: string; note?: string; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-6">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className={sectionTitle}>{title}</h2>
        {note ? <p className="text-sm text-white/50">{note}</p> : null}
      </div>
      <div className="mt-5">{children}</div>
    </section>
  );
}

function CoverGrid({ items }: { items: PortfolioItem[] }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
      {items.map((item) => {
        const image = item.kind === "image" ? item.url : item.coverUrl;
        const link = item.kind === "image" ? showcaseMediaUrl(item.url) : showcaseMediaUrl(item.url) ?? undefined;
        const caption = [item.title, item.client].filter(Boolean).join(" · ");
        return (
          <a key={item.id} href={link} target="_blank" rel="noreferrer noopener"
            className={`group relative aspect-square overflow-hidden rounded-[18px] bg-white/[0.04] ${focus}`}>
            <ShowcaseImage src={image} alt={caption} sizes="(min-width: 1024px) 200px, 45vw" />
            <span className="absolute inset-x-2 bottom-2 truncate rounded-full bg-black/60 px-2.5 py-1 text-[11px] font-medium text-white/90 backdrop-blur">
              {caption}
            </span>
          </a>
        );
      })}
    </div>
  );
}

function StudioMosaic({ photos, name }: { photos: string[]; name: string }) {
  const [first, ...rest] = photos;
  if (!rest.length) {
    return (
      <div className="relative aspect-[16/9] overflow-hidden rounded-[18px] bg-white/[0.04]">
        <ShowcaseImage src={first} alt={`Фото ${name}`} sizes="(min-width: 1024px) 760px, 100vw" />
      </div>
    );
  }
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-[2fr_1fr_1fr]">
      <div className="relative col-span-2 aspect-[16/10] overflow-hidden rounded-[18px] bg-white/[0.04] sm:col-span-1 sm:row-span-2 sm:aspect-auto sm:min-h-[260px]">
        <ShowcaseImage src={first} alt={`Фото ${name}`} sizes="(min-width: 1024px) 400px, 100vw" />
      </div>
      {rest.slice(0, 4).map((src) => (
        <div key={src} className="relative aspect-[4/3] overflow-hidden rounded-[18px] bg-white/[0.04]">
          <ShowcaseImage src={src} alt={`Фото ${name}`} sizes="(min-width: 1024px) 200px, 45vw" />
        </div>
      ))}
    </div>
  );
}

export function PartnerShowcase({
  showcase,
  preview = false,
  requestsEnabled = false,
  legacyAwards = [],
  siteUrl,
  serviceHref
}: {
  showcase: Showcase;
  preview?: boolean;
  requestsEnabled?: boolean;
  legacyAwards?: PassportBadge[];
  /** Address of this page: the partner's own site, or the preview in the cabinet. */
  siteUrl: string;
  serviceHref: (serviceSlug: string) => string;
}) {
  const { profile, services, portfolio, studioUrl } = showcase;
  const place = [profile.city, profile.country].filter(Boolean).join(", ");
  const partnerName = profile.brandName || "Ваша витрина";
  const canRequest = requestsEnabled && !preview;
  const cover = showcaseMediaUrl(profile.coverUrl);
  const photos = [...new Set([...profile.photos, ...(profile.studioDetails?.photos ?? [])])].filter((src) => Boolean(showcaseMediaUrl(src)));
  const contactLabel = canRequest ? "Оставить заявку" : "Связаться";
  const kind = showcaseKind(profile.specialties);
  const licenses = profile.licenses ?? [];
  const team = (profile.team ?? []).filter((member) => member.name);
  const channels = preview ? undefined : showcase.channels?.map(({ channel }) => channel);

  const contactSheet = (className: string, label = contactLabel, subject?: string, id?: string) => (
    <ShowcaseSheet id={id} href="#contacts" title={label} contactLabel={label} className={className}
      contact={<ContactPanel showcase={showcase} preview={preview} canRequest={canRequest} subject={subject} />}>
      {label}
    </ShowcaseSheet>
  );
  const serviceSheet = (service: Service & { id: string }, label: string, className: string) => (
    <ShowcaseSheet href={serviceHref(service.slug)} title={service.title} className={className}
      contactLabel={canRequest ? "Заказать услугу" : "Связаться"}
      details={<ServiceDetails service={service} showcase={showcase} />}
      contact={<ContactPanel showcase={showcase} preview={preview} canRequest={canRequest} serviceSlug={service.slug} />}>
      {label}
    </ShowcaseSheet>
  );
  const small = `inline-flex h-9 items-center justify-center whitespace-nowrap rounded-xl px-3.5 text-[13px] font-semibold transition ${focus}`;
  const smallPrimary = `${small} bg-[var(--showcase-accent)] text-white hover:brightness-110`;
  const smallSecondary = `${small} border border-white/[0.12] bg-white/[0.04] text-white hover:bg-white/[0.08]`;

  const beatSheet = (item: PortfolioItem, mode: "buy" | "rent") => (
    <ShowcaseSheet key={mode} id={mode === "buy" ? `buy-${item.id}` : undefined} href="#contacts"
      title={`«${item.title}»`} contactLabel={`«${item.title}» · ${mode === "rent" ? "аренда" : "покупка"}`}
      className={mode === "buy" ? smallPrimary : smallSecondary}
      contact={<ShowcaseLicensePicker beat={item.title} beatId={item.store?.delivers ? item.id : undefined}
        licenses={licenses} mode={mode} partnerSlug={profile.slug} channels={channels} canRequest={canRequest} />}>
      {mode === "rent" ? "Арендовать" : "Купить"}
    </ShowcaseSheet>
  );

  const teamNames = new Set(team.map((member) => member.name));
  const beats = portfolio.filter((item) => item.forSale && playable(item));
  const mixes = portfolio.filter((item) => !item.forSale && item.beforeUrl && playable(item) && !teamNames.has(item.member ?? ""));
  const shown = new Set([...beats, ...mixes].map((item) => item.id));
  const byMember = (name: string) => portfolio.filter((item) => !shown.has(item.id) && item.member === name);
  const rest = portfolio.filter((item) => !shown.has(item.id) && !teamNames.has(item.member ?? ""));
  const covers = rest.filter(visual);
  const tracks = rest.filter((item) => !visual(item) && playable(item));
  const other = rest.filter((item) => !visual(item) && !playable(item));
  const mixService = services.find((service) => /свед|микс/iu.test(`${service.title} ${service.category}`));
  const hasRent = licenses.some((license) => license.rent);
  const onSale = beats.filter((item) => !item.store?.soldOut).length;
  const lowestLicense = licenses.length ? Math.min(...licenses.map((license) => license.amount)) : null;

  const sections: Record<string, ReactNode> = {
    awards: legacyAwards.length ? (
      <section aria-labelledby="showcase-legacy-heading">
        <h2 id="showcase-legacy-heading" className={sectionTitle}>Достижения партнёра</h2>
        <ul className="mt-4 flex flex-wrap gap-3">
          {legacyAwards.map((badge) => (
            <li key={badge.id} className={`${card} flex w-28 justify-center px-2 py-3`}><LegacyPassportBadge badge={badge} caption /></li>
          ))}
        </ul>
      </section>
    ) : null,
    studio: kind === "studio" && photos.length ? (
      <Section id="studio" title={profile.studioDetails?.title || "Студия"}
        note={profile.studioDetails?.rooms ? `${profile.studioDetails.rooms} ${profile.studioDetails.rooms === 1 ? "комната" : profile.studioDetails.rooms < 5 ? "комнаты" : "комнат"}` : undefined}>
        <StudioMosaic photos={photos} name={partnerName} />
      </Section>
    ) : null,
    beats: beats.length ? (
      <Section id="beats" title={kind === "studio" ? "Биты студии" : "Биты"}
        note={lowestLicense != null ? `играют прямо здесь · от ${new Intl.NumberFormat("ru-RU").format(lowestLicense)} ₽` : "играют прямо здесь"}>
        <div className={`p-2 sm:p-3 ${card}`}>
          {beats.map((item) => (
            <TrackRow key={item.id} track={toTrack(item, partnerName, profile.logoUrl)}
              actions={item.store?.soldOut
                ? <span className="inline-flex h-9 items-center justify-center rounded-xl border border-white/10 px-3.5 text-[13px] font-semibold text-white/50">Продан</span>
                : <>{hasRent ? beatSheet(item, "rent") : null}{beatSheet(item, "buy")}</>} />
          ))}
        </div>
      </Section>
    ) : null,
    mixes: mixes.length ? (
      <Section id="mixes" title="Примеры сведения" note="слушайте до и после">
        <div className={`p-2 sm:p-3 ${card}`}>
          {mixes.map((item) => {
            const linked = services.find((service) => service.slug === item.serviceSlug) ?? mixService;
            return (
              <TrackRow key={item.id} track={toTrack(item, partnerName)} compare
                actions={linked ? serviceSheet(linked, "Заказать сведение", smallPrimary) : contactSheet(smallPrimary, "Заказать сведение", `Сведение как в «${item.title}»`)} />
            );
          })}
        </div>
      </Section>
    ) : null,
    team: team.length ? (
      <Section id="team" title={kind === "label" ? "Артисты" : "Команда"}>
        <div className="space-y-3">
          {team.map((member) => {
            const works = byMember(member.name);
            const photo = showcaseMediaUrl(member.photoUrl);
            return (
              <article key={member.name} className={`p-4 sm:p-5 ${card}`}>
                <div className="flex flex-wrap items-center gap-4">
                  <div className="relative grid size-16 shrink-0 place-items-center overflow-hidden rounded-[18px] bg-[linear-gradient(135deg,var(--showcase-accent),#18152b)] text-xl font-semibold">
                    {photo ? <ShowcaseImage src={member.photoUrl} alt={member.name} sizes="64px" /> : initials(member.name)}
                  </div>
                  <div className="min-w-0 flex-1 basis-[calc(100%-5rem)] sm:basis-0">
                    <h3 className="break-words text-[17px] font-semibold">{member.name}</h3>
                    {member.role ? <p className="break-words text-sm text-white/55">{member.role}</p> : null}
                  </div>
                  {member.experience ? <span className="rounded-full bg-white/[0.06] px-3 py-1 text-xs text-white/70">{member.experience}</span> : null}
                  {kind === "label" ? null : contactSheet(smallSecondary, "Заказать", `Хочу работать с ${member.name}${member.role ? ` (${member.role.toLowerCase()})` : ""}`)}
                </div>
                {works.length ? (
                  <div className="mt-3">
                    {works.filter(playable).map((item) => <TrackRow key={item.id} track={toTrack(item, partnerName)} compare />)}
                    {works.some(visual) ? <div className="mt-3"><CoverGrid items={works.filter(visual)} /></div> : null}
                  </div>
                ) : null}
              </article>
            );
          })}
        </div>
      </Section>
    ) : null,
    covers: covers.length ? (
      <Section id="portfolio" title={kind === "label" ? "Релизы" : kind === "design" ? "Работы" : "Обложки и релизы"} note={`${covers.length} ${covers.length === 1 ? "работа" : covers.length < 5 ? "работы" : "работ"}`}>
        <CoverGrid items={covers} />
      </Section>
    ) : null,
    tracks: tracks.length ? (
      <Section id="works" title={kind === "studio" ? "Работы студии" : "Работы"}>
        <div className={`p-2 sm:p-3 ${card}`}>
          {tracks.map((item) => <TrackRow key={item.id} track={toTrack(item, partnerName)} compare />)}
        </div>
      </Section>
    ) : null,
    other: other.length ? <ShowcasePortfolio items={other} services={services} serviceHref={serviceHref} /> : null,
    services: services.length ? (
      <section id="services" className="scroll-mt-6" aria-labelledby="showcase-services-heading">
        <h2 id="showcase-services-heading" className={sectionTitle}>Услуги</h2>
        <div className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {services.map((service) => <ServiceCard key={service.id} service={service} href={serviceHref(service.slug)}
            contactLabel={canRequest ? "Заказать услугу" : "Связаться"}
            details={<ServiceDetails service={service} showcase={showcase} />}
            contact={<ContactPanel showcase={showcase} preview={preview} canRequest={canRequest} serviceSlug={service.slug} />} />)}
        </div>
      </section>
    ) : null,
    // Rooms alone are already said above the studio photos.
    details: profile.studioDetails && Object.entries(profile.studioDetails).some(([key, value]) => !["title", "rooms", "photos"].includes(key) && Boolean(value))
      ? <StudioDetails studio={profile.studioDetails} /> : null,
    photos: kind !== "studio" && photos.length ? (
      <section>
        <h2 className={sectionTitle}>Фотографии</h2>
        <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3">
          {photos.map((src) => (
            <div key={src} className="relative aspect-square overflow-hidden rounded-[20px] bg-white/[0.04]">
              <ShowcaseImage src={src} alt={`Фото ${partnerName}`} sizes="(min-width: 1024px) 250px, 45vw" />
            </div>
          ))}
        </div>
      </section>
    ) : null
  };
  const order: Record<ShowcaseKind, string[]> = {
    beat: ["beats", "tracks", "services", "mixes", "covers", "team", "other", "photos", "details", "awards"],
    studio: ["studio", "mixes", "beats", "team", "tracks", "services", "covers", "other", "details", "awards"],
    design: ["covers", "services", "tracks", "team", "other", "photos", "details", "awards"],
    label: ["covers", "team", "tracks", "beats", "services", "other", "photos", "details", "awards"],
    other: ["services", "tracks", "mixes", "beats", "covers", "team", "other", "photos", "details", "awards"]
  };
  const blocks = order[kind].map((key) => [key, sections[key]] as const).filter(([, node]) => node);

  return (
    <ShowcaseFrame
      profile={profile}
      siteUrl={siteUrl}
      share={preview ? null : siteUrl}
      actions={contactSheet(`hidden h-10 items-center rounded-xl bg-[var(--showcase-accent)] px-4 text-sm font-semibold text-white hover:brightness-110 sm:inline-flex ${focus}`)}
    >
      <ShowcasePlayerProvider>
      <header className={`overflow-hidden ${card} rounded-[32px]`}>
        <div className="relative h-40 bg-[radial-gradient(circle_at_20%_20%,color-mix(in_srgb,var(--showcase-accent)_60%,transparent),transparent_55%),radial-gradient(circle_at_85%_30%,rgba(82,208,255,0.25),transparent_45%),linear-gradient(135deg,#1b1640,#0f1020)] sm:h-64">
          {cover ? <ShowcaseImage src={profile.coverUrl} alt="" sizes="(min-width: 1120px) 1120px, 100vw" eager /> : null}
          <div className="absolute inset-0 bg-gradient-to-t from-[#0d0e17] via-[#0d0e17]/20 to-transparent" aria-hidden />
        </div>
        <div className="relative px-5 pb-7 sm:px-10 sm:pb-10">
          <Avatar profile={profile} className="-mt-12 size-24 rounded-[28px] border-4 border-[#0d0e17] text-3xl shadow-[0_18px_40px_-16px_rgba(0,0,0,0.9)] sm:-mt-14 sm:size-28" />
          <div className="mt-4 flex flex-wrap items-center gap-2">
            {!preview ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#8b5cf6]/25 bg-[#8b5cf6]/10 px-2.5 py-1 text-xs font-semibold text-[#d6cbff]">
                <BadgeCheck aria-hidden className="size-3.5" /> Партнёр ICECREAMMUSIC
              </span>
            ) : null}
            {profile.specialties.slice(0, 3).map((label) => (
              <span key={label} className="rounded-full bg-white/[0.06] px-2.5 py-1 text-xs font-medium text-white/75">{label}</span>
            ))}
          </div>
          <h1 className="mt-3 max-w-[18ch] break-words text-[clamp(2.2rem,5.6vw,4rem)] font-semibold leading-[1.02] tracking-[-0.045em]">{partnerName}</h1>
          {profile.summary ? <p className="mt-3 max-w-2xl break-words text-base leading-relaxed text-white/70 sm:text-lg">{profile.summary}</p> : null}
          <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-sm text-white/55">
            {place ? <span className="inline-flex items-center gap-1.5"><MapPin aria-hidden className="size-4 shrink-0" />{place}</span> : null}
            <span className="inline-flex items-center gap-1.5"><Globe2 aria-hidden className="size-4 shrink-0" />{workModes[profile.workMode]}</span>
            {onSale ? <span className="inline-flex items-center gap-1.5"><Disc3 aria-hidden className="size-4 shrink-0" />{onSale} {onSale % 10 === 1 && onSale % 100 !== 11 ? "бит" : [2, 3, 4].includes(onSale % 10) && ![12, 13, 14].includes(onSale % 100) ? "бита" : "битов"} в продаже</span> : null}
          </div>
          <div className="mt-7 flex flex-wrap gap-2.5">
            {contactSheet(primary, canRequest ? "Заказать" : contactLabel)}
            {beats.length ? <a href="#beats" className={secondary}>Слушать биты</a> : services.length ? <a href="#services" className={secondary}>Услуги и цены</a> : null}
          </div>
          {!preview ? <ChannelLinks channels={showcase.channels} /> : null}
        </div>
      </header>

      <div className="mt-10 grid min-w-0 gap-10 lg:grid-cols-[minmax(0,1fr)_300px] lg:gap-8">
        <div className="min-w-0 space-y-14">
          {blocks.map(([key, node]) => <div key={key}>{node}</div>)}
        </div>
        <aside aria-label="О партнёре и контакты" className="min-w-0 space-y-4 lg:sticky lg:top-6 lg:self-start">
          {profile.bio || profile.experience || profile.genres.length || preview ? (
            <section id="about" className={`p-5 ${card}`}>
              <h2 className="text-base font-semibold">О нас</h2>
              {profile.bio ? <div className="mt-2"><Notes text={profile.bio} /></div> : null}
              {preview && !profile.bio && !profile.experience && !profile.genres.length
                ? <p className="mt-2 text-sm text-white/50">Пока пусто. Заполните блок «О нас» в разделе «Витрина и услуги».</p> : null}
              {profile.experience || profile.genres.length ? (
                <div className={profile.bio ? "mt-4 border-t border-white/[0.06] pt-4" : "mt-3"}>
                  <Facts items={[
                    ["Опыт", profile.experience],
                    ["Жанры", profile.genres.join(", ")]
                  ]} />
                </div>
              ) : null}
            </section>
          ) : null}
          {profile.schedule && <Schedule week={profile.schedule} />}
          <ContactCard profile={profile} />
          {studioUrl ? (
            <a href={studioUrl} className={`flex items-center gap-3 p-5 ${card} transition hover:bg-white/[0.05] ${focus}`}>
              <span className="grid size-10 place-items-center rounded-xl bg-[#7b61ff]/15 text-[#d6cbff]"><Mic2 aria-hidden className="size-5" /></span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold">Запись в студию</span>
                <span className="block text-xs text-white/50">Свободные окна и бронь</span>
              </span>
              <ArrowUpRight aria-hidden className="size-4 text-white/40" />
            </a>
          ) : null}
        </aside>
      </div>
      <div aria-hidden className="h-16" />
      </ShowcasePlayerProvider>
    </ShowcaseFrame>
  );
}

export function ShowcaseService({
  showcase,
  service,
  preview = false,
  requestsEnabled = false,
  siteUrl,
  serviceUrl
}: {
  showcase: Showcase;
  service: Showcase["services"][number];
  preview?: boolean;
  requestsEnabled?: boolean;
  siteUrl: string;
  serviceUrl: string;
}) {
  const { profile, studioUrl } = showcase;
  const serviceImage = showcaseMediaUrl(service.imageUrl) ? service.imageUrl : profile.coverUrl;
  const canRequest = requestsEnabled && !preview;
  const terms = [
    { label: "Что входит", value: service.included },
    { label: "Что подготовить", value: service.requirements },
    { label: "Дополнительно", value: service.options }
  ];

  return (
    <ShowcaseFrame profile={profile} siteUrl={siteUrl} share={preview ? null : serviceUrl}>
      <a href={siteUrl.includes("?") || siteUrl.includes("#") ? siteUrl : siteUrl + "#services"}
        className={`mb-4 inline-flex min-h-10 items-center gap-2 rounded-xl border border-white/[0.12] bg-white/[0.04] px-3.5 text-sm font-semibold text-white/85 hover:bg-white/[0.08] hover:text-white ${focus}`}>
        <ArrowLeft aria-hidden className="size-4" /> Все услуги {profile.brandName ? `«${profile.brandName}»` : "студии"}
      </a>
      <header className={`overflow-hidden rounded-[32px] ${card}`}>
        {showcaseMediaUrl(serviceImage) ? (
          <div className="relative aspect-[2/1] bg-white/[0.04] sm:aspect-[7/2]">
            <ShowcaseImage src={serviceImage} alt="" sizes="(min-width: 1120px) 1120px, 100vw" eager />
            <div className="absolute inset-0 bg-gradient-to-t from-[#0d0e17] to-transparent" aria-hidden />
          </div>
        ) : null}
        <div className="relative p-6 sm:p-10">
          {service.category ? <p className={eyebrow}>{service.category}</p> : null}
          <h1 className="mt-2 max-w-3xl break-words text-[clamp(2rem,4.6vw,3.25rem)] font-semibold leading-[1.05] tracking-[-0.04em]">{service.title}</h1>
          {service.summary ? <p className="mt-3 max-w-2xl break-words text-base leading-relaxed text-white/70 sm:text-lg">{service.summary}</p> : null}
        </div>
      </header>
      <div className="mt-8 grid min-w-0 gap-8 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-6">
          {service.description ? (
            <section>
              <h2 className="mb-3 text-xl font-semibold">Об услуге</h2>
              <Notes text={service.description} />
            </section>
          ) : null}
          {terms.filter(({ value }) => value).map(({ label, value }) => (
            <section key={label} className={`p-5 sm:p-6 ${card}`}>
              <h2 className="mb-2 text-base font-semibold">{label}</h2>
              <Notes text={value} />
            </section>
          ))}
        </div>
        <aside aria-label="Стоимость и контакты" className="min-w-0 space-y-4 lg:sticky lg:top-6 lg:self-start">
          <section className={`p-5 sm:p-6 ${card}`}>
            <p className="text-sm text-white/50">Стоимость</p>
            <h2 className="mt-1 text-[28px] font-semibold tracking-tight">{servicePrice(service)}</h2>
            <div className="mt-5">
              <Facts items={[
                ["Срок", service.turnaround],
                ["Правки", service.revisions != null ? String(service.revisions) : ""],
                ["Формат", workModes[service.workMode]]
              ]} />
            </div>
            <ShowcaseSheet href="#contacts" title={service.title} contactLabel={canRequest ? "Заказать услугу" : "Связаться"}
              className={`mt-6 w-full ${primary}`}
              contact={<ContactPanel showcase={showcase} preview={preview} canRequest={canRequest} serviceSlug={service.slug} />}>
              {canRequest ? "Заказать услугу" : "Связаться"}
            </ShowcaseSheet>
            {service.studio && studioUrl ? (
              <a href={studioUrl} className={`mt-3 flex items-center justify-center gap-1.5 rounded-xl py-2 text-sm font-semibold text-[#c4b5fd] hover:text-white ${focus}`}>
                <Mic2 aria-hidden className="size-3.5" /> Выбрать время в студии
              </a>
            ) : null}
          </section>
          {profile.schedule && <Schedule week={profile.schedule} />}
          <ContactCard profile={profile} />
        </aside>
      </div>
    </ShowcaseFrame>
  );
}
