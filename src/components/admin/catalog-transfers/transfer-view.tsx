"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Check, Download, Loader2, TriangleAlert } from "lucide-react";

import { AdminAudioBatch } from "@/components/admin/admin-audio-batch";
import { AdminTransferReleases } from "@/components/admin/admin-transfer-releases";
import { TransferArrival } from "@/components/admin/catalog-transfers/transfer-arrival";
import { StatusNote } from "@/components/admin/catalog-transfers/transfer-status-note";
import { Stepper, card, plain, plural, primary, type Step } from "@/components/admin/report-import/shared";
import { TransferSheetView } from "@/components/catalog-transfer/transfer-sheet-view";
import type { AdminTransferRequest } from "@/lib/catalog-transfer";
import { TRANSFER_IMPRINT, TRANSFER_SHEET_COLUMNS, TRANSFER_STATUS_LABEL, isTransferArrived, isTransferPending, transferTrackCount, type CatalogTransferStatus } from "@/lib/catalog-transfer-shared";
import { TRANSFER_STEPS, transferProgress, type TransferStep } from "@/lib/catalog-transfer-steps";
import { cn } from "@/lib/utils";

export const LINK = "text-[#b9adff] hover:text-white";
const HINT = "max-w-[70ch] text-[14px] leading-relaxed text-white/60";
const STEP_LABEL: Record<TransferStep, string> = { check: "Проверить", send: "Отправить", arrive: "Принять релизы", audio: "Аудио", finish: "Закончить" };

const STATUS_TONE: Record<CatalogTransferStatus, string> = {
  review: "bg-white/[0.1] text-white",
  changes: "bg-amber-400/[0.14] text-amber-200",
  sent: "bg-[#7b61ff]/25 text-[#d8d0ff]",
  transferring: "bg-[#7b61ff]/25 text-[#d8d0ff]",
  done: "bg-emerald-400/[0.14] text-emerald-200",
  rejected: "bg-rose-400/[0.14] text-rose-200",
  withdrawn: "bg-white/[0.1] text-white/70"
};

const dayFormat = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", timeZone: "Europe/Moscow" });
export const transferDay = (iso: string) => dayFormat.format(new Date(iso));
export const transferName = (request: AdminTransferRequest) => request.contractName || request.user.name || request.user.email || "Без имени";

/** One request from the check to the end: a line of steps and one thing to do on each. */
export function TransferView({ request, onBack, onChanged }: { request: AdminTransferRequest; onBack: () => void; onChanged: () => Promise<void> }) {
  const [opened, setOpened] = React.useState<TransferStep | null>(null);
  const [busy, setBusy] = React.useState<CatalogTransferStatus | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const progress = transferProgress(request);
  const { arrived, moving } = progress;
  const step = opened ?? progress.step;
  const allHere = isTransferArrived(request);
  const { status } = request;
  const done = status === "done";
  const sent = status === "sent" || status === "transferring" || done;
  const sentAt = [...request.history].reverse().find((event) => event.status === "sent")?.at;
  const sheetUrl = `/api/admin/catalog-transfers/sheet?ids=${encodeURIComponent(`${request.userId}:${request.id}`)}`;
  const contractUrl = `/api/admin/catalog-transfers/contract?id=${encodeURIComponent(`${request.userId}:${request.id}`)}`;

  const move = async (to: CatalogTransferStatus, note = ""): Promise<boolean> => {
    setBusy(to);
    setError(null);
    try {
      const response = await fetch("/api/admin/catalog-transfers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: request.userId, requestId: request.id, status: to, note, seenAt: request.updatedAt })
      });
      const payload = (await response.json().catch(() => null)) as { error?: string } | null;
      if (!response.ok) {
        await onChanged();
        throw new Error(payload?.error ?? "Не удалось сохранить. Попробуйте ещё раз.");
      }
      setOpened(null);
      await onChanged();
      return true;
    } catch (moveError) {
      setError(moveError instanceof Error ? moveError.message : "Не удалось сохранить. Попробуйте ещё раз.");
      return false;
    } finally {
      setBusy(null);
    }
  };

  const steps: Array<Step & { key: TransferStep }> = [
    { key: "check", label: STEP_LABEL.check, hint: sent ? "проверено" : progress.doubts > 0 ? plural(progress.doubts, "вопрос", "вопроса", "вопросов") : "всё в порядке", state: sent ? "done" : progress.doubts > 0 ? "attention" : "todo" },
    { key: "send", label: STEP_LABEL.send, hint: sent ? (sentAt ? transferDay(sentAt) : "отправлено") : "два файла в Звонко", state: sent ? "done" : "todo" },
    { key: "arrive", label: STEP_LABEL.arrive, hint: arrived > 0 || sent ? `${arrived} из ${moving}` : "от Звонко", state: allHere ? "done" : "todo" },
    { key: "audio", label: STEP_LABEL.audio, hint: arrived === 0 ? "после релизов" : request.withoutAudio > 0 ? `нет у ${plural(request.withoutAudio, "трека", "треков", "треков")}` : "есть у всех", state: arrived > 0 && request.withoutAudio === 0 ? "done" : "todo" },
    { key: "finish", label: STEP_LABEL.finish, hint: done ? "готово" : "сказать артисту", state: done ? "done" : "todo" }
  ];
  const next = TRANSFER_STEPS[TRANSFER_STEPS.indexOf(step) + 1];
  const goNext = (label: string) => (
    <button type="button" onClick={() => setOpened(next)} className={primary}>
      {label} <ArrowRight className="h-4 w-4" />
    </button>
  );

  return (
    <div className="space-y-4">
      <button type="button" onClick={onBack} className="inline-flex min-h-10 items-center gap-2 text-[14px] text-white/60 hover:text-white">
        <ArrowLeft className="h-4 w-4" /> Все переносы
      </button>
      <div>
        <h1 className="text-[26px] font-semibold leading-tight text-white">
          <Link href={`/admin/users/${request.userId}`} className="hover:text-[#cfc4ff]">
            {transferName(request)}
          </Link>
        </h1>
        <p className="mt-1 text-[14px] text-white/60">
          {plural(request.releases.length, "релиз", "релиза", "релизов")}, {plural(transferTrackCount(request), "трек", "трека", "треков")}. Переходит от {request.previousDistributor}. Заявка от {transferDay(request.createdAt)}.
        </p>
        <p className="mt-3 flex flex-wrap items-center gap-2 text-[14px] text-white/60">
          Артист видит статус:
          <span className={cn("rounded-md px-2.5 py-1 text-[14px] font-medium", STATUS_TONE[status])}>{TRANSFER_STATUS_LABEL[status]}</span>
        </p>
      </div>

      {status === "changes" ? (
        <section className={cn(card, "p-5")}>
          <h2 className="text-[17px] font-semibold text-white">Ждём артиста</h2>
          <p className={cn(HINT, "mt-1")}>Вы вернули заявку на правки. Когда артист исправит, она снова появится в «Нужно сделать».</p>
          {request.comment ? <p className="mt-3 text-[14px] text-white/85">Вы написали: {request.comment}</p> : null}
        </section>
      ) : status === "rejected" ? (
        <section className={cn(card, "p-5")}>
          <h2 className="text-[17px] font-semibold text-white">Заявка отклонена</h2>
          {request.comment ? <p className="mt-1 text-[14px] text-white/85">Причина: {request.comment}</p> : null}
          <button type="button" disabled={busy !== null} onClick={() => void move("review")} className={cn(plain, "mt-4")}>
            {busy === "review" ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Вернуть на проверку
          </button>
          <StatusNote to="review" />
        </section>
      ) : (
        <section className={cn(card, "px-3 py-5 sm:px-5")}>
          <Stepper steps={steps} current={step} onSelect={(key) => setOpened(key as TransferStep)} />
          <p className="mt-3 text-center text-[14px] text-white sm:hidden">
            {STEP_LABEL[step]}: <span className="text-white/60">{steps.find((item) => item.key === step)?.hint}</span>
          </p>
        </section>
      )}

      {step === "check" ? (
        <>
          {status === "review" || status === "sent" || status === "transferring" ? (
            <CheckList request={request} contractUrl={contractUrl} title={status !== "review" ? "Что мы проверили" : progress.doubts > 0 ? "Сначала разберитесь с жёлтым" : "Всё в порядке, можно отправлять"}>
              {status === "review" ? <div className="mt-4">{goNext(progress.doubts > 0 ? "Разобрался, дальше" : "Дальше: отправить")}<p className="mt-2 text-[13.5px] text-white/55">Статус пока не поменяется, просто откроется следующий шаг.</p></div> : null}
            </CheckList>
          ) : null}
          <Releases request={request} onChanged={onChanged} />
        </>
      ) : null}

      {step === "send" ? (
        <section className={cn(card, "p-5")}>
          <h2 className="text-[17px] font-semibold text-white">{sent ? "Файлы для Звонко" : "Отправьте Звонко два файла"}</h2>
          <p className={cn(HINT, "mt-1")}>{sent ? "Вы уже отправили их. Здесь можно скачать ещё раз." : "Скачайте оба файла, отправьте их Звонко письмом и нажмите кнопку внизу."}</p>
          <ol className="mt-4 divide-y divide-white/[0.07] border-y border-white/[0.07]">
            <FileRow number={1} title="Таблица с релизами" note={request.guts ? `Коды: ${request.guts}` : null}>
              <a href={sheetUrl} className={plain}><Download className="h-4 w-4" /> Скачать</a>
            </FileRow>
            <FileRow number={2} title="Договор на перенос" note={request.contract ? `№ ${request.contract.number}, подписан ${transferDay(request.contract.signedAt)}` : "Артист ещё не подписал. Попросите нажать «Прочитать и подписать» в заявке."} warn={!request.contract}>
              {request.contract ? <a href={contractUrl} className={plain}><Download className="h-4 w-4" /> Скачать</a> : null}
            </FileRow>
          </ol>
          {request.verificationId ? (
            <p className="mt-3 text-[13.5px] text-white/50">
              Если Звонко попросит, вот{" "}
              <a href={`/api/admin/verification/${encodeURIComponent(request.verificationId)}/contract/download`} className={LINK}>основной договор</a> артиста с нами.
            </p>
          ) : null}
          {status === "review" ? (
            <button type="button" disabled={busy !== null} onClick={() => void move("sent")} className={cn(primary, "mt-5")}>
              {busy === "sent" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} Я отправил файлы
            </button>
          ) : null}
          {status === "review" ? <StatusNote to="sent" /> : null}
        </section>
      ) : null}

      {step === "arrive" ? (
        <>
          {!sent ? (
            <Early text="Сначала отправьте файлы Звонко." label="Отправить" onGo={() => setOpened("send")} />
          ) : allHere ? (
            <section className={cn(card, "flex flex-wrap items-center justify-between gap-3 p-5")}>
              <p className="text-[15px] text-white">Все релизы в кабинете артиста.</p>
              {done ? null : goNext("Дальше: аудио")}
            </section>
          ) : moving === 0 ? (
            <section className={cn(card, "p-5")}>
              <p className="text-[15px] text-white">Все релизы сняты с переноса. Верните нужный в перенос или отклоните заявку.</p>
            </section>
          ) : null}
          {sent && !done ? (
            <TransferArrival request={request} busy={busy !== null} onAccepted={() => void move("transferring")} onChanged={async () => { setOpened("arrive"); await onChanged(); }} />
          ) : null}
          {sent ? <Releases request={request} onChanged={onChanged} /> : null}
        </>
      ) : null}

      {step === "audio" ? (
        arrived === 0 ? (
          <Early text="Аудио загружают после того, как релизы появятся в кабинете." label="К релизам" onGo={() => setOpened("arrive")} />
        ) : (
          <>
            <section className={cn(card, "p-5")}>
              <h2 className="text-[17px] font-semibold text-white">{request.withoutAudio > 0 ? "Загрузите аудио" : "Аудио"}</h2>
              <p className={cn(HINT, "mt-1")}>Скачайте файлы в Звонко и перетащите сюда все сразу: мы сами поставим их к трекам. Перенос можно закончить и без этого, но артист не сможет слушать треки у себя.</p>
              <AdminAudioBatch
                releaseIds={request.releases.flatMap((release) => release.boundReleaseId ?? [])}
                onDone={() => {
                  setOpened("audio");
                  void onChanged();
                }}
              />
            </section>
            {done ? null : (
              <div className="flex justify-end">
                {request.withoutAudio > 0 ? <button type="button" onClick={() => setOpened("finish")} className={plain}>Пропустить пока</button> : goNext("Дальше: закончить")}
              </div>
            )}
          </>
        )
      ) : null}

      {step === "finish" ? (
        done ? (
          <section className={cn(card, "p-5")}>
            <h2 className="text-[17px] font-semibold text-white">Перенос закончен</h2>
            <p className={cn(HINT, "mt-1")}>Артист получил сообщение, что релизы можно снять у прежнего дистрибьютора.</p>
            <button type="button" disabled={busy !== null} onClick={() => void move("transferring")} className={cn(plain, "mt-4")}>
              {busy === "transferring" ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Открыть снова
            </button>
            <StatusNote to="transferring" />
          </section>
        ) : !allHere ? (
          <Early text={sent ? `Рано: в кабинете ${arrived} из ${moving}. Релиз, который не переезжает, отметьте «Не переносить».` : "Рано: файлы ещё не отправлены Звонко."} label={sent ? "К релизам" : "Отправить"} onGo={() => setOpened(sent ? "arrive" : "send")} />
        ) : (
          <section className={cn(card, "p-5")}>
            <h2 className="text-[17px] font-semibold text-white">Релизы уже вышли от нас?</h2>
            <p className={cn(HINT, "mt-1")}>Уточните это у Звонко. После кнопки артист получит сообщение, что релизы можно снять у прежнего дистрибьютора. Если нажать раньше, релизы пропадут с площадок.</p>
            {request.withoutAudio > 0 ? <p className="mt-3 text-[14px] text-amber-200">Аудио нет у {plural(request.withoutAudio, "трека", "треков", "треков")}. Его можно загрузить и потом.</p> : null}
            <button type="button" disabled={busy !== null} onClick={() => void move("done")} className={cn(primary, "mt-5")}>
              {busy === "done" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} Да, вышли. Сообщить артисту
            </button>
            <StatusNote to="done" />
          </section>
        )
      ) : null}

      {error ? <p role="alert" className="text-[14px] text-rose-300">{error}</p> : null}
      {status === "review" || status === "changes" || status === "sent" || status === "transferring" ? <Trouble request={request} busy={busy} onMove={move} /> : null}
    </div>
  );
}

function Early({ text, label, onGo }: { text: string; label: string; onGo: () => void }) {
  return (
    <section className={cn(card, "flex flex-wrap items-center justify-between gap-3 p-5")}>
      <p className="max-w-[60ch] text-[14.5px] text-white/75">{text}</p>
      <button type="button" onClick={onGo} className={plain}>{label}</button>
    </section>
  );
}

function FileRow({ number, title, note, warn, children }: { number: number; title: string; note: string | null; warn?: boolean; children: React.ReactNode }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 py-3.5">
      <div className="flex min-w-0 items-start gap-3">
        <span className="w-4 text-[15px] tabular-nums text-white/45">{number}</span>
        <div className="min-w-0">
          <p className="text-[15px] font-medium text-white">{title}</p>
          {note ? <p className={cn("text-[13.5px]", warn ? "text-amber-200" : "text-white/55")}>{note}</p> : null}
        </div>
      </div>
      {children}
    </li>
  );
}

/** What we could check ourselves: a person looks only at the yellow lines. */
function CheckList({ request, contractUrl, title, children }: { request: AdminTransferRequest; contractUrl: string; title: string; children: React.ReactNode }) {
  const alien = new Map<string, number>();
  for (const release of request.releases) if (!release.skipped && release.imprint !== TRANSFER_IMPRINT) alien.set(release.imprint || "не указан", (alien.get(release.imprint || "не указан") ?? 0) + 1);
  const taken = [...request.foreign.upcs.map((item) => ({ kind: "UPC", ...item })), ...request.foreign.isrcs.map((item) => ({ kind: "ISRC", ...item }))];
  return (
    <section className={cn(card, "p-5")}>
      <h2 className="text-[17px] font-semibold text-white">{title}</h2>
      <ul className="mt-3 divide-y divide-white/[0.07]">
        <CheckRow ok={taken.length === 0} good="Коды свободны, у других артистов их нет" bad="Эти коды уже есть у другого артиста. Уточните, чей это каталог.">
          {taken.slice(0, 10).map((item) => <p key={`${item.kind}${item.code}`}><span className="font-mono">{item.kind} {item.code}</span>, «{item.title}»</p>)}
          {taken.length > 10 ? <p>И ещё {taken.length - 10}.</p> : null}
        </CheckRow>
        <CheckRow ok={request.claimedByOthers.length === 0} good="Никто другой не просит перенести эти релизы" bad="Эти же релизы просит перенести другой артист. Выясните, чьи они.">
          {request.claimedByOthers.slice(0, 10).map((item) => <p key={`${item.code}${item.artist}`}><span className="font-mono">UPC {item.code}</span>, {item.artist}</p>)}
        </CheckRow>
        <CheckRow
          ok={Boolean(request.contract)}
          good={<>Договор на перенос подписан. <a href={`${contractUrl}&view=1`} target="_blank" rel="noreferrer" className={LINK}>Открыть</a></>}
          bad="Договор на перенос не подписан. Попросите артиста нажать «Прочитать и подписать» в своей заявке."
        />
        <CheckRow ok={Boolean(request.verificationId)} good="Основной договор с нами есть" bad="Основного договора с нами нет" />
        <CheckRow ok={alien.size === 0} good="Лейбл везде наш" bad="Лейбл не наш. Уточните, что он принадлежит артисту.">
          {[...alien].map(([name, count]) => <p key={name}>{name}: {plural(count, "релиз", "релиза", "релизов")}</p>)}
        </CheckRow>
      </ul>
      {children}
    </section>
  );
}

function CheckRow({ ok, good, bad, children }: { ok: boolean; good: React.ReactNode; bad: React.ReactNode; children?: React.ReactNode }) {
  return (
    <li className="flex gap-3 py-2.5 text-[14.5px]">
      {ok ? <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" /> : <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />}
      <div className={cn("min-w-0", ok ? "text-white/75" : "text-white")}>
        {ok ? good : bad}
        {!ok && children ? <div className="mt-1 space-y-0.5 text-[13.5px] text-white/60">{children}</div> : null}
      </div>
    </li>
  );
}

/** The releases by name; the whole sheet and the artist's pages stay folded. */
function Releases({ request, onChanged }: { request: AdminTransferRequest; onChanged: () => Promise<void> }) {
  const [sheet, setSheet] = React.useState(false);
  const foreignUpc = new Set(request.foreign.upcs.map((item) => item.code));
  const foreignIsrc = new Set(request.foreign.isrcs.map((item) => item.code));
  const links = request.artistLinks ?? [];
  return (
    <section className={cn(card, "p-5")}>
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 className="text-[17px] font-semibold text-white">Релизы</h2>
        <button type="button" aria-expanded={sheet} onClick={() => setSheet((value) => !value)} className={cn(LINK, "text-[14px]")}>
          {sheet ? "Скрыть таблицу" : "Вся таблица"}
        </button>
      </div>
      {sheet ? (
        <div className="mb-4 mt-3 space-y-3">
          {links.length > 0 ? (
            <ul className="space-y-1 text-[13.5px] text-white/60">
              {links.map((item) => (
                <li key={item.artist} className="flex flex-wrap gap-x-3">
                  <span className="text-white/85">{item.artist}</span>
                  {([["ВК", item.vk], ["Apple Music", item.apple], ["Spotify", item.spotify]] as const).map(([name, url]) =>
                    url ? <a key={name} href={url} target="_blank" rel="noreferrer noopener" className={LINK}>{name}</a> : null
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[13.5px] text-white/50">Ссылок на карточки артистов нет.</p>
          )}
          <TransferSheetView
            releases={request.releases}
            releaseHref={(release) => (release.boundReleaseId ? `/admin/releases/${release.boundReleaseId}` : null)}
            mark={(release, track, column) => {
              const name = TRANSFER_SHEET_COLUMNS[column];
              if (name === "Импринт" && release.imprint !== TRANSFER_IMPRINT) return "text-amber-200";
              if ((name === "UPC" && foreignUpc.has(release.upc)) || (name === "ISRC" && foreignIsrc.has(track.isrc))) return "text-rose-300";
              return undefined;
            }}
          />
        </div>
      ) : null}
      <AdminTransferReleases request={request} onChanged={onChanged} />
    </section>
  );
}

/** The two ways out of the usual order, quiet at the bottom of every step. */
function Trouble({ request, busy, onMove }: { request: AdminTransferRequest; busy: CatalogTransferStatus | null; onMove: (to: CatalogTransferStatus, note: string) => Promise<boolean> }) {
  const [form, setForm] = React.useState<"changes" | "rejected" | null>(null);
  const [note, setNote] = React.useState("");
  // Nothing to correct in a request whose releases are all here.
  const canReturn = request.status !== "changes" && request.releases.some(isTransferPending);
  const pick = (to: "changes" | "rejected") => setForm(form === to ? null : to);
  return (
    <div className="border-t border-white/[0.07] pt-4">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[14px]">
        <span className="text-white/45">Что-то не так?</span>
        {canReturn ? <button type="button" aria-expanded={form === "changes"} onClick={() => pick("changes")} className={form === "changes" ? "text-white" : "text-white/70 hover:text-white"}>Вернуть артисту на правки</button> : null}
        <button type="button" aria-expanded={form === "rejected"} onClick={() => pick("rejected")} className={form === "rejected" ? "text-white" : "text-white/70 hover:text-white"}>Отклонить заявку</button>
      </div>
      {form ? (
        <form
          className="mt-3 max-w-xl space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            void onMove(form, note).then((ok) => {
              if (!ok) return;
              setForm(null);
              setNote("");
            });
          }}
        >
          <label className="block text-[13.5px] text-white/60">
            {form === "changes" ? "Что исправить, это прочитает артист" : "Причина, её прочитает артист"}
            <textarea
              value={note}
              onChange={(event) => setNote(event.target.value)}
              rows={3}
              placeholder={form === "changes" ? "Например: у третьего трека неверный ISRC" : undefined}
              className="mt-1.5 w-full rounded-xl border border-white/[0.12] bg-black/25 p-3 text-[14px] text-white outline-none placeholder:text-white/35 focus:border-[#7b61ff]/60"
            />
          </label>
          <button type="submit" disabled={busy !== null || note.trim().length < 3} className={plain}>
            {busy === form ? <Loader2 className="h-4 w-4 animate-spin" /> : null} {form === "changes" ? "Вернуть на правки" : "Отклонить"}
          </button>
          <StatusNote to={form} />
        </form>
      ) : null}
    </div>
  );
}
