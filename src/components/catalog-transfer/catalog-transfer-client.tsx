"use client";

import * as React from "react";
import Link from "next/link";
import { Disc3, ListChecks, Loader2, RefreshCw, TriangleAlert } from "lucide-react";

import { ctaClass } from "@/components/ui/cta";
import {
  TRANSFER_EDITABLE,
  TRANSFER_MAX_RELEASES,
  TRANSFER_OPEN,
  TRANSFER_STATUS_LABEL,
  isTransferPending,
  transferHint,
  transferTrackCount,
  type CatalogTransferRequest,
  type CatalogTransferStatus
} from "@/lib/catalog-transfer-shared";
import { cn } from "@/lib/utils";

import { TransferContractDialog } from "./transfer-contract-dialog";
import { plural } from "./transfer-draft";
import { TransferProgress, TransferQuestions, arrivedText } from "./transfer-progress";
import { TransferSheetView } from "./transfer-sheet-view";
import { ReleaseCover, ReleaseCoversProvider } from "@/components/releases/release-covers";
import { Card, HeroCard, LINK, Reveal } from "./transfer-ui";
import { TransferWizard, hasTransferDraft } from "./transfer-wizard";

/** The dot of the status pill, as on the release cards. */
const STATUS_DOT: Record<CatalogTransferStatus, string> = {
  review: "bg-sky-400",
  changes: "bg-[#e8776b]",
  sent: "bg-[#a78bfa]",
  transferring: "bg-[#a78bfa]",
  done: "bg-emerald-400",
  rejected: "bg-rose-400",
  withdrawn: "bg-white/30"
};

const dateFormat = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Moscow" });

export function CatalogTransferClient() {
  const [requests, setRequests] = React.useState<CatalogTransferRequest[] | null>(null);
  const [allowed, setAllowed] = React.useState(false);
  const [producer, setProducer] = React.useState("");
  const [ownImprint, setOwnImprint] = React.useState<string | null>(null);
  const [contractNumber, setContractNumber] = React.useState<number | null>(null);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [editing, setEditing] = React.useState<{ requestId: string | null } | null>(null);

  const load = React.useCallback(async () => {
    try {
      const response = await fetch("/api/catalog-transfers", { cache: "no-store" });
      const payload = (await response.json().catch(() => null)) as { requests?: CatalogTransferRequest[]; allowed?: boolean; producer?: string; imprint?: string | null; contractNumber?: number | null; error?: string } | null;
      if (!response.ok || !payload?.requests) throw new Error(payload?.error ?? "Не удалось загрузить заявки.");
      setRequests(payload.requests);
      setAllowed(Boolean(payload.allowed));
      setProducer(payload.producer ?? "");
      setOwnImprint(payload.imprint ?? null);
      setContractNumber(payload.contractNumber ?? null);
      setLoadError(null);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Не удалось загрузить заявки.");
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  // Releases on their way are not in the cabinet yet: their covers come from the platforms by UPC.
  const [covers, setCovers] = React.useState<Record<string, string>>({});
  const waitingUpcs = requests?.flatMap((item) => item.releases.filter((release) => isTransferPending(release) && release.upc).map((release) => release.upc)).join() ?? "";
  React.useEffect(() => {
    if (!waitingUpcs) return;
    let alive = true;
    fetch("/api/catalog-transfers/covers")
      .then((response) => (response.ok ? response.json() : null))
      .then((payload: { covers?: Record<string, string> } | null) => {
        if (alive && payload?.covers) setCovers(payload.covers);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [waitingUpcs]);

  // «Все релизы» links to one request: the list loads after the page, so the browser can't scroll itself.
  const loaded = requests !== null;
  React.useEffect(() => {
    const id = window.location.hash.slice(1);
    if (loaded && id) document.getElementById(id)?.scrollIntoView({ block: "center" });
  }, [loaded]);

  const [showWithdrawn, setShowWithdrawn] = React.useState(false);
  const active = requests?.filter((item) => item.status !== "withdrawn") ?? [];
  const withdrawn = requests?.filter((item) => item.status === "withdrawn") ?? [];
  const unfinished = allowed && !editing && hasTransferDraft(producer);
  const open = Boolean(requests?.some((item) => TRANSFER_OPEN.includes(item.status)));
  const editingRequest = editing?.requestId ? requests?.find((item) => item.id === editing.requestId) ?? null : null;

  if (loadError) return <Card className="text-[14px] text-rose-200">{loadError}</Card>;
  if (!requests) {
    return (
      <Card className="flex items-center gap-2 text-[14px] text-white/55">
        <Loader2 className="h-4 w-4 animate-spin" /> Загружаем заявки…
      </Card>
    );
  }

  return (
    <ReleaseCoversProvider>
    <div key={editing ? "form" : "list"} className="icm-step-list space-y-4">
      {!allowed ? (
        <HeroCard
          title="Сначала подпишите договор"
          text="Без него мы не можем принять ваш каталог. Договор подписывается онлайн в профиле."
          action={
            <Link href="/dashboard/profile" className={ctaClass("primary", "md", "!h-11 !rounded-xl")}>
              Подписать договор
            </Link>
          }
        />
      ) : editing ? (
        <TransferWizard
          key={editing.requestId ?? "new"}
          initial={editingRequest}
          producer={producer}
          ownImprint={ownImprint}
          contractNumber={contractNumber}
          onCancel={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null);
            await load();
          }}
        />
      ) : (
        <HeroCard
          title={unfinished ? "У вас есть незаконченный перенос" : open ? "Переносите ещё откуда-то?" : "Перенесите каталог к нам"}
          text={
            unfinished
              ? "Ответы сохранились в этом браузере. Продолжите с того же места."
              : open
                ? "Создайте отдельную заявку на каждого дистрибьютора."
                : `Ответьте на несколько вопросов или загрузите таблицу. До ${TRANSFER_MAX_RELEASES} релизов в одной заявке.`
          }
          action={
            <button type="button" onClick={() => setEditing({ requestId: null })} className={ctaClass("primary", "md", "!h-11 !rounded-xl")}>
              {unfinished ? "Продолжить" : open ? "Новая заявка" : "Начать перенос"}
            </button>
          }
        />
      )}

      {editing ? null : (
        <section className="pt-4">
          <SectionTitle title="Как это проходит" note="обычно от 1 до 3 месяцев" />
          <div className="mt-4 grid gap-4 md:grid-cols-3">
            {STEPS.map((step) => (
              <Card key={step.title}>
                <span className="grid h-10 w-10 place-items-center rounded-xl bg-[#7b61ff]/[0.18] text-[#a593ff]">
                  <step.icon className="h-5 w-5" />
                </span>
                <p className="mt-4 text-[16px] font-semibold tracking-[-0.01em] text-white">{step.title}</p>
                <p className="mt-1.5 text-[14px] leading-[1.55] text-white/60">{step.text}</p>
              </Card>
            ))}
          </div>
          <div className="mt-4 flex gap-3 rounded-2xl border border-amber-400/60 bg-[#40300a] px-5 py-4 text-[14px] leading-[1.55] text-white/85">
            <TriangleAlert className="mt-0.5 h-[18px] w-[18px] shrink-0 text-amber-300" />
            <p>
              <span className="font-semibold text-white">Не снимайте релизы у прежнего дистрибьютора, пока перенос не закончен:</span> иначе треки на время пропадут с площадок. Порядок расторжения договора и взаиморасчёты с прежним дистрибьютором определяются вашим соглашением с ним, ICECREAMMUSIC не является его стороной.
            </p>
          </div>
        </section>
      )}

      {requests.length > 0 && !editing ? (
        <section className="pt-4">
          <SectionTitle title="Мои заявки" note={active.length ? String(active.length) : undefined} />
          <div className="mt-4 space-y-4">
            {(showWithdrawn ? [...active, ...withdrawn] : active).map((item) => (
              <div key={item.id} id={item.id}>
                <RequestCard covers={covers} request={item} canEdit={allowed} onEdit={() => setEditing({ requestId: item.id })} onChanged={load} />
              </div>
            ))}
          </div>
          {withdrawn.length > 0 ? (
            <button type="button" onClick={() => setShowWithdrawn((value) => !value)} aria-expanded={showWithdrawn} className={cn(LINK, "mt-4")}>
              {showWithdrawn ? "Скрыть отозванные" : `Показать отозванные (${withdrawn.length})`}
            </button>
          ) : null}
        </section>
      ) : null}

      {editing ? null : (
        <section className="pt-4">
          <SectionTitle title="Частые вопросы" />
          <TransferQuestions />
          <p className="mt-4 text-[14px] text-white/55">
            Не нашли ответ?{" "}
            <Link href="/dashboard/support" className={LINK}>
              Напишите в поддержку
            </Link>
          </p>
        </section>
      )}
    </div>
    </ReleaseCoversProvider>
  );
}

function SectionTitle({ title, note }: { title: string; note?: string }) {
  return (
    <h2 className="text-[18px] font-semibold tracking-[-0.02em] text-white">
      {title} {note ? <span className="font-normal text-white/40">{note}</span> : null}
    </h2>
  );
}

const STEPS = [
  { icon: ListChecks, title: "Вы рассказываете о релизах", text: "Ответьте на вопросы здесь или заполните шаблон Excel и подпишите договор на перенос. Файлы и обложки заново загружать не нужно." },
  { icon: RefreshCw, title: "Мы проверяем и переносим", text: "Если что-то не так, вернём заявку с комментарием." },
  { icon: Disc3, title: "Релизы в вашем кабинете", text: "С теми же кодами UPC и ISRC, что и раньше." }
];

function RequestCard({ request, covers, canEdit, onEdit, onChanged }: { covers: Record<string, string>; request: CatalogTransferRequest; canEdit: boolean; onEdit: () => void; onChanged: () => Promise<void> }) {
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [expanded, setExpanded] = React.useState(false);
  const [asking, setAsking] = React.useState(false);
  const editable = TRANSFER_EDITABLE.includes(request.status);
  const tracks = transferTrackCount(request);
  const [contractOpen, setContractOpen] = React.useState(false);
  const needsSign = !request.contract && canEdit && TRANSFER_OPEN.includes(request.status);

  const sign = async () => {
    const response = await fetch("/api/catalog-transfers/contract", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ requestId: request.id, sign: true }) });
    const payload = (await response.json().catch(() => null)) as { error?: string } | null;
    if (!response.ok) throw new Error(payload?.error ?? "Не удалось подписать договор.");
    setContractOpen(false);
    await onChanged();
  };
  const arrived = request.releases.filter((release) => release.boundReleaseId).length;
  // Those we could not move go first: the artist must not take them down.
  const firstReleases = [...request.releases].sort((a, b) => Number(Boolean(b.skipped)) - Number(Boolean(a.skipped))).slice(0, Math.max(4, request.releases.filter((release) => release.skipped).length));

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
    <Card className={request.status === "withdrawn" ? "opacity-70" : undefined}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <span className="inline-flex h-7 items-center gap-2 rounded-full border border-white/[0.12] bg-white/[0.05] px-3 text-[12.5px] font-medium text-white/85">
            <span className={cn("h-1.5 w-1.5 rounded-full", STATUS_DOT[request.status])} />
            {TRANSFER_STATUS_LABEL[request.status]}
          </span>
          <p className="mt-3 text-[18px] font-semibold tracking-[-0.01em] text-white">
            {request.previousDistributor}, {request.releases.length} {plural(request.releases.length, "релиз", "релиза", "релизов")}
          </p>
          <p className="mt-1 text-[13.5px] text-white/50">
            {dateFormat.format(new Date(request.createdAt))} · {tracks} {plural(tracks, "трек", "трека", "треков")}
          </p>
        </div>
        {editable && canEdit ? (
          <div className="flex gap-2">
            {asking ? (
              <>
                <button type="button" onClick={() => void withdraw()} disabled={busy} className={ctaClass("primary", "sm", "!h-9 !rounded-xl")}>
                  Да, отозвать
                </button>
                <button type="button" onClick={() => setAsking(false)} className={ctaClass("outline", "sm", "!h-9 !rounded-xl")}>
                  Оставить
                </button>
              </>
            ) : (
              <>
                <button type="button" onClick={onEdit} className={ctaClass(request.status === "changes" ? "primary" : "outline", "sm", "!h-9 !rounded-xl")}>
                  {request.status === "changes" ? "Исправить" : "Изменить"}
                </button>
                <button type="button" onClick={() => setAsking(true)} className={ctaClass("outline", "sm", "!h-9 !rounded-xl")}>
                  Отозвать
                </button>
              </>
            )}
          </div>
        ) : null}
      </div>
      <TransferProgress request={request} />
      {request.status !== "withdrawn" ? <p className="mt-4 max-w-2xl text-[14px] leading-[1.55] text-white/55">{transferHint(request)}</p> : null}
      {arrived > 0 && request.status !== "done" ? (
        <p className="mt-1 text-[14px] text-emerald-300">
          {arrivedText(arrived, request.releases.filter((release) => !release.skipped).length)}
        </p>
      ) : null}
      {request.comment && (request.status === "changes" || request.status === "rejected") ? (
        <p className={cn("mt-3 max-w-2xl whitespace-pre-line text-[14px] leading-[1.55]", request.status === "changes" ? "text-white/85" : "text-rose-100")}>{request.comment}</p>
      ) : null}
      {error ? <p className="mt-2 text-[13.5px] text-rose-300">{error}</p> : null}

      {needsSign ? (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-400/60 bg-[#40300a] px-5 py-4">
          <p className="max-w-xl text-[14px] leading-[1.55] text-white/85">
            <span className="font-semibold text-white">Подпишите договор на перенос.</span> Он нужен, чтобы передать ваши релизы на площадки от нас.
          </p>
          <button type="button" onClick={() => setContractOpen(true)} className={ctaClass("primary", "sm", "!h-9 !rounded-xl")}>
            Прочитать и подписать
          </button>
        </div>
      ) : null}
      {request.contract ? (
        <p className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-[14px] text-white/55">
          <span>Договор на перенос № {request.contract.number}</span>
          <a href={`/api/catalog-transfers/contract?requestId=${encodeURIComponent(request.id)}`} className={LINK}>
            Скачать
          </a>
        </p>
      ) : null}
      {contractOpen ? (
        <TransferContractDialog
          load={() => fetch("/api/catalog-transfers/contract", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ requestId: request.id, saved: true }) })}
          onSign={sign}
          onClose={() => setContractOpen(false)}
        />
      ) : null}

      <ul className="mt-4 divide-y divide-white/[0.07] border-t border-white/[0.07]">
        {firstReleases.map((release, index) => (
          <li key={index} className="flex items-center gap-3 py-3">
            <ReleaseCover id={release.boundReleaseId} upc={release.upc} fallback={covers[release.upc.trim()]} className="size-11 rounded-lg" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[14px] font-medium text-white">{release.title || `Релиз ${index + 1}`}</span>
              {release.skipped ? <span className="block text-[12.5px] text-[#eab0a8]">Не переносим: {release.skipped.reason}</span> : null}
              <span className="block truncate text-[12.5px] text-white/55">{release.upc ? `UPC ${release.upc}` : `${release.tracks.length} ${plural(release.tracks.length, "трек", "трека", "треков")}`}</span>
            </span>
          </li>
        ))}
      </ul>

      <button type="button" onClick={() => setExpanded((value) => !value)} aria-expanded={expanded} className={cn(LINK, "mt-3")}>
        {expanded ? "Скрыть таблицу" : request.releases.length > 4 ? "Показать все релизы таблицей" : "Показать таблицей"}
      </button>
      {expanded ? (
        <Reveal className="mt-3">
          <TransferSheetView releases={request.releases} releaseHref={(release) => (release.boundReleaseId ? `/dashboard/releases/${release.boundReleaseId}` : null)} />
        </Reveal>
      ) : null}
    </Card>
  );
}
