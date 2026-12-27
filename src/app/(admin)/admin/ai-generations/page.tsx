import Link from "next/link";

import { AdminUserLink } from "@/components/admin/staff-role-provider";
import { PageHeader } from "@/components/layout/page-header";
import { requireStaffPage } from "@/lib/admin-page-guard";
import { buildAiResultFileUrl } from "@/lib/ai-result-storage";
import { formatTokenRub } from "@/lib/ai-studio";
import { findStudioModelSpec } from "@/lib/ai-studio-fal-models";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

const PER_PAGE = 24;

const KIND_TABS = [
  { id: "all", label: "Все" },
  { id: "image", label: "Картинки" },
  { id: "video", label: "Видео" },
  { id: "audio", label: "Песни" }
] as const;

type KindId = (typeof KIND_TABS)[number]["id"];

function readKind(value: string | string[] | undefined): KindId {
  const raw = Array.isArray(value) ? value[0] : value;
  return KIND_TABS.some((tab) => tab.id === raw) ? (raw as KindId) : "all";
}

function readPage(value: string | string[] | undefined): number {
  const raw = Number(Array.isArray(value) ? value[0] : value);
  return Number.isInteger(raw) && raw > 0 ? raw : 1;
}

function readQuery(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value ?? "").trim().slice(0, 120);
}

function buildHref(params: { kind: KindId; page?: number; q?: string }): string {
  const search = new URLSearchParams();
  if (params.kind !== "all") search.set("kind", params.kind);
  if (params.page && params.page > 1) search.set("page", String(params.page));
  if (params.q) search.set("q", params.q);
  const query = search.toString();
  return `/admin/ai-generations${query ? `?${query}` : ""}`;
}

const dateFormat = new Intl.DateTimeFormat("ru-RU", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/Moscow"
});

/**
 * Everything artists made in AI Studio: watch, listen and download the good ones as examples
 * for the main page or the VK group. Admins only; files come through the same file route.
 */
export default async function AdminAiGenerationsPage({
  searchParams
}: {
  searchParams: Record<string, string | string[] | undefined>;
}) {
  await requireStaffPage();
  const kind = readKind(searchParams.kind);
  const page = readPage(searchParams.page);
  const q = readQuery(searchParams.q);

  const where = {
    status: "completed",
    result_url: { not: null },
    section: kind === "all" ? { in: ["image", "video", "audio"] } : kind,
    ...(q
      ? {
          user: {
            OR: [
              { email: { contains: q, mode: "insensitive" as const } },
              { name: { contains: q, mode: "insensitive" as const } }
            ]
          }
        }
      : {})
  };

  const [total, rows] = await Promise.all([
    prisma.ai_generations.count({ where }).catch(() => 0),
    prisma.ai_generations
      .findMany({
        where,
        orderBy: { created_at: "desc" },
        skip: (page - 1) * PER_PAGE,
        take: PER_PAGE,
        select: {
          id: true,
          section: true,
          model_code: true,
          prompt: true,
          cost_tokens: true,
          created_at: true,
          user: { select: { id: true, name: true, email: true } }
        }
      })
      .catch(() => [])
  ]);
  const pages = Math.max(1, Math.ceil(total / PER_PAGE));

  return (
    <div className="pb-10">
      <PageHeader
        title="Работы AI-студии"
        description="Что создают артисты: смотрите, слушайте и скачивайте удачные работы для примеров."
      />

      <div className="mt-6 flex flex-wrap items-center gap-2">
        {KIND_TABS.map((tab) => (
          <Link
            key={tab.id}
            href={buildHref({ kind: tab.id, q })}
            className={
              tab.id === kind
                ? "rounded-full bg-white px-4 py-1.5 text-[13px] font-semibold text-[#111218]"
                : "rounded-full bg-white/[0.06] px-4 py-1.5 text-[13px] font-medium text-white/75 hover:bg-white/[0.1] hover:text-white"
            }
          >
            {tab.label}
          </Link>
        ))}
        <form action="/admin/ai-generations" className="ml-auto flex gap-2">
          {kind !== "all" ? <input type="hidden" name="kind" value={kind} /> : null}
          <input
            name="q"
            defaultValue={q}
            placeholder="Имя или почта артиста"
            className="h-9 w-56 rounded-xl bg-white/[0.05] px-3 text-[13px] text-white outline-none placeholder:text-white/35 focus:bg-white/[0.08]"
          />
          <button type="submit" className="h-9 rounded-xl bg-white/[0.08] px-3 text-[13px] text-white hover:bg-white/[0.12]">
            Найти
          </button>
        </form>
      </div>

      <p className="mt-4 text-[13px] text-white/50">Готовых работ: {total}</p>

      {rows.length === 0 ? (
        <div className="mt-10 text-center text-[15px] text-white/50">Пока ничего нет.</div>
      ) : (
        <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {rows.map((row) => {
            const fileUrl = buildAiResultFileUrl(row.id);
            const model = findStudioModelSpec(row.model_code)?.label ?? row.model_code;
            return (
              <div key={row.id} className="flex flex-col overflow-hidden rounded-[20px] border border-white/[0.08] bg-white/[0.03]">
                <div className="bg-black/30">
                  {row.section === "image" ? (
                    <a href={fileUrl} target="_blank" rel="noreferrer">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={fileUrl} alt="" loading="lazy" className="aspect-square w-full object-cover" />
                    </a>
                  ) : row.section === "video" ? (
                    <video src={fileUrl} controls playsInline preload="none" className="aspect-video w-full bg-black object-contain" />
                  ) : (
                    <div className="p-4">
                      <audio src={fileUrl} controls preload="none" className="w-full" />
                    </div>
                  )}
                </div>
                <div className="flex flex-1 flex-col gap-2 p-4">
                  <details className="text-[13px] leading-5 text-white/80">
                    <summary className="cursor-pointer list-none truncate">{row.prompt || "Без описания"}</summary>
                    <p className="mt-2 whitespace-pre-wrap text-white/65">{row.prompt}</p>
                  </details>
                  <div className="text-[12px] text-white/50">
                    {model} · {row.cost_tokens} ток. {formatTokenRub(row.cost_tokens)} · {dateFormat.format(row.created_at)}
                  </div>
                  <div className="mt-auto flex items-center justify-between gap-2 pt-1">
                    <AdminUserLink userId={row.user.id} className="min-w-0 truncate text-[12px] text-[#c9b8ff] hover:underline">
                      {row.user.name || row.user.email}
                    </AdminUserLink>
                    <a
                      href={`${fileUrl}?download=1`}
                      className="shrink-0 rounded-xl border border-white/[0.12] bg-white/[0.04] px-3 py-1.5 text-[12px] font-medium text-white hover:bg-white/[0.08]"
                    >
                      Скачать
                    </a>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {pages > 1 ? (
        <div className="mt-6 flex items-center justify-center gap-3 text-[13px]">
          {page > 1 ? (
            <Link href={buildHref({ kind, page: page - 1, q })} className="rounded-xl bg-white/[0.06] px-3 py-1.5 text-white hover:bg-white/[0.1]">
              ← Назад
            </Link>
          ) : null}
          <span className="text-white/55">
            Страница {page} из {pages}
          </span>
          {page < pages ? (
            <Link href={buildHref({ kind, page: page + 1, q })} className="rounded-xl bg-white/[0.06] px-3 py-1.5 text-white hover:bg-white/[0.1]">
              Дальше →
            </Link>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
