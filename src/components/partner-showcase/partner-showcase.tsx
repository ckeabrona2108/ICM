import Image from "next/image";
import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  BadgeCheck,
  Clock3,
  Globe2,
  MapPin,
  Mic2
} from "lucide-react";

import { LandingScrollUnlock } from "@/components/landing/landing-scroll-unlock";
import { LegacyPassportBadge } from "@/components/legacy/passport-card";
import { SmartLinkShareButton } from "@/components/smart-link/smart-link-share-button";
import type { PassportBadge } from "@/lib/legacy/passport";
import type { readPublicShowcase } from "@/lib/partner-showcase";
import { embedHeight, portfolioEmbed } from "@/lib/partner-embed";
import { weekdays, zoneLabel } from "@/lib/partner-week";
import type { Portfolio, Profile, Service } from "@/lib/partner-showcase-schema";
import { showcaseContact, showcaseMediaUrl, showcaseShareLinks } from "./showcase-links";
import { channelNames } from "./channel-notice";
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
function ContactPanel({ showcase, preview, canRequest, serviceSlug }: {
  showcase: Showcase; preview: boolean; canRequest: boolean; serviceSlug?: string;
}) {
  const { profile, services } = showcase;
  const channels = preview ? [] : showcase.channels ?? [];
  const contacts = hasContacts(profile);
  const service = serviceSlug ? services.find((item) => item.slug === serviceSlug) : undefined;
  return (
    <div className="space-y-6">
      <p className="text-[15px] leading-relaxed text-white/70">
        {service ? <>Услуга: <b className="font-semibold text-white">{service.title}</b>. </> : null}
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
      {showcaseMediaUrl(service.imageUrl) ? (
        <div className="relative aspect-[16/9] bg-white/[0.04]">
          <ShowcaseImage src={service.imageUrl} alt="" sizes="(min-width: 768px) 360px, 100vw" />
        </div>
      ) : null}
      <div className="flex flex-1 flex-col p-5">
        {service.category ? <p className={eyebrow}>{service.category}</p> : null}
        <h3 className="mt-1.5 break-words text-lg font-semibold tracking-tight">{service.title}</h3>
        {service.summary ? <p className="mt-1.5 line-clamp-2 break-words text-sm leading-relaxed text-white/60">{service.summary}</p> : null}
        <div className="mt-auto flex items-end justify-between gap-3 pt-5">
          <div className="min-w-0">
            <p className="break-words text-[17px] font-semibold">{servicePrice(service)}</p>
            {service.turnaround ? (
              <p className="mt-0.5 flex items-center gap-1.5 text-xs text-white/50"><Clock3 className="size-3 shrink-0" aria-hidden />{service.turnaround}</p>
            ) : null}
          </div>
          <span className="grid size-10 shrink-0 place-items-center rounded-full bg-white/[0.06] text-white/70 transition group-hover:bg-[var(--showcase-accent)] group-hover:text-white">
            <ArrowRight aria-hidden className="size-4" />
          </span>
        </div>
        <span className="mt-3 text-[13px] font-semibold text-[#c4b5fd]">Подробнее и заказать →</span>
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
  const contactSheet = (className: string) => (
    <ShowcaseSheet href="#contacts" title={contactLabel} contactLabel={contactLabel} className={className}
      contact={<ContactPanel showcase={showcase} preview={preview} canRequest={canRequest} />}>
      {contactLabel}
    </ShowcaseSheet>
  );

  return (
    <ShowcaseFrame
      profile={profile}
      siteUrl={siteUrl}
      share={preview ? null : siteUrl}
      actions={contactSheet(`hidden h-10 items-center rounded-xl bg-[var(--showcase-accent)] px-4 text-sm font-semibold text-white hover:brightness-110 sm:inline-flex ${focus}`)}
    >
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
          </div>
          <div className="mt-7 flex flex-wrap gap-2.5">
            {contactSheet(primary)}
            {services.length ? <a href="#services" className={secondary}>Услуги и цены</a> : null}
          </div>
          {!preview ? <ChannelLinks channels={showcase.channels} /> : null}
        </div>
      </header>

      <div className="mt-10 grid min-w-0 gap-10 lg:grid-cols-[minmax(0,1fr)_300px] lg:gap-8">
        <div className="min-w-0 space-y-14">
          {legacyAwards.length ? (
            <section aria-labelledby="showcase-legacy-heading">
              <h2 id="showcase-legacy-heading" className={sectionTitle}>Достижения партнёра</h2>
              <ul className="mt-4 flex flex-wrap gap-3">
                {legacyAwards.map((badge) => (
                  <li key={badge.id} className={`${card} flex w-28 justify-center px-2 py-3`}><LegacyPassportBadge badge={badge} caption /></li>
                ))}
              </ul>
            </section>
          ) : null}
          {services.length ? (
            <section id="services" className="scroll-mt-6" aria-labelledby="showcase-services-heading">
              <h2 id="showcase-services-heading" className={sectionTitle}>Услуги</h2>
              <div className="mt-5 grid gap-4 md:grid-cols-2">
                {services.map((service) => <ServiceCard key={service.id} service={service} href={serviceHref(service.slug)}
                  contactLabel={canRequest ? "Заказать услугу" : "Связаться"}
                  details={<ServiceDetails service={service} showcase={showcase} />}
                  contact={<ContactPanel showcase={showcase} preview={preview} canRequest={canRequest} serviceSlug={service.slug} />} />)}
              </div>
            </section>
          ) : null}
          {portfolio.length ? <ShowcasePortfolio items={portfolio} services={services} serviceHref={serviceHref} /> : null}
          {profile.studioDetails && <StudioDetails studio={profile.studioDetails} />}
          {photos.length ? (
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
          ) : null}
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
