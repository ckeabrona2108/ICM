import Link from "next/link";
import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";

import { DashboardShell, PageSection } from "@/components/layout/dashboard-shell";
import { PageHeader } from "@/components/layout/page-header";
import { authOptions } from "@/lib/auth";
import { formatRubCurrency } from "@/lib/currency-format";
import { getActivePartnerAccount } from "@/lib/partner-account";
import { loadPartnerCabinet, type PartnerReleaseStatus } from "@/lib/partner-cabinet";
import { prisma } from "@/lib/prisma";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

const STATUS: Record<PartnerReleaseStatus, { label: string; className: string }> = {
  draft: { label: "Черновик", className: "bg-white/[0.06] text-white/60" },
  moderation: { label: "На модерации", className: "bg-amber-400/15 text-amber-200" },
  changes: { label: "Нужны правки", className: "bg-rose-400/15 text-rose-200" },
  approved: { label: "Принят", className: "bg-emerald-400/15 text-emerald-200" }
};

const MONTHS = ["январе", "феврале", "марте", "апреле", "мае", "июне", "июле", "августе", "сентябре", "октябре", "ноябре", "декабре"];

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-white/[0.07] bg-black/20 px-4 py-3">
      <p className="text-[12px] text-white/50">{label}</p>
      <p className="mt-1 text-[22px] font-semibold tabular-nums text-white">{value}</p>
    </div>
  );
}

export default async function PartnerCabinetPage() {
  const session = await getServerSession(authOptions);
  if (!session) redirect("/login");
  const partner = await getActivePartnerAccount(prisma, session.user.id);
  if (!partner) redirect("/dashboard");

  const view = await loadPartnerCabinet(prisma, partner);
  const monthName = MONTHS[Number(view.month.slice(5, 7)) - 1] ?? "этом месяце";
  const progress = Math.min(100, Math.round((view.acceptedThisMonth / view.minimum) * 100));
  const planDone = view.acceptedThisMonth >= view.minimum;

  return (
    <DashboardShell>
      <PageHeader
        title="Партнёрский кабинет"
        description={`${view.brandName} · ${view.host}. Релизы ваших артистов загружаются бесплатно через обычную форму.`}
        actions={
          <Link
            href="/dashboard/releases/new"
            className="inline-flex h-11 items-center rounded-2xl bg-[var(--ux-accent)] px-5 text-[14px] font-semibold text-white hover:opacity-90"
          >
            Загрузить релиз
          </Link>
        }
      />

      <PageSection>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-[15px] font-semibold text-white">
              Принято в {monthName}: {view.acceptedThisMonth} из {view.minimum}
            </p>
            <p className="mt-1 text-[13px] text-white/55">
              {planDone
                ? "План месяца выполнен."
                : view.warnedForPreviousMonth
                  ? `В прошлом месяце принято меньше ${view.minimum} релизов. Если и в этом месяце будет меньше, кабинет станет обычным: релизы останутся, новые будут платными.`
                  : `Нужно не меньше ${view.minimum} принятых модерацией релизов в месяц, чтобы загрузка оставалась бесплатной.`}
            </p>
          </div>
        </div>
        <div className="mt-4 h-2 overflow-hidden rounded-full bg-white/[0.08]">
          <div
            className={cn("h-full rounded-full", planDone ? "bg-emerald-400" : view.warnedForPreviousMonth ? "bg-amber-400" : "bg-[var(--ux-accent)]")}
            style={{ width: `${progress}%` }}
          />
        </div>
      </PageSection>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Metric label="Артистов" value={view.totals.artists.toLocaleString("ru-RU")} />
        <Metric label="Релизов" value={view.totals.releases.toLocaleString("ru-RU")} />
        <Metric label="Прослушиваний за 30 дней" value={view.totals.streams30d.toLocaleString("ru-RU")} />
        <Metric label="Доход за всё время" value={formatRubCurrency(view.totals.income)} />
      </div>

      {view.artists.length === 0 ? (
        <PageSection>
          <p className="text-[15px] font-semibold text-white">Загрузите первый релиз</p>
          <p className="mt-1 text-[13px] text-white/55">
            Релизы появятся здесь, сгруппированные по артистам, со статусом модерации и доходом.
          </p>
        </PageSection>
      ) : (
        view.artists.map((artist) => (
          <PageSection key={artist.name}>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-[17px] font-semibold text-white">{artist.name}</h2>
              <p className="text-[13px] text-white/55">
                {artist.releases.length} рел. · {artist.streams30d.toLocaleString("ru-RU")} прослушиваний за 30 дней ·{" "}
                <span className="text-white">{formatRubCurrency(artist.income)}</span>
              </p>
            </div>
            <div className="mt-3 divide-y divide-white/[0.05] overflow-hidden rounded-2xl border border-white/[0.06]">
              {artist.releases.map((release) => (
                <Link
                  key={release.id}
                  href={`/dashboard/releases/${release.id}`}
                  className="flex items-center gap-3 px-3 py-2.5 hover:bg-white/[0.03]"
                >
                  {release.coverUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element -- covers come from our storage or store CDNs
                    <img src={release.coverUrl} alt="" className="h-10 w-10 shrink-0 rounded-lg object-cover" />
                  ) : (
                    <span className="h-10 w-10 shrink-0 rounded-lg bg-white/[0.06]" />
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] text-white">{release.title}</span>
                    <span className="block text-[12px] text-white/45">{release.date}</span>
                  </span>
                  <span className={cn("shrink-0 rounded-full px-2.5 py-1 text-[11.5px]", STATUS[release.status].className)}>
                    {STATUS[release.status].label}
                  </span>
                  <span className="hidden w-[110px] shrink-0 text-right text-[13px] tabular-nums text-white/80 sm:block">
                    {formatRubCurrency(release.income)}
                  </span>
                </Link>
              ))}
            </div>
          </PageSection>
        ))
      )}
    </DashboardShell>
  );
}
