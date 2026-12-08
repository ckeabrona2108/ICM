import { getServerSession } from "next-auth";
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

import { PartnerInterestButton } from "@/components/dashboard/partner-interest-button";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { PageHeader } from "@/components/layout/page-header";
import { authOptions } from "@/lib/auth";
import { getActivePartnerAccount } from "@/lib/partner-account";
import { readPartnerInterest } from "@/lib/partner-interest";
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

function InDevelopment() {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-300/25 bg-amber-400/10 px-3 py-1 text-[12px] font-semibold text-amber-200">
      <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-300" />В разработке
    </span>
  );
}

/** What the API and White Label will be: both in development, partners can ask to be first. */
export default async function PartnerApiPage() {
  const session = await getServerSession(authOptions);
  if (!session) redirect("/login");
  const partner = await getActivePartnerAccount(prisma, session.user.id);
  if (!partner) redirect("/dashboard");
  const interest = await readPartnerInterest(prisma, partner.id);

  return (
    <DashboardShell>
      <PageHeader
        title="API и White Label"
        description="Два направления, которые мы сейчас строим для лейблов. Посмотрите, как это будет работать, и отметьте, что вам интересно, — подключим вас одними из первых."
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
          <InDevelopment />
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
        <div className="mt-6 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-white/[0.06] bg-black/20 p-4">
          <p className="max-w-[520px] text-[13.5px] leading-relaxed text-white/60">
            Доступ будет по ключу из кабинета, только к данным вашего лейбла. Документация и тестовый режим появятся вместе с запуском.
          </p>
          <PartnerInterestButton feature="api" initialOn={Boolean(interest.api)} />
        </div>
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
          <InDevelopment />
        </div>
        <p className="mt-5 max-w-[760px] text-[14.5px] leading-relaxed text-white/70">
          White Label («белая этикетка») — это кабинет дистрибуции, который выглядит полностью как ваш собственный сервис. Артисты регистрируются у вас, видят
          только ваш логотип и адрес, платят вам по вашим ценам. Всё остальное — доставка на площадки, модерация, отчёты и выплаты — работает на нашей
          инфраструктуре в фоне.
        </p>
        <div className="mt-5 grid gap-3 md:grid-cols-2">
          <Feature icon={Globe} title="Свой домен" text="Например, music.вашлейбл.ru — без упоминания ICECREAMMUSIC в кабинете, письмах и уведомлениях." />
          <Feature icon={Palette} title="Ваш дизайн" text="Логотип, цвета, фон, тексты и свои разделы — как сейчас в партнёрском кабинете, только глубже." />
          <Feature icon={Users} title="Свои артисты" text="Регистрация, договоры и общение с артистами — от вашего имени." />
          <Feature icon={Wallet} title="Свои тарифы" text="Вы задаёте цены на выпуск и сервисы, доход от артистов — ваш." />
          <Feature icon={Server} title="Инфраструктура наша" text="Доставка на площадки, модерация, приём отчётов и выплаты без вашей разработки." />
          <Feature icon={ShieldCheck} title="Поддержка за вами — или за нами" text="Можно вести артистов самим или отдать первую линию поддержки нам." />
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
        <div className="mt-4 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-white/[0.06] bg-black/20 p-4">
          <p className="max-w-[520px] text-[13.5px] leading-relaxed text-white/60">
            Условия и стоимость обсудим индивидуально. Отметьтесь — менеджер свяжется, когда откроем первые подключения.
          </p>
          <PartnerInterestButton feature="whiteLabel" initialOn={Boolean(interest.whiteLabel)} />
        </div>
      </section>
    </DashboardShell>
  );
}
