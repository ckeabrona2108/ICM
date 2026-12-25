"use client";

import * as React from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";

import { PageSection } from "@/components/layout/dashboard-shell";
import { ctaClass } from "@/components/ui/cta";
import {
  TRANSFER_EDITABLE,
  TRANSFER_MAX_RELEASES,
  TRANSFER_OPEN,
  TRANSFER_STATUS_HINT,
  TRANSFER_STATUS_LABEL,
  transferTrackCount,
  type CatalogTransferRequest,
  type CatalogTransferStatus
} from "@/lib/catalog-transfer-shared";
import { cn } from "@/lib/utils";

import { plural } from "./transfer-draft";
import { TransferSheetView } from "./transfer-sheet-view";
import { Heading, LINK, Reveal } from "./transfer-ui";
import { TransferWizard, hasTransferDraft } from "./transfer-wizard";

const STATUS_TONE: Record<CatalogTransferStatus, string> = {
  review: "text-sky-300",
  changes: "text-amber-300",
  sent: "text-[#b9abff]",
  transferring: "text-[#b9abff]",
  done: "text-emerald-300",
  rejected: "text-rose-300",
  withdrawn: "text-white/40"
};

const dateFormat = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Moscow" });

export function CatalogTransferClient() {
  const [requests, setRequests] = React.useState<CatalogTransferRequest[] | null>(null);
  const [allowed, setAllowed] = React.useState(false);
  const [producer, setProducer] = React.useState("");
  const [ownImprint, setOwnImprint] = React.useState<string | null>(null);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [editing, setEditing] = React.useState<{ requestId: string | null } | null>(null);

  const load = React.useCallback(async () => {
    try {
      const response = await fetch("/api/catalog-transfers", { cache: "no-store" });
      const payload = (await response.json().catch(() => null)) as { requests?: CatalogTransferRequest[]; allowed?: boolean; producer?: string; imprint?: string | null; error?: string } | null;
      if (!response.ok || !payload?.requests) throw new Error(payload?.error ?? "Не удалось загрузить заявки.");
      setRequests(payload.requests);
      setAllowed(Boolean(payload.allowed));
      setProducer(payload.producer ?? "");
      setOwnImprint(payload.imprint ?? null);
      setLoadError(null);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Не удалось загрузить заявки.");
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  const open = Boolean(requests?.some((item) => TRANSFER_OPEN.includes(item.status)));
  const editingRequest = editing?.requestId ? requests?.find((item) => item.id === editing.requestId) ?? null : null;

  if (loadError) return <PageSection className="text-[14px] text-rose-200">{loadError}</PageSection>;
  if (!requests) {
    return (
      <PageSection className="flex items-center gap-2 text-[14px] text-white/55">
        <Loader2 className="h-4 w-4 animate-spin" /> Загружаем заявки…
      </PageSection>
    );
  }

  return (
    <div key={editing ? "form" : "list"} className="icm-step-list space-y-4">
      {!allowed ? (
        <PageSection className="flex flex-wrap items-center justify-between gap-5">
          <Heading first="Сначала подпишите договор" second="Без него мы не можем принять ваш каталог" />
          <Link href="/dashboard/profile" className={ctaClass("white")}>
            Подписать договор
          </Link>
        </PageSection>
      ) : editing ? (
        <TransferWizard
          key={editing.requestId ?? "new"}
          initial={editingRequest}
          producer={producer}
          ownImprint={ownImprint}
          onCancel={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null);
            await load();
          }}
        />
      ) : (
        <PageSection className="flex flex-wrap items-center justify-between gap-5">
          {hasTransferDraft(producer) ? (
            <Heading first="У вас есть незаконченный перенос" second="Ответы сохранились в этом браузере" />
          ) : (
            <Heading
              first={open ? "Переносите ещё откуда-то?" : "Перенесите каталог к нам"}
              second={open ? "На каждого дистрибьютора своя заявка" : `До ${TRANSFER_MAX_RELEASES} релизов в одной заявке`}
            />
          )}
          <button type="button" onClick={() => setEditing({ requestId: null })} className={ctaClass("white")}>
            {hasTransferDraft(producer) ? "Продолжить" : open ? "Новая заявка" : "Начать перенос"}
          </button>
        </PageSection>
      )}

      {editing ? null : (
        <PageSection>
          <Heading first="Как это проходит" second="Обычно от 1 до 3 месяцев" />
          <div className="mt-6 grid gap-6 sm:grid-cols-3">
            {STEPS.map((step) => (
              <div key={step.title} className="border-t border-white/[0.12] pt-4">
                <p className="text-[15px] font-semibold text-white">{step.title}</p>
                <p className="mt-1.5 text-[14px] leading-[1.55] text-white/50">{step.text}</p>
              </div>
            ))}
          </div>
          <p className="mt-6 text-[14px] leading-[1.55] text-white/50">
            <span className="text-white/85">Не снимайте релизы у прежнего дистрибьютора, пока перенос не закончен:</span> иначе треки на время пропадут с площадок. Договор с ним вы решаете сами.
          </p>
        </PageSection>
      )}

      {requests.length > 0 && !editing ? (
        <PageSection>
          <Heading first="Мои заявки" />
          <div className="mt-2 divide-y divide-white/[0.07]">
            {requests.map((item) => (
              <RequestCard key={item.id} request={item} canEdit={allowed} onEdit={() => setEditing({ requestId: item.id })} onChanged={load} />
            ))}
          </div>
        </PageSection>
      ) : null}
    </div>
  );
}

const STEPS = [
  { title: "Вы рассказываете о релизах", text: "Ответьте на вопросы здесь или заполните шаблон Excel. Файлы и обложки заново загружать не нужно." },
  { title: "Мы проверяем и переносим", text: "Если что-то не так, вернём заявку с комментарием." },
  { title: "Релизы в вашем кабинете", text: "С теми же кодами, прослушиваниями и местами в плейлистах." }
];

function RequestCard({ request, canEdit, onEdit, onChanged }: { request: CatalogTransferRequest; canEdit: boolean; onEdit: () => void; onChanged: () => Promise<void> }) {
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [expanded, setExpanded] = React.useState(false);
  const [asking, setAsking] = React.useState(false);
  const editable = TRANSFER_EDITABLE.includes(request.status);
  const tracks = transferTrackCount(request);
  const arrived = request.releases.filter((release) => release.boundReleaseId).length;

  const withdraw = async () => {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/catalog-transfers?requestId=${encodeURIComponent(request.id)}`, { method: "DELETE" });
      const payload = (await response.json().catch(() => null)) as { error?: string } | null;
      if (!response.ok) throw new Error(payload?.error ?? "Не удалось отозвать заявку.");
      await onChanged();
    } catch (withdrawError) {
      setError(withdrawError instanceof Error ? withdrawError.message : "Не удалось отозвать заявку.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="py-5 last:pb-0">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-[16px] font-semibold text-white">
            {request.previousDistributor}, {request.releases.length} {plural(request.releases.length, "релиз", "релиза", "релизов")}
          </p>
          <p className="mt-1 text-[13.5px] text-white/45">
            <span className={cn("font-medium", STATUS_TONE[request.status])}>{TRANSFER_STATUS_LABEL[request.status]}</span> · {dateFormat.format(new Date(request.createdAt))} · {tracks} {plural(tracks, "трек", "трека", "треков")}
          </p>
        </div>
        {editable && canEdit ? (
          <div className="flex gap-2">
            {asking ? (
              <>
                <button type="button" onClick={() => void withdraw()} disabled={busy} className={ctaClass("white", "sm")}>
                  Да, отозвать
                </button>
                <button type="button" onClick={() => setAsking(false)} className={ctaClass("outline", "sm")}>
                  Оставить
                </button>
              </>
            ) : (
              <>
                <button type="button" onClick={onEdit} className={ctaClass(request.status === "changes" ? "white" : "outline", "sm")}>
                  {request.status === "changes" ? "Исправить" : "Изменить"}
                </button>
                <button type="button" onClick={() => setAsking(true)} className={ctaClass("outline", "sm")}>
                  Отозвать
                </button>
              </>
            )}
          </div>
        ) : null}
      </div>
      {request.status !== "withdrawn" ? <p className="mt-3 max-w-2xl text-[14px] leading-[1.55] text-white/55">{TRANSFER_STATUS_HINT[request.status]}</p> : null}
      {arrived > 0 && request.status !== "done" ? (
        <p className="mt-1 text-[14px] text-emerald-300">
          Уже в кабинете: {arrived} из {request.releases.length}
        </p>
      ) : null}
      {request.comment && (request.status === "changes" || request.status === "rejected") ? (
        <p className={cn("mt-3 max-w-2xl whitespace-pre-line text-[14px] leading-[1.55]", request.status === "changes" ? "text-amber-100" : "text-rose-100")}>{request.comment}</p>
      ) : null}
      {error ? <p className="mt-2 text-[13.5px] text-rose-300">{error}</p> : null}

      <button type="button" onClick={() => setExpanded((value) => !value)} aria-expanded={expanded} className={cn(LINK, "mt-3")}>
        {expanded ? "Скрыть таблицу" : "Показать таблицу"}
      </button>
      {expanded ? (
        <Reveal className="mt-3">
          <TransferSheetView releases={request.releases} releaseHref={(release) => (release.boundReleaseId ? `/dashboard/releases/${release.boundReleaseId}` : null)} />
        </Reveal>
      ) : null}
    </div>
  );
}
