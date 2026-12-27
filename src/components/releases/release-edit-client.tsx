"use client";

import * as React from "react";
import Link from "next/link";

import type {
  CancelModerationFailureResponse,
  CancelModerationRequest,
  CancelModerationSuccessResponse
} from "@/lib/api/contracts";
import { ReleaseWizard } from "@/components/release-wizard/release-wizard";
import { QuickReleaseDialog } from "@/components/releases/quick-release-dialog";
import { buildReleaseSubmissionData } from "@/components/release-wizard/release-submission";
import { normalizeWizardSeed } from "@/components/release-wizard/wizard-context";
import type { CabinetRelease } from "@/lib/cabinet-types";
import { fillCodesFromOriginal } from "@/lib/release-codes";
import { mapCabinetReleaseToWizardSeed, restoreStrippedCopySeed } from "@/lib/map-cabinet-to-wizard-seed";
import { canEditRelease } from "@/lib/release-policy";
import { shouldResubmitEditedRelease } from "@/lib/release-wizard-mode";
import { ReleaseChangesNotice } from "@/components/dashboard/release-changes-notice";

export function ReleaseEditClient({
  release,
  copySource = null,
  initialStep,
  quick = false,
  addVideoShot = false
}: {
  /** Opened from a chat or a project: «Быстрый выпуск» shows over the wizard. */
  quick?: boolean;
  /** «＋ Видеошот» on a released track: the copy opens on the tracks step with the reason filled in. */
  addVideoShot?: boolean;
  release: CabinetRelease;
  /** After «Быстрый выпуск» the draft opens on the review step, ready to pay and send. */
  initialStep?: "review";
  /** Approved release this saved draft is an edited copy of. */
  copySource?: CabinetRelease | null;
}) {
  const [cancelledModeration, setCancelledModeration] = React.useState(false);
  const [quickOpen, setQuickOpen] = React.useState(quick && release.status === "draft");
  const [cancellingModeration, setCancellingModeration] = React.useState(false);
  const [cancelError, setCancelError] = React.useState<string | null>(null);

  const effectiveStatus =
    cancelledModeration && release.status === "moderation"
      ? "changes_required"
      : release.status;
  const isDraftRelease = effectiveStatus === "draft";
  const willResubmitToModeration = shouldResubmitEditedRelease(effectiveStatus);
  const showModerationContext =
    effectiveStatus === "changes_required" || effectiveStatus === "rejected";

  const editPermission = React.useMemo(
    () =>
      cancelledModeration
        ? { allowed: true }
        : canEditRelease({
            status: release.status,
            // Only a moderator's «Взять в работу» locks it: until then the artist may withdraw it.
            claimedByModerator: release.moderationClaimed,
            awaitingPayment: !release.paid
          }),
    [cancelledModeration, release.moderationClaimed, release.paid, release.status]
  );
  const createsModerationCopy = Boolean(editPermission.createsModerationCopy);
  const submissionMode = createsModerationCopy ? "new" : "edit";
  const seed = React.useMemo(() => {
    const own = mapCabinetReleaseToWizardSeed(release);
    const original = copySource ? mapCabinetReleaseToWizardSeed(copySource) : null;
    const mapped = original ? fillCodesFromOriginal(isDraftRelease ? restoreStrippedCopySeed(own, original) : own, original) : own;
    // Every edit of an approved release starts by asking what the artist wants to change.
    if (!createsModerationCopy) {
      // «＋ Видеошот» on a copy already in drafts: its reason gains the video shot too.
      if (!addVideoShot || !mapped.changeRequest) return mapped;
      const { areas, comment } = mapped.changeRequest;
      const trimmed = comment.trim();
      return {
        ...mapped,
        changeRequest: {
          areas: areas.includes("tracks") ? areas : [...areas, "tracks" as const],
          comment: /видеошот/iu.test(trimmed) ? comment : trimmed ? `${trimmed.replace(/[.\s]+$/u, "")}. Добавляю видеошот` : "Добавляю видеошот"
        }
      };
    }
    return {
      ...mapped,
      changeRequest: addVideoShot
        ? { areas: ["tracks" as const], comment: "Добавляю видеошот" }
        : { areas: [], comment: "" }
    };
  }, [addVideoShot, copySource, createsModerationCopy, isDraftRelease, release]);
  // The published version the copy is compared with on the review step.
  const copyOriginal = React.useMemo(() => {
    const original = createsModerationCopy ? release : copySource;
    return original ? buildReleaseSubmissionData(normalizeWizardSeed(mapCabinetReleaseToWizardSeed(original))) : null;
  }, [copySource, createsModerationCopy, release]);

  const cancelModeration = React.useCallback(async () => {
    setCancellingModeration(true);
    setCancelError(null);

    try {
      const payload: CancelModerationRequest = {
        releaseId: release.id,
        currentStatus: release.status,
        moderationStarted: release.moderationStarted
      };

      const response = await fetch("/api/releases/moderation/cancel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });

      if (!response.ok) {
        const parsed = (await response.json().catch(() => null)) as
          | CancelModerationFailureResponse
          | { error?: string }
          | null;

        if (parsed && "errors" in parsed && Array.isArray(parsed.errors)) {
          setCancelError(parsed.errors[0]?.message ?? "Не удалось отменить модерацию.");
        } else {
          const fallbackMessage =
            parsed && "error" in parsed ? parsed.error : undefined;
          setCancelError(fallbackMessage ?? "Не удалось отменить модерацию.");
        }
        return;
      }

      const parsed = (await response.json()) as CancelModerationSuccessResponse;
      if (parsed.ok) {
        setCancelledModeration(true);
        window.dispatchEvent(new CustomEvent("dashboard:release-counts-refresh"));
      }
    } catch {
      setCancelError("Сервис модерации временно недоступен. Повторите позже.");
    } finally {
      setCancellingModeration(false);
    }
  }, [release.id, release.moderationStarted, release.status]);

  if (!editPermission.allowed) {
    return (
      <div className="pb-12 space-y-3">
        <div className="mx-auto mb-6 w-full max-w-[960px] rounded-2xl border border-rose-500/25 bg-rose-500/[0.08] px-4 py-3 text-[12.5px] leading-relaxed text-rose-100/95">
          <p>
            {editPermission.message ??
              "Редактирование релиза сейчас недоступно. Дождитесь завершения модерации."}
          </p>
          {editPermission.requiresCancellation ? (
            <p className="mt-2 text-rose-100/75">
              По памятке сначала отмените заявку в разделе{" "}
              <Link href="/dashboard/moderation" className="font-semibold underline-offset-2 hover:underline">
                Модерация
              </Link>
              , затем внесите правки.
            </p>
          ) : (
            <p className="mt-2 text-rose-100/75">
              После решения модератора релиз появится в разделе{" "}
              <Link href="/dashboard/changes-required" className="font-semibold underline-offset-2 hover:underline">
                Требуются изменения
              </Link>{" "}
              или в общем списке релизов.
            </p>
          )}
        </div>

        {editPermission.requiresCancellation ? (
          <div className="rounded-xl border border-white/[0.1] bg-white/[0.05] px-4 py-3 text-[12.5px] text-white/85">
            <p>
              Заявка ещё не взята модератором. Нажмите кнопку ниже, чтобы отменить модерацию и перейти к исправлениям.
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  void cancelModeration();
                }}
                disabled={cancellingModeration}
                className="rounded-lg bg-[#7b61ff] px-3 py-1.5 text-[12px] font-medium text-white transition hover:bg-[#8b74ff] disabled:cursor-not-allowed disabled:opacity-70"
              >
                {cancellingModeration ? "Отменяем..." : "Отменить модерацию и редактировать"}
              </button>
              {cancelError ? <span className="text-rose-300">{cancelError}</span> : null}
            </div>
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div className="pb-12">
      {showModerationContext ? (
        <div className="mx-auto mb-6 w-full max-w-[960px]">
          <ReleaseChangesNotice
            status={effectiveStatus === "rejected" ? "rejected" : "changes_required"}
            reason={release.rejectionReason || "Причина не указана модератором."}
            remarks={release.moderationRemarks ?? []}
            returnedAt={release.moderationReturnedAt}
            withdrawn={Boolean(release.moderationWithdrawn)}
          />
          {willResubmitToModeration ? (
            <p className="mt-2 text-[13px] leading-relaxed text-white/60">
              После правок релиз снова уйдёт на модерацию.
            </p>
          ) : null}
        </div>
      ) : !isDraftRelease && willResubmitToModeration ? (
        <div className="mx-auto mb-6 w-full max-w-[960px] rounded-2xl border border-white/[0.1] bg-white/[0.05] px-4 py-3 text-[12.5px] leading-relaxed text-white/85">
          <p>
            После редактирования релиз будет повторно отправлен на модерацию. Пока проверка не
            завершена, итоговые изменения в каталоге считаются черновыми.
          </p>
        </div>
      ) : createsModerationCopy ? (
        <div className="mx-auto mb-6 w-full max-w-[960px] rounded-2xl border border-sky-500/20 bg-sky-500/[0.06] px-4 py-3 text-[12.5px] leading-relaxed text-sky-100/90">
          <p>
            Вы редактируете принятый релиз. Опубликованная версия останется на площадках, пока
            модератор не примет изменения. Повторная оплата не нужна.
          </p>
        </div>
      ) : null}

      <ReleaseWizard
        key={`release-wizard-edit-${release.id}`}
        seed={seed}
        submissionMode={submissionMode}
        pageTitle={isDraftRelease || createsModerationCopy ? "Новый релиз" : "Редактирование релиза"}
        sourceReleaseId={submissionMode === "edit" ? release.id : undefined}
        copyOfReleaseId={createsModerationCopy ? release.id : undefined}
        copyOriginal={copyOriginal}
        currentStatus={submissionMode === "edit" ? effectiveStatus : undefined}
        moderationStarted={cancelledModeration ? false : release.moderationStarted}
        unpaidResubmit={submissionMode === "edit" && !release.paid}
        initialStep={addVideoShot && (isDraftRelease || createsModerationCopy) ? "tracks" : isDraftRelease ? initialStep : undefined}
      />
      {quickOpen ? <QuickReleaseDialog releaseId={release.id} onClose={() => setQuickOpen(false)} /> : null}
    </div>
  );
}
