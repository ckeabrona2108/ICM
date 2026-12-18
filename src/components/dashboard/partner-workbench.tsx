import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowRight, ArrowUpRight, Bell, Briefcase, Eye, Globe2, Headphones, Inbox, Link2, Settings2, Store } from "lucide-react";

import { PartnerCopyButton } from "./partner-copy-button";
import { PartnerGuide } from "./partner-guide";
import { servicePrice } from "@/components/partner-showcase/partner-showcase";
import type { Service } from "@/lib/partner-showcase-schema";
import { readStudioSettings } from "@/lib/partner-studio";
import { channelEnabled } from "@/lib/connect/providers";
import { readProfile } from "@/lib/legacy/store";
import { readNotificationSettings } from "@/lib/notification-settings";
import { readPartnerStudioAvailability } from "@/lib/partner-onboarding";
import { PARTNER_STUDIO_SPECIALTY } from "@/lib/partner-onboarding";
import { prisma } from "@/lib/prisma";
import { cn } from "@/lib/utils";

interface PartnerWorkbenchProps {
  partnerId: string;
  logoUrl: string | null;
  hasPortfolio: boolean;
  survey?: Record<string, string | undefined>;
  brand: string;
  specialties: string[];
  setupComplete: boolean;
  showcaseReady: boolean;
  publishedSlug: string | null;
  /** The partner's own address, where the published showcase opens. */
  siteUrl: string;
  reviewStatus: string;
  serviceCount: number;
  /** Services clients can see, each with its own page on the partner's site. */
  services: Array<Pick<Service, "slug" | "title" | "priceType" | "amount" | "currency">>;
  newRequests: number | null;
  activeProjects: number | null;
  showcaseViews: number | null;
}

const numberFormat = new Intl.NumberFormat("ru-RU");

/** What the partner's own link does right now, in plain words, and the one step that makes it work. */
function linkState(published: boolean, reviewStatus: string, ready: boolean): { text: string; step?: string } {
  if (published) return { text: "Ссылка работает. Отправляйте её клиентам, ставьте в шапку профиля VK, Telegram и Instagram." };
  if (reviewStatus === "pending") return {
    text: "Ссылка заработает после проверки. Витрину сейчас смотрит модератор ICECREAMMUSIC: так мы следим, чтобы клиенты видели только настоящие студии. Решение появится здесь."
  };
  if (reviewStatus === "approved") return { text: "Проверка пройдена. Осталось нажать «Опубликовать», и ссылка заработает.", step: "Опубликовать" };
  if (reviewStatus === "changes_requested" || reviewStatus === "rejected") {
    return { text: "Модератор попросил кое-что поправить. Посмотрите замечание и отправьте витрину снова.", step: "Посмотреть замечание" };
  }
  if (reviewStatus === "suspended") return { text: "Витрина временно скрыта, ссылка не открывается. Причина указана в разделе «Витрина и услуги».", step: "Подробнее" };
  return ready
    ? { text: "Пока ссылка не открывается: витрину нужно отправить на проверку. После одобрения ссылку можно будет отправлять клиентам.", step: "Отправить на проверку" }
    : { text: "Пока ссылка не открывается. Добавьте фото и пару слов о себе, затем отправьте витрину на проверку.", step: "Заполнить витрину" };
}

/** Whether news about requests and client messages reaches the partner in Telegram, through our bot. */
async function telegramNotifications(partnerId: string): Promise<"on" | "off" | "not_linked" | null> {
  try {
    const [account] = await prisma.$queryRaw<{ user_id: string }[]>`
      SELECT user_id::text FROM icecream.partner_accounts WHERE id = ${partnerId}::uuid`;
    if (!account) return null;
    const [linked, settings] = await Promise.all([
      prisma.oauth_accounts.count({ where: { user_id: account.user_id, provider: "telegram" } }),
      readNotificationSettings(prisma, account.user_id)
    ]);
    return !linked ? "not_linked" : settings.telegram ? "on" : "off";
  } catch {
    return null;
  }
}

const STATUS: Record<string, { label: string; tone: string }> = {
  published: { label: "Витрина открыта", tone: "bg-emerald-400/15 text-emerald-300" },
  pending: { label: "Витрина на проверке", tone: "bg-sky-400/15 text-sky-300" },
  approved: { label: "Одобрена — можно публиковать", tone: "bg-violet-400/15 text-violet-200" },
  changes_requested: { label: "Нужны правки", tone: "bg-amber-400/15 text-amber-300" },
  suspended: { label: "Витрина приостановлена", tone: "bg-rose-400/15 text-rose-300" },
  draft: { label: "Черновик витрины", tone: "bg-white/[0.08] text-white/70" }
};

export async function PartnerWorkbench({
  partnerId, logoUrl, hasPortfolio, survey,
  brand, specialties, setupComplete, showcaseReady, publishedSlug, siteUrl, reviewStatus,
  serviceCount, services, newRequests, activeProjects, showcaseViews
}: PartnerWorkbenchProps) {
  const status = STATUS[publishedSlug ? "published" : reviewStatus] ?? STATUS.draft;
  const link = linkState(Boolean(publishedSlug), reviewStatus, showcaseReady);
  const siteLabel = siteUrl.replace(/^https?:\/\//u, "").replace(/\/$/u, "");
  const legacy = process.env.LEGACY_ENABLED === "1";
  const providers = ["telegram", "vk"].filter(channelEnabled);
  const [profile, channels, notifications, studioAvailable] = await Promise.all([
    legacy ? readProfile(prisma, "PARTNER", partnerId).catch(() => null) : null,
    providers.length ? prisma.$queryRaw<{ channel: string; status: string }[]>`
      SELECT channel, status FROM icecream.connect_channels
      WHERE partner_id = ${partnerId}::uuid AND status <> 'disconnected'`.catch(() => null) : null,
    telegramNotifications(partnerId),
    readPartnerStudioAvailability(prisma, partnerId).catch(() => false)
  ]);
  const studio = studioAvailable ? await readStudioSettings(prisma, partnerId).catch(() => null) : null;
  const studioPage = studio?.enabled ? siteUrl.replace(/\/?$/u, "/") + "studio" : null;
  const connected = channels?.filter(row => row.status === "connected" && providers.includes(row.channel));
  const interests = [...specialties, survey?.tools, survey?.artists || survey?.releases ? "релизы" : ""].join(" ");
  const actions = [
    { label: "Выберите направление", done: setupComplete, href: "/dashboard/partner/settings" },
    { label: "Добавьте фото и пару слов о себе", done: showcaseReady, href: "/dashboard/partner/showcase" },
    { label: "Добавьте первую услугу", done: serviceCount > 0, href: "/dashboard/partner/showcase/services" },
    { label: "Добавьте работу в портфолио", done: hasPortfolio, href: "/dashboard/partner/showcase#showcase-portfolio" },
    {
      label: reviewStatus === "approved" ? "Опубликуйте витрину" : "Отправьте витрину на проверку",
      done: Boolean(publishedSlug) || !showcaseReady || ["pending", "suspended"].includes(reviewStatus),
      href: "/dashboard/partner/showcase"
    },
    ...providers.map(channel => ({
      label: channel === "telegram" ? "Подключите Telegram" : "Подключите VK",
      done: !channels || channels.some(row => row.channel === channel), href: "/dashboard/partner/settings#connect"
    }))
  ].filter(action => !action.done);
  const stats = [
    { label: "Новые заявки", value: newRequests, href: "/dashboard/partner/requests", icon: Inbox, hot: Boolean(newRequests) },
    { label: "Проекты в работе", value: activeProjects, href: "/dashboard/projects", icon: Briefcase, hot: false },
    { label: "Просмотры витрины", value: showcaseViews, href: "/dashboard/partner/analytics", icon: Eye, hot: false },
    { label: "Услуги", value: serviceCount, href: "/dashboard/partner/showcase/services", icon: Store, hot: false }
  ].filter((stat) => stat.value !== null);

  return (
    <section aria-labelledby="partner-workbench-heading" className="space-y-3">
      <div className="relative overflow-hidden rounded-[28px] border border-white/[0.08] bg-[#12131b]/70 text-white">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0"
          style={{ background: "radial-gradient(90% 120% at 0% 0%, color-mix(in srgb, var(--ux-accent) 34%, transparent), transparent 62%)" }}
        />
        <div className="relative grid min-w-0 gap-8 p-6 sm:p-8 xl:grid-cols-[minmax(0,1fr)_minmax(380px,460px)]">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium", status.tone)}>
                <span className="size-1.5 rounded-full bg-current" aria-hidden />
                {status.label}
              </span>
              <a href="/dashboard/partner?setup=1"
                className="inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-xs font-medium text-white/70 transition hover:bg-white/[0.08] hover:text-white">
                {setupComplete ? "Настройки пространства" : "Настроить моё пространство"}
              </a>
              <Link href="/dashboard/partner/settings"
                className="inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-xs font-medium text-white/70 transition hover:bg-white/[0.08] hover:text-white">
                <Settings2 className="size-3.5" aria-hidden /> Настройки
              </Link>
            </div>
            <div className="mt-6 flex items-center gap-4">
              {logoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element -- authenticated partner logo
                <img src={logoUrl} alt="" className="size-16 shrink-0 rounded-2xl border border-white/10 object-cover sm:size-20" />
              ) : null}
              <div className="min-w-0">
                <p className="text-sm text-white/60">Добро пожаловать</p>
                <h1 id="partner-workbench-heading" className="break-words text-[clamp(2rem,4.2vw,3.2rem)] font-semibold leading-[1.02] tracking-[-0.045em]">
                  {brand}
                </h1>
              </div>
            </div>
            {specialties.length ? (
              <ul className="mt-5 flex flex-wrap gap-1.5" aria-label="Направления">
                {specialties.slice(0, 4).map((item) => (
                  <li key={item} className="rounded-full bg-white/[0.07] px-2.5 py-1 text-[13px] text-white/80">{item}</li>
                ))}
                {specialties.length > 4 ? (
                  <li><Link href="/dashboard/partner/settings" className="block rounded-full px-2.5 py-1 text-[13px] text-white/55 hover:text-white">
                    ещё {specialties.length - 4}
                  </Link></li>
                ) : null}
              </ul>
            ) : (
              <p className="mt-4 max-w-xl text-sm leading-relaxed text-white/65">Расскажите, чем вы занимаетесь, и откройте свою страницу для клиентов.</p>
            )}
            {(legacy || connected) ? (
              <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-sm text-white/70">
                {legacy && <Link className="underline underline-offset-4 hover:text-white" href="/dashboard/partner/legacy">Карьера · уровень {profile?.level ?? 1}</Link>}
                {connected && <Link className="underline underline-offset-4 hover:text-white" href="/dashboard/partner/settings#connect">
                  {connected.length ? "Чаты: " + connected.map(row => row.channel === "telegram" ? "Telegram" : "VK").join(" · ") : "Подключить чаты с клиентами"}
                </Link>}
              </div>
            ) : null}
            <div className="mt-7 flex flex-wrap gap-2">
              <Link href="/dashboard/partner/showcase"
                className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold text-[#12131b] transition hover:bg-white/90">
                {publishedSlug || showcaseReady ? "Изменить витрину" : "Заполнить витрину"} <ArrowRight className="size-4" aria-hidden />
              </Link>
              <Link href="/dashboard/partner/showcase/services"
                className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-white/15 px-4 text-sm font-semibold text-white transition hover:bg-white/[0.08]">
                <Store className="size-4" aria-hidden /> {services.length ? "Мои услуги" : "Добавить услугу"}
              </Link>
              {studioAvailable ? (
                <Link href="/dashboard/studio"
                  className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-white/15 px-4 text-sm font-semibold text-white transition hover:bg-white/[0.08]">
                  <Headphones className="size-4" aria-hidden /> Моя студия
                </Link>
              ) : null}
            </div>
          </div>

          <aside id="partner-site-link" aria-labelledby="partner-pages-heading" className="min-w-0 rounded-[22px] border border-white/[0.09] bg-black/30 p-5">
            <div className="flex items-center justify-between gap-3">
              <h2 id="partner-pages-heading" className="flex items-center gap-2 text-base font-semibold">
                <Link2 className="size-4 text-white/60" aria-hidden /> Страницы для клиентов
              </h2>
              <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-medium", publishedSlug ? "bg-emerald-400/15 text-emerald-300" : "bg-white/[0.08] text-white/60")}>
                {publishedSlug ? "работают" : "пока закрыты"}
              </span>
            </div>
            <p className="mt-2 text-[13px] leading-relaxed text-white/60">{link.text}</p>
            <ul className="mt-4 divide-y divide-white/[0.07]">
              <PageRow icon={<Globe2 className="size-4" aria-hidden />} title="Витрина" note={siteLabel}
                live={Boolean(publishedSlug)} url={siteUrl} preview={showcaseReady ? "/dashboard/partner/showcase/preview" : null} />
              {services.map((service) => (
                <PageRow key={service.slug} icon={<Store className="size-4" aria-hidden />} title={service.title} note={servicePrice(service)}
                  live={Boolean(publishedSlug)} url={partnerServiceUrl(siteUrl, service.slug)}
                  preview={`/dashboard/partner/showcase/preview?service=${encodeURIComponent(service.slug)}`} />
              ))}
              {studioPage ? (
                <PageRow icon={<Headphones className="size-4" aria-hidden />} title="Запись в студию" note="Свободное время и бронь"
                  live url={studioPage} preview={null} />
              ) : null}
            </ul>
            {!services.length ? (
              <Link href="/dashboard/partner/showcase/services" className="mt-3 flex items-center gap-2 rounded-xl border border-dashed border-white/15 p-3 text-[13px] text-white/65 hover:border-white/30 hover:text-white">
                <Store className="size-4" aria-hidden /> Добавьте услугу: у каждой будет своя страница с ценой и кнопкой заказа
              </Link>
            ) : null}
            {!publishedSlug && link.step ? (
              <Link href="/dashboard/partner/showcase"
                className="mt-4 inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-xl bg-white/[0.08] px-3 text-[13px] font-semibold text-white hover:bg-white/[0.14]">
                {link.step} <ArrowRight className="size-3.5" aria-hidden />
              </Link>
            ) : null}
          </aside>
        </div>
      </div>

      {notifications && notifications !== "on" ? (
        <Link href="/dashboard/profile#notifications"
          className="flex flex-wrap items-center gap-3 rounded-[22px] border border-[color-mix(in_srgb,var(--ux-accent)_40%,transparent)] bg-[color-mix(in_srgb,var(--ux-accent)_10%,transparent)] px-4 py-3 text-sm text-white transition hover:bg-[color-mix(in_srgb,var(--ux-accent)_16%,transparent)] sm:px-5">
          <Bell className="size-4 shrink-0" aria-hidden />
          <span className="min-w-0 flex-1">
            <b className="font-semibold">Не пропускайте заявки.</b>{" "}
            {notifications === "off" ? "Включите уведомления в Telegram:" : "Подключите Telegram:"} бот ICECREAMMUSIC пришлёт новую заявку и сообщение клиента.
          </span>
          <span className="font-semibold">{notifications === "off" ? "Включить" : "Подключить"} →</span>
        </Link>
      ) : null}

      {stats.length ? (
        <div id="partner-workbench-stats" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {stats.map(({ label, value, href, icon: Icon, hot }) => (
            <Link
              key={label}
              href={href}
              className={cn(
                "group relative min-w-0 rounded-[22px] border p-4 transition sm:p-5",
                hot
                  ? "border-[color-mix(in_srgb,var(--ux-accent)_45%,transparent)] bg-[color-mix(in_srgb,var(--ux-accent)_12%,transparent)]"
                  : "border-white/[0.07] bg-white/[0.03] hover:border-white/15 hover:bg-white/[0.05]"
              )}
            >
              <div className="flex items-center justify-between text-white/55">
                <Icon className="size-4" aria-hidden />
                <ArrowUpRight className="size-4 opacity-0 transition group-hover:opacity-100" aria-hidden />
              </div>
              <p className="mt-4 text-[28px] font-semibold leading-none tabular-nums text-white">{numberFormat.format(value ?? 0)}</p>
              <p className="mt-1.5 text-[13px] text-white/60">{label}</p>
            </Link>
          ))}
        </div>
      ) : null}
      <PartnerGuide key={partnerId} partnerId={partnerId} actions={actions} ready={setupComplete} interests={interests}
        studio={specialties.includes(PARTNER_STUDIO_SPECIALTY)} legacy={legacy} analytics={process.env.PARTNER_ANALYTICS_ENABLED === "true"}
        requests={process.env.PARTNER_REQUESTS_ENABLED === "true"} />
    </section>
  );
}

/** The address of one service page on the partner's site. */
function partnerServiceUrl(siteUrl: string, serviceSlug: string) {
  return siteUrl.replace(/\/?$/u, "/") + "services/" + encodeURIComponent(serviceSlug);
}

/**
 * One page clients can open: its address works once the showcase is published (the studio booking page works
 * as soon as the studio is on). Until then the partner sees how it will look.
 */
function PageRow({ icon, title, note, live, url, preview }: {
  icon: ReactNode; title: string; note: string; live: boolean; url: string; preview: string | null;
}) {
  const button = "inline-flex h-9 shrink-0 items-center gap-1 rounded-xl border border-white/[0.12] px-2.5 text-[12.5px] font-semibold text-white/85 hover:border-white/25 hover:text-white";
  return (
    <li className="flex min-w-0 items-center gap-3 py-3 first:pt-0 last:pb-0">
      <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-white/[0.07] text-white/80">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold text-white">{title}</span>
        <span className="block truncate text-[12.5px] text-white/55">{note}</span>
      </span>
      {live ? <>
        <PartnerCopyButton value={url} label={`Скопировать ссылку: ${title}`} className="!h-9 !px-2.5 !text-[12.5px]" />
        <a href={url} target="_blank" rel="noopener" className={button} aria-label={`Открыть: ${title}`}>
          <span className="hidden sm:inline">Открыть</span> <ArrowUpRight className="size-3.5" aria-hidden />
        </a>
      </> : preview ? (
        <a href={preview} target="_blank" rel="noopener" className={button} aria-label={`Посмотреть, как увидят клиенты: ${title}`}>
          <Eye className="size-3.5" aria-hidden /><span className="hidden sm:inline">Посмотреть</span>
        </a>
      ) : null}
    </li>
  );
}
