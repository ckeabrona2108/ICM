import Link from "next/link";
import { ArrowRight, ArrowUpRight, Briefcase, Eye, Inbox, Settings2, Sparkles, Store } from "lucide-react";

import { PartnerGuide } from "./partner-guide";
import { channelEnabled } from "@/lib/connect/providers";
import { readProfile } from "@/lib/legacy/store";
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
  newRequests: number | null;
  activeProjects: number | null;
  showcaseViews: number | null;
}

const numberFormat = new Intl.NumberFormat("ru-RU");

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
  serviceCount, newRequests, activeProjects, showcaseViews
}: PartnerWorkbenchProps) {
  const status = STATUS[publishedSlug ? "published" : reviewStatus] ?? STATUS.draft;
  const legacy = process.env.LEGACY_ENABLED === "1";
  const providers = ["telegram", "vk"].filter(channelEnabled);
  const [profile, channels] = await Promise.all([
    legacy ? readProfile(prisma, "PARTNER", partnerId).catch(() => null) : null,
    providers.length ? prisma.$queryRaw<{ channel: string; status: string }[]>`
      SELECT channel, status FROM icecream.connect_channels
      WHERE partner_id = ${partnerId}::uuid AND status <> 'disconnected'`.catch(() => null) : null
  ]);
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
      <div className="relative grid overflow-hidden rounded-[28px] border border-white/[0.08] bg-[#12131b]/70 text-white">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0"
          style={{ background: "radial-gradient(90% 120% at 0% 0%, color-mix(in srgb, var(--ux-accent) 34%, transparent), transparent 62%)" }}
        />
        <div className="relative min-w-0 p-6 sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium", status.tone)}>
              <span className="size-1.5 rounded-full bg-current" aria-hidden />
              {status.label}
            </span>
            <div className="flex flex-wrap items-center gap-1">
              <a
                href="/dashboard/partner?setup=1"
                className="inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-xs font-medium text-white/70 transition hover:bg-white/[0.08] hover:text-white"
              >
                <Sparkles className="size-3.5" aria-hidden /> Настроить моё пространство
              </a>
              <Link
                href="/dashboard/partner/settings"
                className="inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-xs font-medium text-white/70 transition hover:bg-white/[0.08] hover:text-white"
              >
                <Settings2 className="size-3.5" aria-hidden /> Настройки
              </Link>
            </div>
          </div>
          <div className="mt-5 flex flex-wrap items-center gap-3 text-sm">
            {logoUrl && (
              // eslint-disable-next-line @next/next/no-img-element -- authenticated partner logo
              <img src={logoUrl} alt="" className="size-12 rounded-xl object-contain" />
            )}
            <span>Добро пожаловать, {brand}!</span>
            {legacy && <Link className="underline" href="/dashboard/partner/legacy">Partner Legacy{profile && ` · Уровень ${profile.level}`}</Link>}
            {connected && <Link className="underline" href="/dashboard/partner/settings#connect">
              {connected.length ? connected.map(row => row.channel === "telegram" ? "Telegram" : "VK").join(" · ") : "Настроить каналы"}
            </Link>}
          </div>
          <h1 id="partner-workbench-heading" className="mt-6 break-words text-[clamp(2rem,4.5vw,3.4rem)] font-semibold leading-[1.02] tracking-[-0.045em]">
            {brand}
          </h1>
          <p className="mt-3 max-w-xl text-sm leading-relaxed text-white/65 sm:text-[15px]">
            {specialties.length ? specialties.join(" · ") : "Расскажите, чем вы занимаетесь, и откройте свою страницу для клиентов."}
          </p>
          <div className="mt-7 flex flex-wrap gap-2">
            <Link href="/dashboard/partner/showcase" className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold text-[#12131b] transition hover:bg-white/90">
              Редактировать витрину <ArrowRight className="size-4" aria-hidden />
            </Link>
            {publishedSlug ? (
              <a
                href={siteUrl}
                target="_blank"
                rel="noopener"
                className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-white/15 px-4 text-sm font-semibold text-white transition hover:bg-white/[0.08]"
              >
                Открыть витрину <ArrowUpRight className="size-4" aria-hidden />
              </a>
            ) : null}
          </div>
        </div>
      </div>

      {stats.length ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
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
