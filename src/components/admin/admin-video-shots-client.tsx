"use client";

import Link from "next/link";
import React from "react";
import { Check, Copy, Download, Loader2 } from "lucide-react";

import {
  VIDEO_SHOT_REJECT_REASONS,
  describeVideoShotRejection,
  type VideoShotRejectReason,
  type VideoShotStatus
} from "@/lib/video-shot-shared";
import type { VideoShotQueueItem } from "@/lib/video-shot-review";
import { cn } from "@/lib/utils";

const TABS: Array<{ status: VideoShotStatus; label: string; hint: string }> = [
  { status: "pending", label: "Ждут отправки", hint: "Релиз принят, видеошот ещё не отправлен в Яндекс." },
  { status: "sent", label: "Отправлены", hint: "Заявка ушла в Яндекс, ждём публикации." },
  { status: "published", label: "Готово", hint: "Видеошот вышел на площадке." },
  { status: "rejected", label: "Отклонены", hint: "Артисту отправлено уведомление; новый файл вернётся в «Ждут отправки»." }
];

function formatDate(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleDateString("ru-RU");
}

function buildLetterText(item: VideoShotQueueItem): string {
  return [
    `Видеошот для трека «${item.trackTitle}» — ${item.artist}`,
    `Релиз: «${item.releaseTitle}»`,
    `UPC: ${item.upc || "—"}`,
    `ISRC: ${item.isrc || "—"}`,
    `Дата релиза: ${formatDate(item.releaseDate)}`
  ].join("\n");
}

function Cover({ urls }: { urls: string[] }) {
  const [index, setIndex] = React.useState(0);
  const url = urls[index];
  return (
    <div className="h-16 w-16 shrink-0 overflow-hidden rounded-lg border border-white/10 bg-white/[0.04]">
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt="" className="h-full w-full object-cover" onError={() => setIndex((value) => value + 1)} />
      ) : null}
    </div>
  );
}

function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = React.useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard.writeText(text).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        });
      }}
      className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-white/75 transition hover:bg-white/[0.06] hover:text-white"
      title="Скопировать"
    >
      {label}
      {copied ? <Check className="h-3.5 w-3.5 text-emerald-300" /> : <Copy className="h-3.5 w-3.5 text-white/40" />}
    </button>
  );
}

const buttonBase =
  "inline-flex h-9 items-center justify-center gap-1.5 rounded-lg px-3 text-[13px] font-medium transition disabled:cursor-not-allowed disabled:opacity-40";

export function AdminVideoShotsClient({ initialItems }: { initialItems: VideoShotQueueItem[] }) {
  const [items, setItems] = React.useState(initialItems);
  const [tab, setTab] = React.useState<VideoShotStatus>("pending");
  const [busyKey, setBusyKey] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [rejecting, setRejecting] = React.useState<VideoShotQueueItem | null>(null);
  const [reason, setReason] = React.useState<VideoShotRejectReason | null>(null);
  const [comment, setComment] = React.useState("");

  const counts = React.useMemo(() => {
    const result: Record<VideoShotStatus, number> = { pending: 0, sent: 0, published: 0, rejected: 0 };
    for (const item of items) result[item.status] += 1;
    return result;
  }, [items]);
  const visible = items.filter((item) => item.status === tab);
  const activeTab = TABS.find((item) => item.status === tab) ?? TABS[0];

  const decide = async (
    item: VideoShotQueueItem,
    decision: VideoShotStatus,
    extra?: { reason: VideoShotRejectReason; comment: string }
  ): Promise<boolean> => {
    const key = `${item.trackId}:${decision}`;
    setBusyKey(key);
    setError(null);
    try {
      const response = await fetch("/api/admin/video-shots", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ releaseId: item.releaseId, trackId: item.trackId, file: item.file, decision, ...extra })
      });
      const payload = (await response.json().catch(() => null)) as { items?: VideoShotQueueItem[]; error?: string } | null;
      if (!response.ok || !payload?.items) throw new Error(payload?.error ?? "Не удалось сохранить.");
      setItems(payload.items);
      return true;
    } catch (decideError) {
      setError(decideError instanceof Error ? decideError.message : "Не удалось сохранить.");
      return false;
    } finally {
      setBusyKey(null);
    }
  };

  const closeReject = () => {
    setRejecting(null);
    setReason(null);
    setComment("");
  };

  return (
    <div>
      <h1 className="text-[24px] font-semibold tracking-tight text-white sm:text-[26px]">Видеошоты</h1>
      <p className="mt-2 max-w-3xl text-[14px] text-white/65">
        Звонко не принимает видеошоты: после принятия релиза они попадают сюда, а мы отправляем их в Яндекс письмом.
        Артист узнаёт только об отклонении.
      </p>

      <div className="mt-6 flex flex-wrap gap-2">
        {TABS.map((item) => (
          <button
            key={item.status}
            type="button"
            onClick={() => setTab(item.status)}
            className={cn(
              "inline-flex h-9 items-center gap-2 rounded-lg border px-3 text-[13px] transition",
              tab === item.status
                ? "border-[#7b61ff]/60 bg-[#7b61ff]/15 text-white"
                : "border-white/[0.1] text-white/70 hover:bg-white/[0.05]"
            )}
          >
            {item.label}
            <span
              className={cn(
                "min-w-[20px] rounded-full px-1.5 text-[11.5px] tabular-nums",
                item.status === "pending" && counts.pending > 0 ? "bg-amber-400/90 text-black" : "bg-white/[0.08] text-white/70"
              )}
            >
              {counts[item.status]}
            </span>
          </button>
        ))}
      </div>
      <p className="mt-3 text-[13px] text-white/50">{activeTab.hint}</p>

      {error ? <p className="mt-3 text-[13px] text-rose-300">{error}</p> : null}

      {visible.length === 0 ? (
        <div className="mt-5 rounded-2xl border border-white/[0.08] bg-[#15161d]/90 p-5 text-[14px] text-white/60">
          Здесь пусто.
        </div>
      ) : (
        <div className="mt-5 space-y-3">
          {visible.map((item) => {
            const busy = busyKey?.startsWith(`${item.trackId}:`) ?? false;
            const action = (decision: VideoShotStatus, label: string, tone: "primary" | "plain" | "danger" = "plain") => (
              <button
                type="button"
                disabled={busyKey !== null}
                onClick={() => {
                  if (decision === "rejected") {
                    setRejecting(item);
                    return;
                  }
                  void decide(item, decision);
                }}
                className={cn(
                  buttonBase,
                  tone === "primary" && "bg-emerald-500/90 text-black hover:bg-emerald-400",
                  tone === "plain" && "border border-white/[0.12] text-white/85 hover:bg-white/[0.06]",
                  tone === "danger" && "border border-rose-400/30 text-rose-200 hover:bg-rose-500/10"
                )}
              >
                {busyKey === `${item.trackId}:${decision}` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                {label}
              </button>
            );
            return (
              <article
                key={item.trackId}
                className={cn(
                  "flex flex-wrap items-start gap-4 rounded-2xl border border-white/[0.08] bg-[#15161d]/90 p-4 transition-opacity",
                  busy && "opacity-70"
                )}
              >
                <Cover urls={item.coverUrls} />
                <div className="min-w-[220px] flex-1">
                  <p className="text-[15px] font-semibold text-white">
                    {item.trackTitle}
                    <span className="font-normal text-white/50"> — {item.artist}</span>
                  </p>
                  <p className="mt-0.5 text-[13px] text-white/55">
                    <Link href={`/admin/releases/${item.releaseId}`} className="hover:underline">
                      «{item.releaseTitle}»
                    </Link>
                    {" · "}трек {item.trackNumber} · {item.userLabel} · выход {formatDate(item.releaseDate)}
                  </p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-2 text-[12.5px] text-white/45">
                    UPC <CopyButton text={item.upc ?? ""} label={item.upc || "—"} />
                    ISRC <CopyButton text={item.isrc ?? ""} label={item.isrc || "—"} />
                  </div>
                  {item.status === "sent" && item.review?.sentAt ? (
                    <p className="mt-1.5 text-[12.5px] text-white/45">Отправлен {formatDate(item.review.sentAt)}</p>
                  ) : null}
                  {item.status === "published" && item.review?.publishedAt ? (
                    <p className="mt-1.5 text-[12.5px] text-white/45">
                      Отправлен {formatDate(item.review.sentAt)} · опубликован {formatDate(item.review.publishedAt)}
                    </p>
                  ) : null}
                  {item.status === "rejected" && item.review ? (
                    <p className="mt-1.5 text-[12.5px] text-rose-200/80">
                      Отклонён {formatDate(item.review.decidedAt)}: {describeVideoShotRejection(item.review)}
                    </p>
                  ) : null}
                </div>
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <a href={item.downloadUrl} className={cn(buttonBase, "border border-white/[0.12] text-white/85 hover:bg-white/[0.06]")}>
                    <Download className="h-3.5 w-3.5" /> Скачать
                  </a>
                  {item.status === "pending" || item.status === "sent" ? (
                    <CopyLetterButton text={buildLetterText(item)} />
                  ) : null}
                  {item.status === "pending" ? (
                    <>
                      {action("sent", "Отправлено", "primary")}
                      {action("rejected", "Отклонить", "danger")}
                    </>
                  ) : null}
                  {item.status === "sent" ? (
                    <>
                      {action("published", "Опубликован", "primary")}
                      {action("rejected", "Отклонить", "danger")}
                      {action("pending", "Не отправлен")}
                    </>
                  ) : null}
                  {item.status === "published" ? action("sent", "Ещё не вышел") : null}
                  {item.status === "rejected" ? action("pending", "Вернуть в ожидание") : null}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {rejecting ? (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-2xl border border-white/[0.1] bg-[#14151d] p-5">
            <h2 className="text-[19px] font-semibold text-white">Отклонить видеошот</h2>
            <p className="mt-1 text-[13px] text-white/60">
              «{rejecting.trackTitle}» — {rejecting.artist}. Артисту придёт уведомление с причиной и кнопкой загрузить
              новый файл.
            </p>
            <div className="mt-4 grid gap-2">
              {(Object.entries(VIDEO_SHOT_REJECT_REASONS) as Array<[VideoShotRejectReason, string]>).map(([code, label]) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => setReason(code)}
                  className={cn(
                    "rounded-lg border px-3 py-2 text-left text-[13.5px] transition",
                    reason === code
                      ? "border-[#7b61ff]/60 bg-[#7b61ff]/15 text-white"
                      : "border-white/[0.1] text-white/75 hover:bg-white/[0.05]"
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
            <textarea
              value={comment}
              onChange={(event) => setComment(event.target.value)}
              rows={3}
              maxLength={500}
              placeholder={reason === "other" ? "Что не так с видео" : "Комментарий — необязательно"}
              className="mt-3 w-full resize-none rounded-xl border border-white/[0.12] bg-black/25 px-3 py-2 text-[14px] text-white outline-none focus:border-[#7b61ff]/60"
            />
            {error ? <p className="mt-2 text-[12.5px] text-rose-300">{error}</p> : null}
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={closeReject}
                className="rounded-lg border border-white/[0.12] px-3 py-2 text-[13px] text-white/80"
              >
                Отмена
              </button>
              <button
                type="button"
                disabled={!reason || (reason === "other" && !comment.trim()) || busyKey !== null}
                onClick={() => {
                  if (!reason) return;
                  void decide(rejecting, "rejected", { reason, comment: comment.trim() }).then((ok) => {
                    if (ok) closeReject();
                  });
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-rose-500 px-3 py-2 text-[13px] font-semibold text-white disabled:opacity-40"
              >
                {busyKey === `${rejecting.trackId}:rejected` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                Отклонить и уведомить
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function CopyLetterButton({ text }: { text: string }) {
  const [copied, setCopied] = React.useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard.writeText(text).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        });
      }}
      className={cn(buttonBase, "border border-white/[0.12] text-white/85 hover:bg-white/[0.06]")}
    >
      {copied ? <Check className="h-3.5 w-3.5 text-emerald-300" /> : <Copy className="h-3.5 w-3.5" />}
      {copied ? "Скопировано" : "Текст письма"}
    </button>
  );
}
