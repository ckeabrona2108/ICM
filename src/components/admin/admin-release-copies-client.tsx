"use client";

import Link from "next/link";
import React from "react";
import { ArrowLeft, Loader2 } from "lucide-react";

import type { ReleaseCopyIssue, ReleaseCopyIssueKind, ReleaseCopyIssueRelease } from "@/lib/release-copy-audit";

const KIND_TEXT: Record<ReleaseCopyIssueKind, { title: string; hint: string }> = {
  approved_copy: {
    title: "Правка принята отдельным релизом",
    hint: "Копия не влилась в оригинал, и теперь у артиста два живых релиза. Отчёты и прослушивания могут делиться между ними. Скройте копию."
  },
  shared_upc: {
    title: "Один UPC у нескольких релизов",
    hint: "Строка отчёта с этим UPC попадёт только в один из них. Оставьте основной, лишние скройте."
  },
  money_on_closed: {
    title: "Начисления на скрытом релизе",
    hint: "Новые отчёты сюда уже не попадут, они идут в живой релиз. Старые начисления остались у того же артиста, баланс верный, но в разбивке по релизам они видны под скрытым."
  },
  stuck_copy: {
    title: "Брошенная правка",
    hint: "Черновик или возвращённая правка, которая давно не отправлена или начата до последних принятых изменений. Её можно скрыть."
  }
};

const LIFECYCLE_LABEL: Record<string, string> = {
  approved: "Принят",
  moderation: "На модерации",
  pending_verification: "На проверке",
  changes_required: "Требуются изменения",
  draft: "Черновик",
  rejected: "Отклонён"
};

function formatMoney(value: number): string {
  return `${value.toLocaleString("ru-RU", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ₽`;
}

export function AdminReleaseCopiesClient({ initialIssues }: { initialIssues: ReleaseCopyIssue[] }) {
  const [issues, setIssues] = React.useState(initialIssues);
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const hide = async (release: ReleaseCopyIssueRelease) => {
    setBusyId(release.id);
    setError(null);
    try {
      const response = await fetch("/api/admin/releases/copies", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ releaseId: release.id })
      });
      const payload = (await response.json().catch(() => null)) as { issues?: ReleaseCopyIssue[]; error?: string } | null;
      if (!response.ok || !payload?.issues) throw new Error(payload?.error ?? "Не удалось скрыть релиз.");
      setIssues(payload.issues);
    } catch (hideError) {
      setError(hideError instanceof Error ? hideError.message : "Не удалось скрыть релиз.");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div>
      <Link href="/admin/releases" className="inline-flex items-center gap-1.5 text-[13px] text-white/55 transition hover:text-white/85">
        <ArrowLeft className="h-4 w-4" /> Релизы
      </Link>
      <h1 className="mt-3 text-[24px] font-semibold tracking-tight text-white sm:text-[26px]">Проверка копий</h1>
      <p className="mt-2 max-w-3xl text-[14px] text-white/65">
        Дубликаты релизов, из-за которых отчёты могут начислиться не туда. Скрытый релиз возвращается кнопкой
        «Восстановить релиз» в его карточке.
      </p>

      {error ? <p className="mt-4 text-[13px] text-rose-300">{error}</p> : null}

      {issues.length === 0 ? (
        <div className="mt-6 rounded-2xl border border-emerald-400/20 bg-emerald-500/[0.06] p-5 text-[14px] text-emerald-100/90">
          Дубликатов нет: у каждого UPC один живой релиз, все правки влиты в оригиналы.
        </div>
      ) : (
        <div className="mt-6 space-y-4">
          {issues.map((issue) => (
            <section key={issue.key} className="rounded-2xl border border-white/[0.08] bg-[#15161d]/90 p-5">
              <h2 className="text-[16px] font-semibold text-white">{KIND_TEXT[issue.kind].title}</h2>
              <p className="mt-1 max-w-3xl text-[13px] text-white/55">{KIND_TEXT[issue.kind].hint}</p>
              <ul className="mt-4 divide-y divide-white/[0.06]">
                {issue.releases.map((release) => (
                  <li key={release.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          href={`/admin/releases/${release.id}`}
                          className="truncate text-[14px] font-medium text-white hover:underline"
                        >
                          {release.title}
                        </Link>
                        {release.primary ? (
                          <span className="rounded-full border border-emerald-400/30 px-2 py-0.5 text-[11px] text-emerald-200">
                            Основной
                          </span>
                        ) : null}
                        {release.closed ? (
                          <span className="rounded-full border border-white/15 px-2 py-0.5 text-[11px] text-white/60">Скрыт</span>
                        ) : null}
                      </div>
                      <p className="mt-0.5 text-[12.5px] text-white/50">
                        {release.userLabel} · UPC {release.upc || "—"} ·{" "}
                        {LIFECYCLE_LABEL[release.lifecycle ?? ""] ?? release.lifecycle ?? "—"}
                        {release.finance
                          ? ` · начислено ${formatMoney(release.finance.amount)} (${release.finance.rows} строк)`
                          : ""}
                      </p>
                    </div>
                    {release.canHide ? (
                      <button
                        type="button"
                        disabled={busyId !== null}
                        onClick={() => {
                          void hide(release);
                        }}
                        className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-white/[0.12] px-3 text-[13px] text-white/85 transition hover:bg-white/[0.06] disabled:opacity-40"
                      >
                        {busyId === release.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                        Скрыть
                      </button>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
