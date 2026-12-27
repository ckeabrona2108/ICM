"use client";

import * as React from "react";
import Link from "next/link";
import { Check, Loader2, Trash2, X } from "lucide-react";

import { AdminUserLink } from "@/components/admin/staff-role-provider";
import { cn } from "@/lib/utils";
import { GUT_ANSWER_NEEDED, NO_GUT_ANSWER, ReturnGutCheck, type GutAnswer } from "@/components/admin/release-gut";
import { StatusBadge } from "@/components/releases/status-badge";
import type { AdminReleaseDetails } from "@/lib/admin-data";

import { AdminReleaseCover } from "./admin-release-cover";
import { ReleaseCoverUploadButton } from "@/components/admin/release-cover-upload-button";
import {
  TrackIsrcFields,
  findInvalidTrackIsrc,
  useReleaseTrackIsrcs
} from "@/components/admin/track-isrc-fields";
import { GUT_RETURN_DAYS } from "@/lib/gut/codes";
import { daysLeft, plural } from "@/lib/gut/groups";
import { formatReleaseChangeAreas } from "@/lib/release-copy-changes";

type AdminReleaseTab =
  | "moderation"
  | "awaiting_payment"
  | "pending_verification"
  | "deletion_requests"
  | "all"
  | "approved"
  | "rejected"
  | "gut_waiting";

const TAB_LABELS: Record<AdminReleaseTab, string> = {
  moderation: "На модерации",
  awaiting_payment: "Ожидают оплаты",
  pending_verification: "Ожидает верификацию",
  deletion_requests: "Запросы на удаление",
  all: "Все",
  approved: "Принятые",
  rejected: "Отклонённые",
  gut_waiting: "Не прошли, есть GUT"
};

/** What happens to the number if the release does not come back. */
function gutTerm(gut: NonNullable<AdminReleaseDetails["gut"]>): string {
  if (gut.free) return "Срок вышел: номер уйдёт следующему релизу";
  if (gut.freeAt) return `Освободится через ${plural(daysLeft(gut.freeAt, Date.now()), "день", "дня", "дней")}`;
  return gut.inZvonko ? "Уже в Звонко, код остаётся за релизом" : "Код остаётся за релизом";
}

export function AdminReleasesClient({
  initialReleases,
  initialTab = "moderation"
}: {
  initialReleases?: AdminReleaseDetails[];
  initialTab?: AdminReleaseTab;
}) {
  const [tab, setTab] = React.useState<AdminReleaseTab>(initialTab);
  const [releases, setReleases] = React.useState<AdminReleaseDetails[]>(initialReleases ?? []);
  const [loading, setLoading] = React.useState(!initialReleases);
  const [error, setError] = React.useState<string | null>(null);
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [toast, setToast] = React.useState<string | null>(null);

  const [gutAnswer, setGutAnswer] = React.useState<GutAnswer>(NO_GUT_ANSWER);
  const [rejectModal, setRejectModal] = React.useState<{
    open: boolean;
    release: AdminReleaseDetails | null;
    reason: string;
    error: string | null;
  }>({
    open: false,
    release: null,
    reason: "",
    error: null
  });

  const [deleteModal, setDeleteModal] = React.useState<{
    open: boolean;
    release: AdminReleaseDetails | null;
    error: string | null;
  }>({
    open: false,
    release: null,
    error: null
  });

  const [approveModal, setApproveModal] = React.useState<{
    open: boolean;
    release: AdminReleaseDetails | null;
    upc: string;
    zvonkoUrl: string;
    /** An edit of an approved release: approved in one click, the original keeps its UPC, ISRC and Zvonko link. */
    keepCodes: boolean;
    error: string | null;
  }>({
    open: false,
    release: null,
    upc: "",
    zvonkoUrl: "",
    keepCodes: false,
    error: null
  });
  const approveIsrcs = useReleaseTrackIsrcs(
    approveModal.open && !approveModal.keepCodes ? approveModal.release?.id ?? null : null
  );

  const loadReleases = React.useCallback(async (nextTab: AdminReleaseTab) => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(`/api/admin/releases?status=${nextTab}`, { method: "GET" });
      const payload = (await response.json().catch(() => null)) as
        | { releases?: AdminReleaseDetails[]; error?: string }
        | null;
      if (!response.ok || !payload?.releases) {
        throw new Error(payload?.error ?? "Не удалось загрузить релизы.");
      }
      setReleases(payload.releases);
    } catch (fetchError) {
      setError(fetchError instanceof Error ? fetchError.message : "Не удалось загрузить релизы.");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    if (initialReleases && tab === initialTab) return;
    void loadReleases(tab);
  }, [initialReleases, initialTab, loadReleases, tab]);

  React.useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 2200);
    return () => clearTimeout(timer);
  }, [toast]);

  async function submitApprove() {
    if (!approveModal.release) return;
    const keepCodes = approveModal.keepCodes;
    const upc = approveModal.upc.trim();
    if (!keepCodes && !/^\d{12,14}$/u.test(upc)) {
      setApproveModal((prev) => ({ ...prev, error: "UPC должен содержать 12-14 цифр." }));
      return;
    }
    const isrcError = keepCodes ? null : findInvalidTrackIsrc(approveIsrcs.tracks ?? [], approveIsrcs.values);
    if (isrcError) {
      setApproveModal((prev) => ({ ...prev, error: isrcError }));
      return;
    }

    setBusyId(approveModal.release.id);
    setApproveModal((prev) => ({ ...prev, error: null }));
    setError(null);
    try {
      const response = await fetch(`/api/admin/releases/${approveModal.release.id}/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // Empty codes: the server takes the original's UPC and keeps its ISRC and Zvonko link.
        body: JSON.stringify(
          keepCodes
            ? { upc: "", zvonkoUrl: "", isrcs: {} }
            : { upc, zvonkoUrl: approveModal.zvonkoUrl.trim(), isrcs: approveIsrcs.values }
        )
      });
      const payload = (await response.json().catch(() => null)) as
        | { error?: string; message?: string }
        | null;
      if (!response.ok) {
        // The original has no usable UPC: the codes are asked for as for a new release.
        if (keepCodes) setApproveModal((prev) => ({ ...prev, keepCodes: false }));
        throw new Error(payload?.error ?? "Не удалось принять релиз.");
      }

      setApproveModal({ open: false, release: null, upc: "", zvonkoUrl: "", keepCodes: false, error: null });
      setToast(payload?.message ?? "Релиз принят.");
      await loadReleases(tab);
    } catch (approveError) {
      const message = approveError instanceof Error ? approveError.message : "Не удалось принять релиз.";
      setApproveModal((prev) => ({ ...prev, error: message }));
    } finally {
      setBusyId(null);
    }
  }

  async function submitReject() {
    if (!rejectModal.release) return;
    const reason = rejectModal.reason.trim();
    if (!reason) {
      setRejectModal((prev) => ({ ...prev, error: "Причина отклонения обязательна." }));
      return;
    }

    if (gutAnswer.pending) {
      setRejectModal((prev) => ({ ...prev, error: GUT_ANSWER_NEEDED }));
      return;
    }

    setBusyId(rejectModal.release.id);
    setRejectModal((prev) => ({ ...prev, error: null }));
    setError(null);
    try {
      const response = await fetch(`/api/admin/releases/${rejectModal.release.id}/reject`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason, gutInZvonko: gutAnswer.inZvonko })
      });
      const payload = (await response.json().catch(() => null)) as
        | { error?: string }
        | null;
      if (!response.ok) {
        throw new Error(payload?.error ?? "Не удалось отклонить релиз.");
      }

      setRejectModal({ open: false, release: null, reason: "", error: null });
      setToast("Релиз отклонён.");
      await loadReleases(tab);
    } catch (rejectError) {
      const message = rejectError instanceof Error ? rejectError.message : "Не удалось отклонить релиз.";
      setRejectModal((prev) => ({ ...prev, error: message }));
    } finally {
      setBusyId(null);
    }
  }

  async function submitDelete() {
    if (!deleteModal.release) return;

    setBusyId(deleteModal.release.id);
    setDeleteModal((prev) => ({ ...prev, error: null }));
    setError(null);
    try {
      const response = await fetch(`/api/admin/releases/${deleteModal.release.id}`, {
        method: "DELETE"
      });
      const payload = (await response.json().catch(() => null)) as
        | { error?: string }
        | null;
      if (!response.ok) {
        throw new Error(payload?.error ?? "Не удалось удалить релиз.");
      }

      const deletedId = deleteModal.release.id;
      setReleases((prev) => prev.filter((item) => item.id !== deletedId));
      setDeleteModal({ open: false, release: null, error: null });
      setToast("Релиз удалён.");
    } catch (deleteError) {
      const message = deleteError instanceof Error ? deleteError.message : "Не удалось удалить релиз.";
      setDeleteModal((prev) => ({ ...prev, error: message }));
    } finally {
      setBusyId(null);
    }
  }

  // "Взять в работу" / "Вернуть в очередь": while taken, the artist cannot change the release.
  async function toggleModerationClaim(release: AdminReleaseDetails, claim: boolean) {
    setBusyId(release.id);
    setError(null);
    try {
      const response = await fetch(`/api/admin/releases/${release.id}/claim`, { method: claim ? "POST" : "DELETE" });
      const payload = (await response.json().catch(() => null)) as { error?: string } | null;
      if (!response.ok) {
        throw new Error(payload?.error ?? (claim ? "Не удалось взять релиз в работу." : "Не удалось вернуть релиз в очередь."));
      }
      setToast(claim ? "Релиз взят в работу: артист не сможет его изменить до решения." : "Релиз возвращён в очередь.");
      await loadReleases(tab);
    } catch (actionError) {
      setError(
        actionError instanceof Error
          ? actionError.message
          : claim
            ? "Не удалось взять релиз в работу."
            : "Не удалось вернуть релиз в очередь."
      );
    } finally {
      setBusyId(null);
    }
  }

  async function submitDeletionRequestAction(
    release: AdminReleaseDetails,
    action: "approve" | "restore"
  ) {
    setBusyId(release.id);
    setError(null);
    try {
      const response = await fetch(
        `/api/admin/releases/${release.id}/delete-request/${action === "approve" ? "approve" : "restore"}`,
        { method: "POST" }
      );
      const payload = (await response.json().catch(() => null)) as
        | { error?: string }
        | null;
      if (!response.ok) {
        throw new Error(
          payload?.error ??
            (action === "approve"
              ? "Не удалось подтвердить удаление релиза."
              : "Не удалось восстановить релиз.")
        );
      }

      setToast(action === "approve" ? "Удаление релиза подтверждено." : "Релиз восстановлен.");
      await loadReleases(tab);
    } catch (actionError) {
      setError(
        actionError instanceof Error
          ? actionError.message
          : action === "approve"
            ? "Не удалось подтвердить удаление релиза."
            : "Не удалось восстановить релиз."
      );
    } finally {
      setBusyId(null);
    }
  }

  const handleCoverUploaded = React.useCallback(
    (releaseId: string, payload: { previewUrl: string }) => {
      setReleases((prev) =>
        prev.map((release) =>
          release.id === releaseId
            ? {
                ...release,
                coverUrl: payload.previewUrl
              }
            : release
        )
      );
      setToast("Обложка обновлена.");
    },
    []
  );

  return (
    <div className="pb-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[24px] font-semibold tracking-tight text-white sm:text-[26px]">Релизы</h1>
        <Link
          href="/admin/releases/copies"
          className="inline-flex h-9 items-center rounded-lg border border-white/[0.12] px-3 text-[13px] text-white/80 transition hover:bg-white/[0.06]"
        >
          Проверка копий
        </Link>
      </div>
      <p className="mt-2 max-w-3xl text-[14px] text-white/65">
        Управление релизами: модерация, заявки на удаление и служебные действия.
      </p>

      <div className="mt-6 flex flex-wrap gap-2">
        {(Object.keys(TAB_LABELS) as AdminReleaseTab[]).map((value) => (
          <button
            key={value}
            type="button"
            onClick={() => setTab(value)}
            className={cn(
              "rounded-lg border px-3 py-1.5 text-[13px] font-medium transition-colors",
              tab === value
                ? "border-[#7b61ff]/40 bg-[#7b61ff]/20 text-white"
                : "border-white/[0.1] bg-white/[0.04] text-white/75 hover:bg-white/[0.08]"
            )}
          >
            {TAB_LABELS[value]}
          </button>
        ))}
      </div>

      {tab === "gut_waiting" ? (
        <p className="mt-4 max-w-3xl text-[14px] leading-relaxed text-white/65">
          Код GUT уже выдан, но релиз отклонён, на доработке или отозван артистом. Если он не вернётся за {GUT_RETURN_DAYS} дней, номер получит другой релиз. Сверху те, чей срок ближе.
        </p>
      ) : null}

      {error ? (
        <div className="mt-4 rounded-xl border border-rose-400/25 bg-rose-500/10 px-4 py-3 text-[13px] text-rose-200">
          {error}
        </div>
      ) : null}

      {loading ? (
        <div className="mt-6 flex items-center gap-2 text-[14px] text-white/70">
          <Loader2 className="h-4 w-4 animate-spin text-[#a78bfa]" />
          Загружаем релизы...
        </div>
      ) : releases.length === 0 ? (
        <div className="mt-6 rounded-2xl border border-white/[0.08] bg-[#15161d]/90 px-5 py-6 text-[14px] text-white/65">
          {tab === "gut_waiting" ? "Таких релизов нет: все с кодом GUT приняты или на модерации." : "В этом разделе релизов нет."}
        </div>
      ) : (
        <div className="mt-6 space-y-4">
          {releases.map((release) => {
            const hasDeletionWorkflow =
              release.deletionStatus === "requested" || release.deletionStatus === "deleted";
            const canApprove =
              !hasDeletionWorkflow &&
              ["moderation", "rejected", "approved", "changes_required"].includes(release.status) &&
              // An unpaid release is approved after payment (or after it is marked paid).
              release.paid !== false;
            const canReject = !hasDeletionWorkflow && release.status === "moderation";
            const isBusy = busyId === release.id;
            return (
              <article
                key={release.id}
                className="rounded-2xl border border-white/[0.07] bg-[#15161d]/90 p-4"
              >
                <div className="flex flex-wrap gap-4">
                  <div className="relative h-24 w-24 shrink-0 overflow-hidden rounded-xl border border-white/10">
                    <AdminReleaseCover
                      releaseId={release.id}
                      title={release.title}
                      coverUrl={release.coverUrl}
                      candidates={release.coverUrlCandidates}
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <Link
                      href={`/admin/releases/${release.id}`}
                      className="truncate text-[18px] font-semibold text-white transition hover:text-indigo-300"
                    >
                      {release.title}
                    </Link>
                    <p className="mt-1 truncate text-[13px] text-white/60">{release.subtitle || "—"}</p>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <StatusBadge status={release.status} />
                      <span
                        className={
                          release.paymentKind === "subscription"
                            ? "inline-flex items-center rounded-full border border-cyan-400/25 bg-cyan-500/10 px-2 py-0.5 text-[11px] font-semibold text-cyan-200"
                            : release.paid
                            ? "inline-flex items-center rounded-full border border-emerald-400/25 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-semibold text-emerald-200"
                            : "inline-flex items-center rounded-full border border-amber-400/25 bg-amber-500/10 px-2 py-0.5 text-[11px] font-semibold text-amber-200"
                        }
                      >
                        {release.paymentLabel ?? (release.paid ? "Оплачен" : "Не оплачен")}
                      </span>
                      {release.priority ? (
                        <span className="inline-flex items-center rounded-full border border-emerald-400/25 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-semibold text-emerald-200">
                          Приоритетный
                        </span>
                      ) : null}
                      {release.partnerBrand ? (
                        <span className="inline-flex items-center rounded-full border border-fuchsia-300/30 bg-fuchsia-500/15 px-2 py-0.5 text-[11px] font-semibold text-fuchsia-100">
                          Партнёр · {release.partnerBrand} · в приоритете
                        </span>
                      ) : null}
                      {release.deletionStatus === "requested" ? (
                        <span className="inline-flex items-center rounded-full border border-violet-300/30 bg-violet-500/15 px-2 py-0.5 text-[11px] font-semibold text-violet-100">
                          Запрошено удаление
                        </span>
                      ) : null}
                      {release.hidden ? (
                        <span className="inline-flex items-center rounded-full border border-white/15 bg-white/[0.06] px-2 py-0.5 text-[11px] font-semibold text-white/70">
                          Скрыт
                        </span>
                      ) : null}
                      {canReject && release.moderationClaim ? (
                        <span className="inline-flex items-center rounded-full border border-amber-400/30 bg-amber-500/10 px-2 py-0.5 text-[11px] font-semibold text-amber-100">
                          В работе: {release.moderationClaim.adminName ?? "модератор"}
                          {release.moderationClaim.claimedAt ? `, ${release.moderationClaim.claimedAt}` : ""}
                        </span>
                      ) : null}
                      {release.resubmission ? (
                        <span className="inline-flex items-center rounded-full border border-sky-400/25 bg-sky-500/10 px-2 py-0.5 text-[11px] font-semibold text-sky-200">
                          Повторная модерация
                          {release.resubmission.changeAreas?.length
                            ? ` · ${formatReleaseChangeAreas(release.resubmission.changeAreas)}`
                            : ""}
                        </span>
                      ) : null}
                      {release.resubmission?.unmarkedAreas?.length ? (
                        <span className="inline-flex items-center rounded-full border border-amber-400/30 bg-amber-500/10 px-2 py-0.5 text-[11px] font-semibold text-amber-200">
                          Не отмечено: {formatReleaseChangeAreas(release.resubmission.unmarkedAreas)}
                        </span>
                      ) : null}
                    </div>
                    {release.gut ? (
                      <p className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-[14px]">
                        <span className="break-words font-mono font-medium text-white">{release.gut.codes}</span>
                        <span className={release.gut.free || (release.gut.freeAt && daysLeft(release.gut.freeAt, Date.now()) <= 7) ? "text-amber-200" : "text-white/60"}>{gutTerm(release.gut)}</span>
                      </p>
                    ) : null}
                    {release.owner ? (
                      <p className="mt-2 truncate text-[13px] text-white/60">
                        Отправил:{" "}
                        <AdminUserLink
                          userId={release.owner.id}
                          className="font-medium text-white/90 underline-offset-2 hover:text-indigo-300 hover:underline"
                        >
                          {release.owner.name || "Без имени"}
                        </AdminUserLink>{" "}
                        <span className="text-white/45">{release.owner.email}</span>
                      </p>
                    ) : null}
                    <p className="mt-1 text-[12px] text-white/50">
                      {[
                        release.createdAt ? `Создан: ${release.createdAt}` : null,
                        `Отправлен: ${release.submittedAt ?? "—"}`,
                        release.approvedAt ? `Принят: ${release.approvedAt}` : null,
                        release.rejectedAt ? `Отклонён: ${release.rejectedAt}` : null
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                      <span className="text-white/35"> (МСК)</span>
                    </p>
                    <div className="mt-3 grid grid-cols-2 gap-2 text-[12.5px] text-white/65 sm:grid-cols-4">
                      <p>Артист: <span className="text-white/85">{release.artists || "—"}</span></p>
                      <p>UPC: <span className="text-white/85">{release.upc || "—"}</span></p>
                      <p>Жанр: <span className="text-white/85">{release.genre}</span></p>
                      <p>Дата выхода: <span className="text-white/85">{release.releaseDate}</span></p>
                      <p className="sm:col-span-2">
                        Площадки: <span className="text-white/85">{release.platformsLabel ?? release.platformsCount}</span>
                        {release.platformsExcluded ? <span className="text-amber-200">, без: {release.platformsExcluded}</span> : null}
                      </p>
                      <p className="sm:col-span-2">
                        Страны: <span className={release.territories === "Все страны" ? "text-white/85" : "text-amber-200"}>{release.territories}</span>
                      </p>
                      {release.newArtists ? (
                        <p className="col-span-2">Новый артист: <span className="font-medium text-amber-200">{release.newArtists}, создать карточку</span></p>
                      ) : null}
                      {release.coverAi ? <p>Обложка: <span className="text-amber-200">сделана с ИИ</span></p> : null}
                    </div>
                    {release.status === "rejected" ? (
                      <div className="mt-3 rounded-lg border border-rose-400/25 bg-rose-500/10 px-3 py-2 text-[13px] text-rose-100">
                        <p className="font-medium">Релиз отклонён</p>
                        <p className="mt-1">
                          Причина: {release.rejectionReason || release.moderationComment || "Не указана"}
                        </p>
                      </div>
                    ) : null}
                    {release.status === "pending_verification" ? (
                      <div className="mt-3 rounded-lg border border-cyan-300/20 bg-cyan-500/10 px-3 py-2 text-[13px] text-cyan-100">
                        Релиз будет доступен для модерации после подтверждения верификации пользователя.
                      </div>
                    ) : null}
                    {release.deletionStatus === "requested" ? (
                      <div className="mt-3 rounded-lg border border-violet-300/20 bg-violet-500/10 px-3 py-2 text-[13px] text-violet-100">
                        <p>Пользователь запросил удаление релиза с площадок. Срок выполнения: до 72 часов.</p>
                        <p className="mt-1 text-violet-50">
                          Комментарий: {release.deletionComment || "Не указан"}
                        </p>
                      </div>
                    ) : null}
                    {release.resubmission?.sourceReleaseId ? (
                      <div className="mt-3 rounded-lg border border-sky-300/20 bg-sky-500/10 px-3 py-2 text-[13px] text-sky-100">
                        Повторная отправка ранее оплаченного релиза{" "}
                        <Link
                          href={`/admin/releases/${release.resubmission.sourceReleaseId}`}
                          className="underline-offset-2 hover:underline"
                        >
                          «{release.resubmission.sourceReleaseTitle || "исходный релиз"}»
                        </Link>
                        .
                      </div>
                    ) : null}
                    {release.hidden ? (
                      <div className="mt-3 rounded-lg border border-white/[0.12] bg-white/[0.04] px-3 py-2 text-[13px] text-white/70">
                        <p>Релиз скрыт: его нет в рабочих очередях и в кабинете пользователя. Восстановление вернёт его в прежний статус без потери данных.</p>
                        <p className="mt-1 text-white/82">
                          Комментарий: {release.deletionComment || "Не указан"}
                        </p>
                      </div>
                    ) : null}
                  </div>
                  <div className="ml-auto flex flex-col gap-2">
                    <Link
                      href={`/admin/releases/${release.id}`}
                      className="inline-flex h-10 items-center justify-center gap-1 rounded-lg border border-indigo-300/30 bg-indigo-500/15 px-3 text-[13px] font-semibold text-indigo-100 transition hover:bg-indigo-500/25"
                    >
                      Открыть
                    </Link>
                    {canReject ? (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          void toggleModerationClaim(release, !release.moderationClaim);
                        }}
                        title={
                          release.moderationClaim
                            ? "Снять отметку: артист снова сможет изменить или отозвать релиз"
                            : "Артист не сможет изменить или отозвать релиз до вашего решения"
                        }
                        className="inline-flex h-10 items-center justify-center gap-1 rounded-lg border border-amber-400/40 bg-amber-500/15 px-3 text-[13px] font-semibold text-amber-100 transition hover:bg-amber-500/25 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        {release.moderationClaim ? "Вернуть в очередь" : "Взять в работу"}
                      </button>
                    ) : null}
                    <button
                      type="button"
                      disabled={!canApprove || isBusy}
                      onClick={() => {
                        setApproveModal({
                          open: true,
                          release,
                          upc: release.upc || "",
                          zvonkoUrl: "",
                          keepCodes: Boolean(release.resubmission?.sourceReleaseId),
                          error: null
                        });
                      }}
                      className="inline-flex h-10 items-center justify-center gap-1 rounded-lg bg-emerald-500/90 px-3 text-[13px] font-semibold text-black transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <Check className="h-4 w-4" />
                      Принять
                    </button>
                    <button
                      type="button"
                      disabled={!canReject || isBusy}
                      onClick={() => {
                        setRejectModal({ open: true, release, reason: "", error: null });
                      }}
                      className="inline-flex h-10 items-center justify-center gap-1 rounded-lg bg-rose-500/90 px-3 text-[13px] font-semibold text-black transition hover:bg-rose-400 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <X className="h-4 w-4" />
                      Отклонить
                    </button>
                    {release.deletionStatus === "requested" ? (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          void submitDeletionRequestAction(release, "approve");
                        }}
                        className="inline-flex h-10 items-center justify-center gap-1 rounded-lg border border-violet-300/35 bg-violet-500/20 px-3 text-[13px] font-semibold text-violet-50 transition hover:bg-violet-500/30 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <Check className="h-4 w-4" />
                        Подтвердить удаление
                      </button>
                    ) : null}
                    {release.deletionStatus === "requested" || release.deletionStatus === "deleted" ? (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          void submitDeletionRequestAction(release, "restore");
                        }}
                        className="inline-flex h-10 items-center justify-center gap-1 rounded-lg border border-white/[0.14] bg-white/[0.04] px-3 text-[13px] font-semibold text-white transition hover:bg-white/[0.08] disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        Восстановить релиз
                      </button>
                    ) : null}
                    {!hasDeletionWorkflow ? (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          setDeleteModal({ open: true, release, error: null });
                        }}
                        className="inline-flex h-10 items-center justify-center gap-1 rounded-lg border border-white/[0.14] bg-white/[0.04] px-3 text-[13px] font-semibold text-white transition hover:bg-white/[0.08] disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <Trash2 className="h-4 w-4" />
                        Удалить
                      </button>
                    ) : null}
                    <ReleaseCoverUploadButton
                      releaseId={release.id}
                      label={release.coverUrl ? "Заменить обложку" : "Загрузить обложку"}
                      onUploaded={(payload) => handleCoverUploaded(release.id, payload)}
                      className="mt-1"
                    />
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {rejectModal.open && rejectModal.release ? (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-xl rounded-2xl border border-white/[0.1] bg-[#14151d] p-5">
            <h2 className="text-[19px] font-semibold text-white">Отклонить релиз</h2>
            <p className="mt-1 text-[13px] text-white/60">
              Причина обязательна. Релиз перейдёт в «Требуются изменения».
            </p>
            <textarea
              value={rejectModal.reason}
              onChange={(event) =>
                setRejectModal((prev) => ({ ...prev, reason: event.target.value, error: null }))
              }
              rows={4}
              className="mt-3 w-full resize-none rounded-xl border border-white/[0.12] bg-black/25 px-3 py-2 text-[14px] text-white outline-none focus:border-[#7b61ff]/60"
              placeholder="Причина отклонения"
            />
            <ReturnGutCheck releaseId={rejectModal.release.id} answer={gutAnswer} onAnswer={setGutAnswer} />
            {rejectModal.error ? (
              <p className="mt-2 text-[12.5px] text-rose-300">{rejectModal.error}</p>
            ) : null}
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectModal({ open: false, release: null, reason: "", error: null })}
                className="rounded-lg border border-white/[0.12] px-3 py-2 text-[13px] text-white/80"
              >
                Отмена
              </button>
              <button
                type="button"
                onClick={() => {
                  void submitReject();
                }}
                disabled={busyId === rejectModal.release.id}
                className="rounded-lg bg-rose-500 px-3 py-2 text-[13px] font-semibold text-black disabled:opacity-40"
              >
                Подтвердить отклонение
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {approveModal.open && approveModal.release ? (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4 backdrop-blur-sm">
          <div className="max-h-[calc(100vh-2rem)] w-full max-w-xl overflow-y-auto rounded-2xl border border-white/[0.1] bg-[#14151d] p-5">
            <h2 className="text-[19px] font-semibold text-white">
              {approveModal.keepCodes ? "Принять правку" : "Принять релиз"}
            </h2>
            {approveModal.keepCodes ? (
              <>
                <p className="mt-1 text-[13px] text-white/60">
                  Это правка уже принятого релиза. Изменения перенесутся в оригинал, а UPC, ISRC и ссылка на Звонко
                  останутся прежними.
                </p>
                <button
                  type="button"
                  onClick={() => setApproveModal((prev) => ({ ...prev, keepCodes: false, error: null }))}
                  className="mt-3 text-[13px] text-white/55 underline decoration-white/25 underline-offset-4 transition hover:text-white/80"
                >
                  Указать другие коды
                </button>
              </>
            ) : (
            <>
            <p className="mt-1 text-[13px] text-white/60">
              Для принятия обязательно укажите UPC (12-14 цифр).
            </p>
            <input
              value={approveModal.upc}
              onChange={(event) =>
                setApproveModal((prev) => ({ ...prev, upc: event.target.value, error: null }))
              }
              className="mt-3 h-11 w-full rounded-xl border border-white/[0.12] bg-black/25 px-3 text-[14px] text-white outline-none focus:border-[#7b61ff]/60"
              placeholder="5063635661195"
            />
            <label className="mt-4 block text-[13px] text-white/70">
              Смарт-ссылка Звонко <span className="text-white/40">— необязательно</span>
            </label>
            <input
              value={approveModal.zvonkoUrl}
              onChange={(event) =>
                setApproveModal((prev) => ({ ...prev, zvonkoUrl: event.target.value, error: null }))
              }
              className="mt-1.5 h-11 w-full rounded-xl border border-white/[0.12] bg-black/25 px-3 text-[14px] text-white outline-none focus:border-[#7b61ff]/60"
              placeholder="https://zvonko.link/2D3ECB6"
            />
            <p className="mt-1.5 text-[12px] text-white/45">
              Площадки из неё попадут в смарт-ссылку артиста. Можно добавить и позже в карточке релиза.
            </p>
            <div className="mt-4 border-t border-white/[0.08] pt-4">
              <p className="mb-2 text-[13px] text-white/70">
                ISRC треков <span className="text-white/40">— из Звонко; можно оставить пустым и дописать позже</span>
              </p>
              {approveIsrcs.error ? (
                <p className="text-[12.5px] text-rose-300">{approveIsrcs.error}</p>
              ) : approveIsrcs.tracks ? (
                <TrackIsrcFields
                  tracks={approveIsrcs.tracks}
                  values={approveIsrcs.values}
                  onChange={approveIsrcs.setValues}
                />
              ) : (
                <p className="flex items-center gap-2 text-[12.5px] text-white/50">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" /> Загружаем треки…
                </p>
              )}
            </div>
            </>
            )}
            {approveModal.error ? (
              <p className="mt-2 text-[12.5px] text-rose-300">{approveModal.error}</p>
            ) : null}
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setApproveModal({ open: false, release: null, upc: "", zvonkoUrl: "", keepCodes: false, error: null })}
                className="rounded-lg border border-white/[0.12] px-3 py-2 text-[13px] text-white/80"
              >
                Отмена
              </button>
              <button
                type="button"
                onClick={() => {
                  void submitApprove();
                }}
                disabled={busyId === approveModal.release.id}
                className="rounded-lg bg-emerald-500 px-3 py-2 text-[13px] font-semibold text-black disabled:opacity-40"
              >
                {approveModal.keepCodes ? "Принять" : "Подтвердить принятие"}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {deleteModal.open && deleteModal.release ? (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-white/[0.1] bg-[#14151d] p-5">
            <h2 className="text-[19px] font-semibold text-white">Удалить релиз безвозвратно?</h2>
            <p className="mt-2 text-[13px] text-white/60">
              Релиз и связанные сущности будут удалены из базы данных.
            </p>
            {deleteModal.error ? (
              <p className="mt-2 text-[12.5px] text-rose-300">{deleteModal.error}</p>
            ) : null}
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteModal({ open: false, release: null, error: null })}
                className="rounded-lg border border-white/[0.12] px-3 py-2 text-[13px] text-white/80"
              >
                Отмена
              </button>
              <button
                type="button"
                onClick={() => {
                  void submitDelete();
                }}
                disabled={busyId === deleteModal.release.id}
                className="rounded-lg bg-rose-500 px-3 py-2 text-[13px] font-semibold text-black disabled:opacity-40"
              >
                Удалить
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {toast ? (
        <div className="fixed bottom-5 right-5 z-50 rounded-xl border border-emerald-400/25 bg-emerald-500/10 px-4 py-3 text-[13px] text-emerald-100">
          {toast}
        </div>
      ) : null}
    </div>
  );
}
