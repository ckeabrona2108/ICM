import { getServerSession } from "next-auth";
import Link from "next/link";
import { redirect } from "next/navigation";
import {
  BarChart3,
  Code2,
  Globe,
  Layers,
  Palette,
  PlugZap,
  Rocket,
  Server,
  ShieldCheck,
  Upload,
  Users,
  Wallet,
  Webhook
} from "lucide-react";

import { PartnerApiAccess } from "@/components/dashboard/partner-api-access";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { PageHeader } from "@/components/layout/page-header";
import { authOptions } from "@/lib/auth";
import { getActivePartnerAccount } from "@/lib/partner-account";
import {
  PARTNER_API_PLANS,
  PARTNER_API_PRICE_FROM,
  partnerApiAccessState,
  partnerApiGraceEndsAt,
  partnerApiPlan
} from "@/lib/partner-api-plans";
import { confirmAndNotifyPartnerApiPaymentByRef, readPartnerApiSubscription } from "@/lib/partner-api-subscription";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

const cardClass = "rounded-[26px] border border-white/[0.07] bg-white/[0.03] p-6 sm:p-7";

function Feature({ icon: Icon, title, text }: { icon: typeof Code2; title: string; text: string }) {
  return (
    <div className="flex gap-3 rounded-2xl border border-white/[0.06] bg-black/15 p-4">
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl" style={{ background: "color-mix(in srgb, var(--ux-accent) 18%, transparent)" }}>
        <Icon className="h-5 w-5 text-[var(--ux-accent)]" />
      </span>
      <span className="min-w-0">
        <span className="block text-[14.5px] font-semibold text-white">{title}</span>
        <span className="mt-0.5 block text-[13px] leading-relaxed text-white/55">{text}</span>
      </span>
    </div>
  );
}

/** A payment still waiting for an answer from YooKassa is re-checked on every visit for a day. */
const PENDING_RECHECK_MS = 24 * 60 * 60 * 1000;

/**
 * API and White Label: the presentation and the access block — application with the chosen plan,
 * our decision, payment after approval, the subscription.
 */
export default async function PartnerApiPage({ searchParams }: { searchParams?: Record<string, string | string[] | undefined> }) {
  const session = await getServerSession(authOptions);
  if (!session) redirect("/login");
  const partner = await getActivePartnerAccount(prisma, session.user.id);
  if (!partner) redirect("/dashboard");

  const params = searchParams ?? {};
  const returnedRef = typeof params.api_payment === "string" ? params.api_payment : null;
  let subscription = await readPartnerApiSubscription(prisma, partner.id);
  let paymentReturn: "paid" | "waiting" | null = null;
  const pending = subscription.pendingPayment;
  if (pending && (returnedRef === pending.ref || Date.now() - new Date(pending.createdAt).getTime() < PENDING_RECHECK_MS)) {
    // The webhook may be late or lost: ask YooKassa ourselves.
    const outcome = await confirmAndNotifyPartnerApiPaymentByRef(prisma, { partnerId: partner.id, ref: pending.ref }).catch((error) => {
      console.error("[partner-api] payment re-check failed", { partnerId: partner.id, error });
      return "not_paid" as const;
    });
    if (outcome === "applied" || outcome === "already_applied") subscription = await readPartnerApiSubscription(prisma, partner.id);
    if (returnedRef === pending.ref) paymentReturn = outcome === "applied" || outcome === "already_applied" ? "paid" : "waiting";
  } else if (returnedRef && subscription.payments.length) {
    paymentReturn = "paid";
  }
  const state = partnerApiAccessState(subscription);
  const graceEndsAt = partnerApiGraceEndsAt(subscription);

  return (
    <DashboardShell>
      <PageHeader
        title="API и White Label"
        description="Своя платформа дистрибуции под вашим брендом: артисты, договор и касса — ваши, доставка на площадки, модерация и отчёты — наши."
      />

      <section className={cardClass}>
        <div className="flex flex-wrap items-center gap-3">
          <span className="grid h-12 w-12 place-items-center rounded-2xl bg-sky-400/10">
            <Code2 className="h-6 w-6 text-sky-300" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="text-[22px] font-semibold text-white">API для вашего сайта и сервисов</h2>
            <p className="text-[13.5px] text-white/50">Ваш каталог, статистика и статусы — в ваших системах, без ручного копирования.</p>
          </div>
        </div>
        <p className="mt-5 max-w-[760px] text-[14.5px] leading-relaxed text-white/70">
          API — это способ, которым ваш сайт, приложение или CRM сами забирают данные из кабинета {partner.brandName}. Например, на сайте лейбла автоматически
          появляется блок «Новые релизы», а бухгалтерия получает доходы по артистам в свою таблицу — без выгрузок руками.
        </p>
        <div className="mt-5 grid gap-3 md:grid-cols-2">
          <Feature icon={Layers} title="Каталог релизов" text="Релизы, обложки, треки, ISRC и UPC, ссылки на площадки — для витрины на вашем сайте." />
          <Feature icon={BarChart3} title="Статистика" text="Прослушивания по релизам, артистам и площадкам за любой период." />
          <Feature icon={Wallet} title="Доходы" text="Начисления по релизам и артистам — в вашей системе учёта автоматически." />
          <Feature icon={Webhook} title="Уведомления (вебхуки)" text="Ваш сервер узнаёт сразу: релиз принят, вернули на правки, вышел на площадках." />
          <Feature icon={Upload} title="Загрузка релизов" text="Отправка релизов из вашей системы, если у вас свой процесс подготовки." />
          <Feature icon={PlugZap} title="Готовый виджет" text="Блок «Последние релизы лейбла» для сайта — вставляется одной строкой кода." />
        </div>
        <p className="mt-5 max-w-[760px] text-[13.5px] leading-relaxed text-white/55">
          Доступ по ключу из кабинета, только к данным вашего лейбла, с документацией и тестовым режимом.
        </p>
      </section>

      <section className={cardClass}>
        <div className="flex flex-wrap items-center gap-3">
          <span className="grid h-12 w-12 place-items-center rounded-2xl bg-fuchsia-400/10">
            <Palette className="h-6 w-6 text-fuchsia-300" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="text-[22px] font-semibold text-white">White Label — своя платформа дистрибуции</h2>
            <p className="text-[13.5px] text-white/50">Ваш бренд на всём пути артиста, а дистрибуцию, модерацию и отчёты берём на себя.</p>
          </div>
        </div>
        <p className="mt-5 max-w-[760px] text-[14.5px] leading-relaxed text-white/70">
          White Label («белая этикетка») — это кабинет дистрибуции, который выглядит полностью как ваш собственный сервис. Артисты регистрируются у вас, видят
          только ваш логотип и адрес, платят вам по вашим ценам. Всё остальное — доставка на площадки, модерация, отчёты и выплаты — работает на нашей
          инфраструктуре в фоне.
        </p>
        <div className="mt-5 grid gap-3 md:grid-cols-2">
          <Feature icon={Globe} title="Свой домен" text="Например, music.вашлейбл.ru — без упоминания ICECREAMMUSIC в кабинете, письмах и уведомлениях." />
          <Feature icon={Palette} title="Ваш дизайн" text="Логотип, цвета, фон, тексты и свои разделы — как сейчас в партнёрском кабинете, только глубже." />
          <Feature icon={Users} title="Свои артисты и договор" text="Артисты регистрируются у вас и подписывают ваш договор — вы работаете с ними от своего имени." />
          <Feature icon={Wallet} title="Своя касса и цены" text="Подключаете свою кассу и задаёте цены на выпуск — деньги артистов приходят сразу вам." />
          <Feature icon={Server} title="Инфраструктура наша" text="Доставка на площадки, модерация, коды, отчёты и статистика — без вашей разработки." />
          <Feature icon={ShieldCheck} title="Ваша админка" text="Артисты, релизы, оплаты и поддержка — в вашей панели. Вы проверяете релиз первыми, потом он уходит к нам." />
        </div>
        <div className="mt-6 rounded-2xl border border-white/[0.06] bg-black/20 p-4">
          <p className="flex items-center gap-2 text-[14px] font-semibold text-white">
            <Rocket className="h-4 w-4 text-[var(--ux-accent)]" />
            Кому подойдёт
          </p>
          <p className="mt-1 text-[13.5px] leading-relaxed text-white/60">
            Лейблам и продюсерским центрам с большим ростером, студиям, школам вокала и битмейкинга, агентствам и блогерам, которые хотят свой музыкальный
            сервис для аудитории.
          </p>
        </div>
      </section>

      {state === "active" || state === "grace" || state === "frozen" ? (
        <Link
          href="/dashboard/partner/platform"
          className="flex flex-wrap items-center justify-between gap-3 rounded-[26px] border border-emerald-300/25 bg-emerald-300/[0.06] p-5 transition hover:bg-emerald-300/[0.1]"
        >
          <span>
            <span className="block text-[16px] font-semibold text-white">Моя платформа</span>
            <span className="block text-[13.5px] text-white/60">Релизы на проверку, артисты, договор, касса, вход и домен, ключи API</span>
          </span>
          <span className="rounded-2xl bg-white px-4 py-2.5 text-[14px] font-semibold text-black">Открыть</span>
        </Link>
      ) : null}

      <section className={cardClass}>
        <PartnerApiAccess
          state={state}
          priceFrom={PARTNER_API_PRICE_FROM}
          plans={[...PARTNER_API_PLANS]}
          chosenPlanId={subscription.application?.planId ?? null}
          appliedAt={subscription.application?.appliedAt ?? null}
          rejectReason={state === "rejected" ? subscription.application?.rejectReason ?? null : null}
          planTitle={subscription.planId ? partnerApiPlan(subscription.planId)?.title ?? null : null}
          paidUntil={subscription.paidUntil}
          graceEndsAt={graceEndsAt ? graceEndsAt.toISOString() : null}
          lifetime={subscription.lifetime}
          paymentReturn={paymentReturn}
          trialAvailable={state === "approved" && !subscription.trialUntil && subscription.payments.length === 0}
          trialUntil={subscription.trialUntil}
        />
      </section>
    </DashboardShell>
  );
}
