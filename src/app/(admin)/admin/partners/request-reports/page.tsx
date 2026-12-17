import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";

import { AdminPartnerRequestReportDecision } from "@/components/admin/admin-partner-request-reports";
import { requireAdminPage } from "@/lib/admin-page-guard";
import { REQUEST_STATUS_LABELS, requestStatusSchema } from "@/lib/partner-request-schema";
import { listPartnerRequestReports } from "@/lib/partner-requests";

const pagePath = "/admin/partners/request-reports";
const dateFormat = new Intl.DateTimeFormat("ru-RU", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Europe/Moscow"
});

function statusLabel(status: string) {
  const parsed = requestStatusSchema.safeParse(status);
  return parsed.success ? REQUEST_STATUS_LABELS[parsed.data] : status;
}

async function Reports({ cursor }: { cursor?: string }) {
  let page;
  try {
    page = await listPartnerRequestReports(cursor);
  } catch {
    return (
      <p role="alert" className="rounded-xl border border-red-300/25 p-4 text-sm text-red-200">
        Не удалось загрузить жалобы. <Link href={pagePath} className="underline underline-offset-4">Обновить список</Link>
      </p>
    );
  }

  return (
    <div className="space-y-4">
      {page.rows.length === 0 ? (
        <p className="rounded-2xl border border-white/10 p-5 text-sm text-white/70">На этой странице пока нет жалоб.</p>
      ) : (
        <ul className="space-y-4">
          {page.rows.map((row) => (
            <li key={row.id} className="space-y-4 rounded-2xl border border-white/10 bg-white/[0.025] p-4 sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="font-semibold text-white [overflow-wrap:anywhere]">{row.serviceTitle ?? "Заявка с витрины"}</h2>
                  <p className="mt-1 text-sm text-white/65 [overflow-wrap:anywhere]">Партнёр {row.partnerSlug}</p>
                </div>
                <div className="space-y-1 text-sm text-white/65">
                  <time dateTime={row.createdAt}>{dateFormat.format(new Date(row.createdAt))} МСК</time>
                  <p>Заявка · {statusLabel(row.status)}</p>
                </div>
              </div>

              <p className="whitespace-pre-wrap text-sm leading-relaxed text-white/90 [overflow-wrap:anywhere]">{row.description}</p>

              {row.spamResolution ? (
                <div className="rounded-xl border border-white/10 p-3 text-sm text-white/75">
                  <p className="font-semibold text-white">{row.spamResolution === "spam" ? "Спам подтверждён" : "Жалоба отклонена"}</p>
                  {row.spamReason ? <p className="mt-1 whitespace-pre-wrap [overflow-wrap:anywhere]">{row.spamReason}</p> : null}
                </div>
              ) : (
                <AdminPartnerRequestReportDecision id={row.id} />
              )}
            </li>
          ))}
        </ul>
      )}
      {cursor || page.nextCursor ? (
        <nav className="flex flex-wrap gap-4 text-sm text-violet-300" aria-label="Страницы жалоб">
          {cursor ? <Link href={pagePath} className="underline underline-offset-4">К началу списка</Link> : null}
          {page.nextCursor ? <Link href={`${pagePath}?cursor=${encodeURIComponent(page.nextCursor)}`} className="underline underline-offset-4">Следующая страница</Link> : null}
        </nav>
      ) : null}
    </div>
  );
}

export default async function AdminPartnerRequestReportsPage({ searchParams }: {
  searchParams?: { cursor?: string | string[] };
}) {
  if (process.env.PARTNERS_V2_ENABLED !== "true" || process.env.PARTNER_REQUESTS_ENABLED !== "true") notFound();
  await requireAdminPage();

  const parsed = z.string().uuid().optional().safeParse(searchParams?.cursor);
  if (!parsed.success) notFound();

  return (
    <div className="space-y-6 pb-10">
      <header className="space-y-2">
        <Link href="/admin/partners/showcases" className="text-sm text-white/65 hover:text-white">← Партнёрские витрины</Link>
        <h1 className="text-2xl font-semibold tracking-tight text-white sm:text-[26px]">Жалобы на заявки</h1>
      </header>
      <Suspense key={parsed.data ?? "first-page"} fallback={<p role="status" className="rounded-2xl border border-white/10 p-5 text-sm text-white/70">Загружаем жалобы…</p>}>
        <Reports cursor={parsed.data} />
      </Suspense>
    </div>
  );
}
