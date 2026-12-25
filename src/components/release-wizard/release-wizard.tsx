"use client";

import * as React from "react";
import { motion, AnimatePresence } from "framer-motion";
import { AlertTriangle, ArrowLeft, ArrowRight, Check, X } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";

import { needsSubgenre } from "@/lib/genres";
import { cn } from "@/lib/utils";

import {
  WizardProvider,
  useWizard,
  type UploadedCoverRef,
  type UploadedFileRef,
  type StepId,
  type TrackFile,
  type WizardData,
  type WizardSubmissionMode
} from "./wizard-context";
import { StepIntro } from "./step-intro";
import { StepChanges, StepLyrics } from "./change-request";
import { StepNumberContext } from "./step-number";
import { PaidTwinNotice, ServerBusyNotice, ServerCheckSummary, type ServerCheckState } from "./server-check";
import { LegacyImprintNotice, useImprintAccess } from "./imprint-field";
import { StepInfo } from "./step-info";
import { StepTracks } from "./step-tracks";
import { StepExtras } from "./step-extras";
import { StepReview } from "./step-review";
import { StepUpload } from "./step-upload";
import { buildReleaseSubmissionData } from "./release-submission";
import { validateReleaseChangeRequest } from "@/lib/release-copy-changes";
import { defaultPreSaveDate, resolveVkStartDate } from "@/lib/release-presave";
import type {
  ReleaseDraftSaveRequest,
  ReleaseDraftSaveResponse,
  ReleaseSubmitFailureResponse,
  ReleaseSubmitRequest,
  ReleaseSubmitSuccessResponse
} from "@/lib/api/contracts";
import type {
  ReleaseLifecycleStatus,
  ReleaseSubmissionData,
  ReleaseValidationIssue
} from "@/lib/release-policy";
import {
  mapReleaseValidationStep,
  validateReleaseSubmission
} from "@/lib/release-policy";
import {
  resolveCopyWizardSteps,
  resolveDraftReleaseId,
  resolveReleaseSubmitMode
} from "@/lib/release-wizard-mode";
import { shouldGuardUnsavedChanges } from "@/lib/wizard-dirty";
import { readPendingSubmission, savePendingSubmission, completePendingSubmission, resolveSubmissionKey } from "@/lib/release-submission-client";
import { submitReleaseWithLatestDraft } from "@/lib/release-submit-flow";
import type { ContractStatusPayload } from "@/lib/contract-verification-shared";
import { VerificationAccessModal } from "@/components/verification/verification-access-modal";
import { uploadBrowserBlobToStorage } from "@/lib/browser-storage-upload";
import { resolveAudioContentType } from "@/lib/audio-content-type";
import { TrackUploadQueue, isPendingLocalAudioIssue } from "@/lib/track-upload-queue";
import { TrackUploadStatusContext, type TrackUploadStatus } from "./track-upload-status";

const STEPS: Array<{ id: StepId; label: string }> = [
  { id: "intro", label: "Что загружаем?" },
  { id: "info", label: "Обложка и информация о релизе" },
  { id: "persons", label: "Персоны и роли" },
  { id: "codes", label: "Коды и даты релиза" },
  { id: "stores", label: "Площадки распространения" },
  { id: "tracks", label: "Загрузка аудио" },
  { id: "extras", label: "Важная информация" },
  { id: "review", label: "Проверка" },
  { id: "upload", label: "Финал" }
];

const WIZARD_TIMELINE = [
  { key: "intro", label: "Шаг 1" },
  { key: "info", label: "Шаг 2" },
  { key: "persons", label: "Шаг 3" },
  { key: "codes", label: "Шаг 4" },
  { key: "stores", label: "Шаг 5" },
  { key: "tracks", label: "Шаг 6" },
  { key: "extras", label: "Шаг 7" },
  { key: "review", label: "Шаг 8" },
  { key: "final", label: "Финал" }
] as const;

/** Steps whose card already starts with «Шаг N» and the title. */
const STEPS_WITH_OWN_HEADING: ReadonlySet<StepId> = new Set<StepId>(["intro", "cover", "info", "persons", "codes", "stores"]);

const COPY_STEP_LABELS: Partial<Record<StepId, string>> = {
  changes: "Что вы хотите изменить?",
  cover: "Новая обложка",
  lyrics: "Текст песни"
};

function stepLabelOf(stepId: StepId): string {
  return STEPS.find((item) => item.id === stepId)?.label ?? COPY_STEP_LABELS[stepId] ?? stepId;
}

const STEP_CHROME: Record<StepId, { title: string; description: string; section: string; timelineIndex: number }> = {
  changes: {
    title: "Что вы хотите изменить?",
    description: "Отметьте, что меняете в опубликованном релизе. Дальше откроются только нужные шаги.",
    section: "Шаг 1",
    timelineIndex: 0
  },
  cover: {
    title: "Новая обложка",
    description: "Загрузите обложку, которая заменит опубликованную.",
    section: "Шаг 2",
    timelineIndex: 1
  },
  lyrics: {
    title: "Текст песни",
    description: "Добавьте или исправьте тексты треков.",
    section: "Шаг 6",
    timelineIndex: 5
  },
  intro: {
    title: "Что загружаем?",
    description: "Выберите формат релиза и проверьте базовые условия перед заполнением карточки.",
    section: "Шаг 1",
    timelineIndex: 0
  },
  info: {
    title: "Обложка и информация о релизе",
    description: "Заполните основные метаданные релиза: обложку, название, жанр, язык и лейбл.",
    section: "Шаг 2",
    timelineIndex: 1
  },
  persons: {
    title: "Персоны и роли",
    description: "Добавьте участников релиза и назначьте им роли отдельным шагом.",
    section: "Шаг 3",
    timelineIndex: 2
  },
  codes: {
    title: "Коды и даты релиза",
    description: "Укажите UPC, партнёрский код и даты релиза в отдельном экране.",
    section: "Шаг 4",
    timelineIndex: 3
  },
  stores: {
    title: "Площадки распространения",
    description: "Настройте сервисы и страны публикации до перехода к загрузке аудио.",
    section: "Шаг 5",
    timelineIndex: 4
  },
  tracks: {
    title: "Загрузка аудио",
    description: "Загрузите WAV или FLAC, проверьте превью и приведите список треков к финальному виду.",
    section: "Шаг 6",
    timelineIndex: 5
  },
  extras: {
    title: "Важная информация",
    description: "Дополнительные параметры, настройки доставки и служебные поля, влияющие на релиз.",
    section: "Шаг 7",
    timelineIndex: 6
  },
  review: {
    title: "Проверка",
    description: "Сверьте карточку релиза, список треков и статус заполнения перед отправкой на модерацию.",
    section: "Шаг 8",
    timelineIndex: 7
  },
  upload: {
    title: "Финал",
    description: "Дождитесь окончания загрузки и перехода релиза в очередь модерации.",
    section: "Финал",
    timelineIndex: 8
  }
};

function ReleaseWizardTimeline({
  items,
  activeIndex
}: {
  items: ReadonlyArray<{ key: string; label: string }>;
  activeIndex: number;
}) {
  const gaps = Math.max(items.length - 1, 1);
  const current = items[activeIndex];
  const numbered = items.filter((item) => /\d/u.test(item.label)).length;
  const position = current && /\d/u.test(current.label) ? `${current.label} из ${numbered}` : (current?.label ?? "");

  return (
    <div className="rounded-[24px] border border-white/10 bg-white/[0.03] px-4 py-3.5 sm:px-7 sm:py-5">
      {/* Phones: "Шаг 3 из 8" and a segmented bar — nine labels do not fit in one row. */}
      <div className="sm:hidden">
        <p className="text-[13px] font-semibold text-white">{position}</p>
        <div className="mt-2.5 flex gap-1">
          {items.map((item, index) => (
            <span
              key={item.key}
              className={cn(
                "h-1.5 flex-1 rounded-full transition-colors",
                index < activeIndex ? "bg-[#7b61ff]/60" : index === activeIndex ? "bg-[#7b61ff]" : "bg-white/[0.1]"
              )}
            />
          ))}
        </div>
      </div>
      <div className="relative max-sm:hidden">
        <div className="absolute left-[18px] right-[18px] top-[18px] h-px bg-white/[0.08]" />
        <div
          className="absolute left-[18px] top-[18px] h-px bg-[#7b61ff] transition-all duration-300"
          style={{ width: `calc(${Math.max(activeIndex, 0)} * ((100% - 36px) / ${gaps}))` }}
        />
        <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}>
          {items.map((item, index) => {
            const completed = index < activeIndex;
            const active = index == activeIndex;
            return (
              <div key={item.key} className="flex flex-col items-center gap-2 text-center">
                <span
                  className={cn(
                    "text-[12px] font-medium",
                    active ? "text-white" : completed ? "text-white/60" : "text-white/30"
                  )}
                >
                  {item.label}
                </span>
                <span
                  className={cn(
                    "relative z-10 grid h-4 w-4 place-items-center rounded-full border transition-colors",
                    active && "border-[#7b61ff] bg-[#7b61ff] text-[#1a130f]",
                    completed && "border-[#7b61ff]/75 bg-[#7b61ff]/22 text-[#cfc4ff]",
                    !active && !completed && "border-white/[0.12] bg-white/[0.03] text-white/30"
                  )}
                >
                  {completed ? <Check className="h-2.5 w-2.5" /> : null}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

type WizardValidatedStep = "intro" | "info" | "persons" | "codes" | "stores" | "tracks" | "extras";
type WizardErrorSection = "release_info" | "tracks" | "stores" | "pricing";
type WizardAnchorId = "info-cover" | "info-basics" | "info-persons" | "info-codes" | "info-platforms" | "info-territories" | "info-itunes" | "tracks-upload" | "tracks-list" | "extras-general" | "extras-yandex" | "extras-vk";

const VALIDATED_STEPS: WizardValidatedStep[] = ["intro", "info", "persons", "codes", "stores", "tracks", "extras"];

type StepValidationState = {
  step: WizardValidatedStep;
  issues: ReleaseValidationIssue[];
  message: string;
  anchorId: WizardAnchorId | null;
};

function formatValidationList(items: string[]) {
  if (items.length === 0) return "";
  if (items.length === 1) return items[0];
  if (items.length === 2) return `${items[0]} и ${items[1]}`;
  return `${items.slice(0, -1).join(", ")} и ${items[items.length - 1]}`;
}

// Short "fill in X" labels only fit issues where the field is empty. For any other
// problem (e.g. release date later than start date, UPC with wrong length) the
// policy message explains what is actually wrong, so show it as is.
function isMissingFieldIssue(issue: ReleaseValidationIssue) {
  return issue.code === "required";
}

function resolveValidationMessage(issue: ReleaseValidationIssue) {
  const field = issue.field;

  if (!isMissingFieldIssue(issue) && issue.message) return issue.message;

  if (field === "cover") return "загрузите обложку релиза";
  if (field === "title") return "укажите название релиза";
  if (field === "genre") return "выберите жанр";
  if (field === "metadataLanguage") return "выберите язык метаданных";
  if (field === "label") return "укажите лейбл";
  if (field === "releaseDate") return "укажите дату релиза";
  if (field === "originalReleaseDate") return "укажите дату оригинального релиза";
  if (field === "upc") return "укажите UPC";
  if (field === "platformMode" || field === "platforms") return "настройте площадки";
  if (field === "territoryMode" || field === "territoryCountries") return "настройте территории";
  if (field === "persons" || field.startsWith("persons.")) {
    return "добавьте хотя бы одну персону и присвойте ей роль";
  }
  if (field === "audioFiles") return "загрузите аудио";
  if (field === "tracks") return "добавьте хотя бы один трек";

  return issue.message || "заполните обязательное поле";
}

function resolveValidationAnchor(issue: ReleaseValidationIssue): WizardAnchorId | null {
  const field = issue.field;

  if (field === "cover") return "info-cover";
  if (field === "vkStartDate" || field === "vkStartTime" || field === "vkPreSaveDate") return "extras-vk";

  if (
    field === "title" ||
    field === "subtitle" ||
    field === "genre" ||
    field === "subgenre" ||
    field === "metadataLanguage" ||
    field === "label"
  ) {
    return "info-basics";
  }

  if (field === "persons" || field.startsWith("persons.")) return "info-persons";
  if (field === "upc" || field === "releaseDate" || field === "originalReleaseDate") return "info-codes";
  if (field === "platformMode" || field === "platforms") return "info-platforms";
  if (field === "territoryMode" || field === "territoryCountries") return "info-territories";
  if (field === "itunes") return "info-itunes";
  if (field === "audioFiles") return "tracks-upload";
  if (field === "tracks") return "tracks-list";

  return null;
}

function mapIssueToWizardStep(issue: ReleaseValidationIssue): WizardValidatedStep | null {
  if (issue.field === "itunes") return "extras";
  if (issue.field === "yandexPreReleaseDate") return "extras";
  if (issue.field === "vkStartDate" || issue.field === "vkStartTime" || issue.field === "vkPreSaveDate") return "extras";
  if (issue.field === "releaseKind" && issue.code === "invalid") {
    return "tracks";
  }
  if (issue.field === "persons" || issue.field.startsWith("persons.")) return "persons";
  if (
    issue.field === "upc" ||
    issue.field === "partnerCode" ||
    issue.field === "releaseDate" ||
    issue.field === "startDate" ||
    issue.field === "preorderDate" ||
    issue.field === "rightsYear" ||
    issue.field === "originalReleaseDate"
  ) {
    return "codes";
  }
  if (
    issue.field === "platformMode" ||
    issue.field === "platforms" ||
    issue.field === "territoryMode" ||
    issue.field === "territoryCountries"
  ) {
    return "stores";
  }

  const section = mapReleaseValidationStep(issue.field);
  if (section === "tracks") return "tracks";
  if (section === "stores") return "stores";
  if (section === "release_info") return "info";
  return null;
}

function groupIssuesByStep(
  issues: ReleaseValidationIssue[]
): Record<WizardValidatedStep, string[]> {
  const grouped: Record<WizardValidatedStep, string[]> = {
    intro: [],
    info: [],
    persons: [],
    codes: [],
    stores: [],
    tracks: [],
    extras: []
  };

  for (const issue of issues) {
    const stepId = mapIssueToWizardStep(issue);
    if (!stepId) continue;
    if (!grouped[stepId].includes(issue.message)) {
      grouped[stepId].push(issue.message);
    }
  }

  return grouped;
}

function groupMessagesBySection(
  issues: ReleaseValidationIssue[]
): Record<WizardErrorSection, string[]> {
  const grouped: Record<WizardErrorSection, string[]> = {
    release_info: [],
    tracks: [],
    stores: [],
    pricing: []
  };

  for (const issue of issues) {
    const section = mapReleaseValidationStep(issue.field);
    if (!grouped[section].includes(issue.message)) {
      grouped[section].push(issue.message);
    }
  }

  return grouped;
}

function hasDraftContent(data: WizardData): boolean {
  return Boolean(
    data.cover ||
      data.title.trim() ||
      data.subtitle.trim() ||
      data.language.trim() ||
      data.genre.trim() ||
      data.subgenre.trim() ||
      data.type ||
      data.releaseKind ||
      data.upc.trim() ||
      data.partnerCode.trim() ||
      data.preorderDate.trim() ||
      data.startDate.trim() ||
      data.releaseDate.trim() ||
      data.territoryMode !== "all" ||
      data.territoryCountries.length > 0 ||
      data.platformMode !== "all" ||
      data.platforms.length > 0 ||
      data.itunes?.available ||
      data.tracks.length > 0 ||
      data.persons.length > 0 ||
      data.realTimeDelivery ||
      data.yandexPreReleaseDate.trim() ||
      data.vkStartDate.trim() ||
      data.vkPreSave ||
      data.moderatorComment.trim() ||
      data.priorityRelease
  );
}

type SubmitPhase = "idle" | "saving" | "uploading" | "submitting";

function sanitizeFileName(name: string): string {
  return name
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/gu, "_")
    .replace(/_+/gu, "_")
    .slice(0, 120) || "file.bin";
}

function dataUrlToBlob(dataUrl: string): Blob {
  const commaIndex = dataUrl.indexOf(",");
  if (commaIndex < 0) {
    throw new Error("Некорректный формат data URL.");
  }
  const meta = dataUrl.slice(0, commaIndex);
  const base64Data = dataUrl.slice(commaIndex + 1);
  const mimeMatch = /^data:([^;]+);base64$/u.exec(meta);
  const mimeType = mimeMatch?.[1] ?? "application/octet-stream";
  const binary = window.atob(base64Data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

function toAbsoluteStorageUrl(rawUrl: string): string {
  const normalized = rawUrl.trim();
  if (/^https?:\/\//iu.test(normalized)) {
    return normalized;
  }

  if (typeof window !== "undefined") {
    return new URL(normalized, window.location.origin).toString();
  }

  return normalized;
}

function buildObjectReadUrlFromKey(key: string): string {
  const encoded = key
    .split("/")
    .filter(Boolean)
    .map((segment) => encodeURIComponent(segment))
    .join("/");
  return `/api/uploads/object/${encoded}`;
}

async function uploadBlobToStorage(params: {
  fileName: string;
  contentType: string;
  blob: Blob;
  kind: "audio" | "cover";
  onProgress?: (loaded: number, total: number) => void;
}): Promise<UploadedFileRef> {
  const uploaded = await uploadBrowserBlobToStorage({
    fileName: sanitizeFileName(params.fileName),
    contentType: params.contentType,
    kind: params.kind,
    blob: params.blob,
    onProgress: params.onProgress
  });

  const readUrl = buildObjectReadUrlFromKey(uploaded.key);
  const cleanUrl = toAbsoluteStorageUrl(readUrl);
  console.log("[cover-upload-success]", {
    bucket: uploaded.bucket ?? null,
    key: uploaded.key,
    publicUrl: cleanUrl
  });
  return {
    storageKey: uploaded.key,
    url: cleanUrl,
    fileName: params.fileName,
    contentType: params.contentType,
    sizeBytes: params.blob.size
  };
}

async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  mapper: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  if (items.length === 0) return [];

  const results = new Array<R>(items.length);
  let nextIndex = 0;

  const worker = async () => {
    while (true) {
      const currentIndex = nextIndex;
      nextIndex += 1;
      if (currentIndex >= items.length) return;
      results[currentIndex] = await mapper(items[currentIndex], currentIndex);
    }
  };

  const workers = Array.from(
    { length: Math.max(1, Math.min(concurrency, items.length)) },
    () => worker()
  );
  await Promise.all(workers);
  return results;
}

export function ReleaseWizard({
  seed,
  submissionMode = "new",
  pageTitle,
  sourceReleaseId,
  copyOfReleaseId,
  copyOriginal,
  currentStatus,
  moderationStarted,
  unpaidResubmit,
  initialStep
}: {
  /** «Быстрый выпуск» fills the draft and opens the wizard on its last step: check and pay. */
  initialStep?: "review" | "tracks";
  seed?: Partial<WizardData>;
  submissionMode?: WizardSubmissionMode;
  pageTitle?: string;
  sourceReleaseId?: string;
  /** New-mode wizard editing a copy of this approved release. */
  copyOfReleaseId?: string;
  /** Published version an edited copy is compared with on the review step. */
  copyOriginal?: ReleaseSubmissionData | null;
  currentStatus?: ReleaseLifecycleStatus;
  moderationStarted?: boolean;
  /** An unpaid release taken back to a draft: it may still go out as the free single or for a bonus. */
  unpaidResubmit?: boolean;
}) {
  return (
    <WizardProvider seed={seed} submissionMode={submissionMode} initialStep={initialStep}>
      <WizardInner
        pageTitle={pageTitle ?? (submissionMode === "edit" ? "Редактирование релиза" : "Новый релиз")}
        sourceReleaseId={sourceReleaseId}
        copyOfReleaseId={copyOfReleaseId}
        copyOriginal={copyOriginal}
        currentStatus={currentStatus}
        moderationStarted={moderationStarted}
        unpaidResubmit={unpaidResubmit}
      />
    </WizardProvider>
  );
}

function WizardInner({
  pageTitle,
  sourceReleaseId,
  copyOfReleaseId,
  copyOriginal,
  currentStatus,
  moderationStarted,
  unpaidResubmit = false
}: {
  pageTitle: string;
  sourceReleaseId?: string;
  copyOfReleaseId?: string;
  copyOriginal?: ReleaseSubmissionData | null;
  currentStatus?: ReleaseLifecycleStatus;
  moderationStarted?: boolean;
  unpaidResubmit?: boolean;
}) {
  const router = useRouter();
  const imprintAccess = useImprintAccess();
  const pathname = usePathname();
  const { step, setStep, set, updateTracks, data, submissionMode } = useWizard();
  const [canMeasureStoredAudio, setCanMeasureStoredAudio] = React.useState(false);
  React.useEffect(() => setCanMeasureStoredAudio(true), []);
  // Pre-save dates follow their start date: when it changes, they go back to 7 days before it.
  const vkStartDate = resolveVkStartDate(data);
  const previousStartDatesRef = React.useRef({ common: data.startDate, vk: vkStartDate });
  React.useEffect(() => {
    const previous = previousStartDatesRef.current;
    previousStartDatesRef.current = { common: data.startDate, vk: vkStartDate };
    // A cleared start date keeps the last pre-save date instead of switching pre-save off.
    const yandexDefault = defaultPreSaveDate(data.startDate);
    if (previous.common !== data.startDate && data.yandexPreReleaseDate && yandexDefault) {
      set("yandexPreReleaseDate", yandexDefault);
    }
    const vkDefault = defaultPreSaveDate(vkStartDate);
    if (previous.vk !== vkStartDate && data.vkPreSave && vkDefault) {
      set("vkPreSaveDate", vkDefault);
    }
  }, [data.startDate, data.vkPreSave, data.yandexPreReleaseDate, set, vkStartDate]);
  // An edited copy of an approved release walks only the screens for what the artist changes.
  const copyAreas = data.changeRequest?.areas;
  const steps = React.useMemo(
    () =>
      copyAreas
        ? resolveCopyWizardSteps(copyAreas, step === "upload" ? undefined : step).map((id) => ({ id, label: stepLabelOf(id) }))
        : STEPS,
    [copyAreas, step]
  );
  const idx = steps.findIndex((s) => s.id === step);
  const [submitErrors, setSubmitErrors] = React.useState<string[]>([]);
  const [submitting, setSubmitting] = React.useState(false);
  const [submitPhase, setSubmitPhase] = React.useState<SubmitPhase>("idle");
  const [useFreeRelease, setUseFreeRelease] = React.useState(false);
  const [useReferralBonus, setUseReferralBonus] = React.useState(false);
  const [, setDraftReleaseId] = React.useState<string | undefined>(
    resolveDraftReleaseId(submissionMode, sourceReleaseId)
  );
  const draftReleaseIdRef = React.useRef<string | undefined>(
    resolveDraftReleaseId(submissionMode, sourceReleaseId)
  );
  const autosaveTimerRef = React.useRef<number | null>(null);
  const submittingRef = React.useRef(false);
  const draftSavePromiseRef = React.useRef<Promise<ReleaseDraftSaveResponse> | null>(null);
  const queuedDraftSaveRef = React.useRef<{
    method: "POST" | "PATCH";
    payload: ReleaseDraftSaveRequest;
  } | null>(null);
  const [draftStatus, setDraftStatus] = React.useState<
    "idle" | "saving" | "saved" | "error"
  >("idle");
  const [hasSubmittedToModeration, setHasSubmittedToModeration] = React.useState(false);
  const [guardOpen, setGuardOpen] = React.useState(false);
  const [guardError, setGuardError] = React.useState<string | null>(null);
  const [guardSaving, setGuardSaving] = React.useState(false);
  const [stepNavError, setStepNavError] = React.useState<string | null>(null);
  const [contractModalOpen, setContractModalOpen] = React.useState(false);
  const [contractGateStatus, setContractGateStatus] = React.useState<ContractStatusPayload | null>(null);
  const [warningVisible, setWarningVisible] = React.useState(true);
  const [validationToast, setValidationToast] = React.useState<string | null>(null);
  const wizardRootRef = React.useRef<HTMLDivElement | null>(null);
  const [lastSubmitResult, setLastSubmitResult] = React.useState<ReleaseSubmitSuccessResponse | null>(null);
  const [uploadProgress, setUploadProgress] = React.useState(0);
  const [submitErrorsBySection, setSubmitErrorsBySection] = React.useState<
    Record<WizardErrorSection, string[]>
  >({
    release_info: [],
    tracks: [],
    stores: [],
    pricing: []
  });
  const [pendingNavigation, setPendingNavigation] = React.useState<
    { type: "href"; href: string } | { type: "back" } | null
  >(null);
  const saveSeqRef = React.useRef(0);
  const initialSnapshotRef = React.useRef<string>("");
  const initializedSnapshotRef = React.useRef(false);

  const updateDraftReleaseId = React.useCallback((nextReleaseId?: string) => {
    draftReleaseIdRef.current = nextReleaseId;
    setDraftReleaseId(nextReleaseId);
  }, []);

  const submissionData = React.useMemo(
    () => buildReleaseSubmissionData(data),
    [data]
  );
  // Attached-but-not-yet-uploaded audio is uploaded during submit, so it must
  // not block step navigation or the submit button.
  const validationIssues = React.useMemo(
    () =>
      validateReleaseSubmission(submissionData).filter(
        (issue) => !isPendingLocalAudioIssue(issue, data.tracks)
      ),
    [data.tracks, submissionData]
  );
  const validationMessages = React.useMemo(
    () => {
      const messages = [...new Set(validationIssues.map((issue) => issue.message))];
      const hasAuthorsIssue = validationIssues.some(
        (issue) =>
          issue.field.includes(".trackPersons") &&
          /автора музыки|автора слов/iu.test(issue.message)
      );
      if (hasAuthorsIssue) {
        return [
          "Добавьте автора музыки и автора слов для всех треков",
          ...messages
        ];
      }
      return messages;
    },
    [validationIssues]
  );
  const stepIssues = React.useMemo(
    () => groupIssuesByStep(validationIssues),
    [validationIssues]
  );
  const issuesByStep = React.useMemo(() => {
    const grouped: Partial<Record<WizardValidatedStep, ReleaseValidationIssue[]>> = {};

    for (const issue of validationIssues) {
      const stepId = mapIssueToWizardStep(issue);
      if (!stepId) continue;
      if (!grouped[stepId]) grouped[stepId] = [];
      grouped[stepId]!.push(issue);
    }

    return grouped;
  }, [validationIssues]);
  const stepIssuesWithSubmit = React.useMemo(() => {
    const grouped: Record<WizardValidatedStep, string[]> = {
      intro: [...stepIssues.intro],
      info: [...stepIssues.info],
      persons: [...stepIssues.persons],
      codes: [...stepIssues.codes],
      stores: [...stepIssues.stores],
      tracks: [...stepIssues.tracks],
      extras: [...stepIssues.extras]
    };

    const pushUnique = (stepId: WizardValidatedStep, message: string) => {
      if (!message.trim()) return;
      if (!grouped[stepId].includes(message)) {
        grouped[stepId].push(message);
      }
    };

    for (const message of submitErrorsBySection.release_info) {
      pushUnique("info", message);
    }
    for (const message of submitErrorsBySection.tracks) {
      pushUnique("tracks", message);
    }
    for (const message of submitErrorsBySection.stores) {
      pushUnique("stores", message);
    }
    for (const message of submitErrorsBySection.pricing) {
      pushUnique("extras", message);
    }

    return grouped;
  }, [stepIssues, submitErrorsBySection]);
  // Review step: the server re-checks the release before the artist sends it.
  const [serverCheck, setServerCheck] = React.useState<ServerCheckState>({ status: "idle" });
  const serverCheckRunRef = React.useRef(0);
  const runServerCheck = React.useCallback(async () => {
    const run = ++serverCheckRunRef.current;
    setServerCheck({ status: "checking" });
    // A local cover is uploaded on send; its size and format travel in coverMeta.
    const payloadData =
      typeof submissionData.cover === "string" && submissionData.cover.startsWith("data:")
        ? { ...submissionData, cover: "local-cover" }
        : submissionData;
    const pendingLocalAudioIndexes = data.tracks
      .map((track, index) => (track.localAudioFile ? index : -1))
      .filter((index) => index >= 0);
    try {
      const response = await fetch("/api/releases/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          data: payloadData,
          pendingLocalAudioIndexes,
          mode: submissionMode === "new" && !data.changeRequest ? "new" : "edit",
          releaseId: draftReleaseIdRef.current,
          copyOfReleaseId
        })
      });
      const body = await response.json().catch(() => null);
      if (run !== serverCheckRunRef.current) return;
      if (!response.ok || !body || typeof body.ok !== "boolean") {
        setServerCheck({
          status: "error",
          message: body?.error || "Не удалось проверить релиз на сервере. Отправить его всё равно можно."
        });
        return;
      }
      setServerCheck({ status: "done", result: body });
    } catch {
      if (run !== serverCheckRunRef.current) return;
      setServerCheck({ status: "error", message: "Нет связи с сервером. Проверьте интернет и попробуйте ещё раз." });
    }
  }, [copyOfReleaseId, data.changeRequest, data.tracks, submissionData, submissionMode]);
  const runServerCheckRef = React.useRef(runServerCheck);
  runServerCheckRef.current = runServerCheck;
  React.useEffect(() => {
    if (step !== "review") {
      serverCheckRunRef.current += 1;
      setServerCheck({ status: "idle" });
      return;
    }
    void runServerCheckRef.current();
  }, [step]);

  const submissionDataSnapshot = React.useMemo(
    () => JSON.stringify(submissionData),
    [submissionData]
  );

  const getCurrentStepValidation = React.useCallback((): StepValidationState | null => {
    if (step === "changes") {
      const changeRequestMessage = validateReleaseChangeRequest(data.changeRequest);
      return changeRequestMessage
        ? { step: "intro", issues: [], message: changeRequestMessage, anchorId: null }
        : null;
    }
    if (!VALIDATED_STEPS.includes(step as WizardValidatedStep)) return null;

    const currentStep = step as WizardValidatedStep;
    if (currentStep === "intro") {
      if (data.type) return null;
      return {
        step: currentStep,
        issues: [],
        message: "Выберите один формат релиза: Single, EP или Album.",
        anchorId: null
      };
    }

    const issues = [...(issuesByStep[currentStep] ?? [])];
    // Asked while filling in a release; an edited copy of an old one must not stop here.
    if (currentStep === "info" && !copyAreas && needsSubgenre(data.genre, data.subgenre)) {
      issues.push({ code: "required", field: "subgenre", message: "выберите поджанр" });
    }
    const fallbackMessages = stepIssues[currentStep] ?? [];

    if (issues.length === 0 && fallbackMessages.length === 0) return null;

    let message: string;
    if (issues.length > 0) {
      const missing = Array.from(
        new Set(issues.filter(isMissingFieldIssue).map(resolveValidationMessage))
      );
      const invalid = Array.from(
        new Set(
          issues
            .filter((issue) => !isMissingFieldIssue(issue))
            .map(resolveValidationMessage)
            .map((text) => text.trim().replace(/[.!]$/u, ""))
        )
      );
      const parts: string[] = [];
      if (missing.length > 0) {
        parts.push(`Заполните обязательные поля: ${formatValidationList(missing)}.`);
      }
      for (const text of invalid) parts.push(`${text}.`);
      message = parts.join(" ");
    } else {
      message = `Заполните обязательные поля: ${formatValidationList(fallbackMessages)}.`;
    }

    return {
      step: currentStep,
      issues,
      message,
      anchorId: issues[0] ? resolveValidationAnchor(issues[0]) : null
    };
  }, [data.changeRequest, data.type, issuesByStep, step, stepIssues, copyAreas, data.genre, data.subgenre]);

  const scrollToAnchor = React.useCallback((anchorId: WizardAnchorId | null) => {
    if (!anchorId || typeof document === "undefined") return;

    window.requestAnimationFrame(() => {
      const target = document.querySelector<HTMLElement>(`[data-wizard-anchor="${anchorId}"]`);
      if (!target) return;
      target.scrollIntoView({ behavior: "smooth", block: "center" });
    });
  }, []);

  const announceValidationFailure = React.useCallback((params: StepValidationState) => {
    setStepNavError(params.message);
    setValidationToast(params.message);
    scrollToAnchor(params.anchorId);
  }, [scrollToAnchor]);

  const isStepIndexEnabled = React.useCallback(
    (targetIndex: number): boolean => {
      if (targetIndex < 0 || targetIndex >= steps.length) return false;
      const targetId = steps[targetIndex]?.id;
      if (!targetId) return false;
      if (step === "upload") {
        return targetId === "upload";
      }
      if (targetIndex <= idx) return true;
      const currentValidation = getCurrentStepValidation();
      if (currentValidation) return false;
      return targetIndex === idx + 1;
    },
    [getCurrentStepValidation, idx, step, steps]
  );

  const goToStepIndex = React.useCallback(
    (targetIndex: number) => {
      const target = steps[targetIndex];
      if (!target) return;

      if (targetIndex <= idx || isStepIndexEnabled(targetIndex)) {
        setStepNavError(null);
        setStep(target.id);
        return;
      }

      const currentValidation = getCurrentStepValidation();
      if (currentValidation) {
        announceValidationFailure(currentValidation);
        return;
      }

      setStepNavError("Невозможно перейти на этот шаг, пока не заполнены обязательные поля.");
    },
    [announceValidationFailure, getCurrentStepValidation, idx, isStepIndexEnabled, setStep, steps]
  );

  React.useEffect(() => {
    if (initializedSnapshotRef.current) {
      return;
    }
    initialSnapshotRef.current = submissionDataSnapshot;
    initializedSnapshotRef.current = true;
  }, [submissionDataSnapshot]);

  React.useEffect(() => {
    updateDraftReleaseId(resolveDraftReleaseId(submissionMode, sourceReleaseId));
    setLastSubmitResult(null);
  }, [sourceReleaseId, submissionMode, updateDraftReleaseId]);

  React.useEffect(() => {
    submittingRef.current = submitting;
  }, [submitting]);

  const shouldGuard =
    initializedSnapshotRef.current &&
    shouldGuardUnsavedChanges({
      initialSnapshot: initialSnapshotRef.current,
      currentSnapshot: submissionDataSnapshot,
      hasSubmittedToModeration
    });

  const goNext = () => {
    const currentValidation = getCurrentStepValidation();
    if (currentValidation) {
      announceValidationFailure(currentValidation);
      return;
    }

    const nextIndex = idx + 1;
    if (nextIndex < steps.length) {
      goToStepIndex(nextIndex);
    }
  };
  React.useEffect(() => {
    if (!validationToast) return;
    const timeout = window.setTimeout(() => setValidationToast(null), 4200);
    return () => window.clearTimeout(timeout);
  }, [validationToast]);

  const goPrev = () => {
    if (idx > 0) {
      setStepNavError(null);
      setStep(steps[idx - 1].id);
    }
  };

  const saveDraftToBackend = React.useCallback(
    async (method: "POST" | "PATCH", payload: ReleaseDraftSaveRequest) => {
      const response = await fetch("/api/releases/draft", {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      if (!response.ok) {
        const parsed = (await response.json().catch(() => null)) as
          | { error?: string; message?: string; errors?: Array<{ message?: string }> }
          | null;
        const message =
          parsed?.errors?.[0]?.message ??
          parsed?.message ??
          parsed?.error ??
          "Не удалось сохранить черновик.";
        throw new Error(message);
      }
      const parsed = (await response.json()) as ReleaseDraftSaveResponse;
      return parsed;
    },
    []
  );

  const persistDraft = React.useCallback(
    async (params: {
      method: "POST" | "PATCH";
      payload: ReleaseDraftSaveRequest;
    }): Promise<ReleaseDraftSaveResponse> => {
      queuedDraftSaveRef.current = params;
      if (draftSavePromiseRef.current) {
        return await draftSavePromiseRef.current;
      }

      const request = (async () => {
        let lastResult: ReleaseDraftSaveResponse | null = null;

        while (queuedDraftSaveRef.current) {
          const next = queuedDraftSaveRef.current;
          queuedDraftSaveRef.current = null;

          const resolvedReleaseId =
            next.payload.releaseId ??
            (submissionMode === "new" ? draftReleaseIdRef.current : sourceReleaseId);
          const resolvedMethod = resolvedReleaseId ? "PATCH" : next.method;
          const resolvedPayload: ReleaseDraftSaveRequest = {
            ...next.payload,
            releaseId: resolvedReleaseId,
            ...(!resolvedReleaseId && submissionMode === "new" && copyOfReleaseId ? { copyOfReleaseId } : {})
          };

          const parsed = await saveDraftToBackend(resolvedMethod, resolvedPayload);
          if (parsed.releaseId) {
            updateDraftReleaseId(parsed.releaseId);
          }
          lastResult = parsed;
        }

        if (!lastResult) {
          throw new Error("Не удалось сохранить черновик.");
        }

        return lastResult;
      })();

      draftSavePromiseRef.current = request;
      try {
        return await request;
      } finally {
        if (draftSavePromiseRef.current === request) {
          draftSavePromiseRef.current = null;
        }
      }
    },
    [copyOfReleaseId, saveDraftToBackend, sourceReleaseId, submissionMode, updateDraftReleaseId]
  );

  const trackUploadQueueRef = React.useRef(new TrackUploadQueue<UploadedFileRef>());
  const [trackUploadStatuses, setTrackUploadStatuses] = React.useState<Record<string, TrackUploadStatus>>({});

  const setTrackUploadStatus = React.useCallback(
    (trackId: string, status: TrackUploadStatus | null) => {
      setTrackUploadStatuses((current) => {
        const previous = current[trackId];
        if (!status) {
          if (!previous) return current;
          const next = { ...current };
          delete next[trackId];
          return next;
        }
        if (
          previous?.state === "uploading" &&
          status.state === "uploading" &&
          previous.percent === status.percent
        ) {
          return current;
        }
        return { ...current, [trackId]: status };
      });
    },
    []
  );

  // Uploads one track's audio and stores the result on that track right away.
  // Autosave and submit share the same running upload through the queue.
  const uploadTrackAudio = React.useCallback(
    async (
      trackState: TrackFile,
      onProgress?: (loaded: number, total: number) => void
    ): Promise<UploadedFileRef> => {
      const sourceFile = trackState.localAudioFile ?? null;
      return await trackUploadQueueRef.current.run(
        trackState.id,
        sourceFile ?? trackState.audioUrl ?? trackState.id,
        async (emitProgress) => {
          setTrackUploadStatus(trackState.id, { state: "uploading", percent: 0 });
          try {
            let audioBlob: Blob;
            if (sourceFile) {
              audioBlob = sourceFile;
            } else {
              try {
                const audioResponse = await fetch(trackState.audioUrl as string);
                if (!audioResponse.ok) {
                  throw new Error("audio_unavailable");
                }
                audioBlob = await audioResponse.blob();
              } catch {
                throw new Error(
                  "Не удалось получить локальный аудиофайл. Заново прикрепите файл на шаге «Список треков» и повторите отправку. На iPhone и во встроенных webview надёжнее повторить загрузку в Safari или Chrome."
                );
              }
            }

            const upload = await uploadBlobToStorage({
              fileName: trackState.name,
              contentType: resolveAudioContentType(trackState.name, audioBlob.type),
              blob: audioBlob,
              kind: "audio",
              onProgress: (loaded, total) => {
                emitProgress(loaded, total);
                setTrackUploadStatus(trackState.id, {
                  state: "uploading",
                  percent: total > 0 ? Math.min(99, Math.round((loaded / total) * 100)) : 0
                });
              }
            });

            updateTracks((tracks) =>
              tracks.map((track) =>
                track.id === trackState.id && (track.localAudioFile ?? null) === sourceFile
                  ? { ...track, localAudioFile: null, audioUpload: upload }
                  : track
              )
            );
            setTrackUploadStatus(trackState.id, null);
            return upload;
          } catch (error) {
            const message =
              error instanceof Error && error.message
                ? error.message
                : "Не удалось загрузить файл в хранилище.";
            setTrackUploadStatus(trackState.id, { state: "error", message });
            throw new Error(message);
          }
        },
        onProgress
      );
    },
    [setTrackUploadStatus, updateTracks]
  );

  const retryTrackUpload = React.useCallback(
    (trackId: string) => {
      const trackState = data.tracks.find((track) => track.id === trackId);
      if (!trackState || trackState.audioUpload?.storageKey) return;
      void uploadTrackAudio(trackState).catch(() => {
        // the error is shown on the track row
      });
    },
    [data.tracks, uploadTrackAudio]
  );

  const trackUploadStatusValue = React.useMemo(
    () => ({ statuses: trackUploadStatuses, retry: retryTrackUpload }),
    [retryTrackUpload, trackUploadStatuses]
  );

  const prepareSubmissionDataWithUploads = React.useCallback(async (
    options: { strict?: boolean } = {}
  ): Promise<ReleaseSubmissionData> => {
    const preparedTracks = submissionData.tracks.map((track) => ({ ...track }));
    const prepared: ReleaseSubmissionData = {
      ...submissionData,
      tracks: preparedTracks
    };
    const uploadState = new Map<string, number>();
    const uploadJobs: Array<{ id: string; size: number }> = [];

    if (prepared.cover && prepared.cover.startsWith("data:") && !prepared.coverUpload) {
      const coverBlob = dataUrlToBlob(prepared.cover);
      uploadJobs.push({ id: "cover", size: Math.max(coverBlob.size, 1) });
    }

    for (let index = 0; index < preparedTracks.length; index += 1) {
      const track = preparedTracks[index];
      const trackState = data.tracks[index];
      if (!trackState || track.hasAudio === false) continue;
      if (track.audioFile?.storageKey && track.audioFile?.url) continue;
      if (trackState.audioUpload?.storageKey && trackState.audioUpload?.url) continue;
      const size = trackState.localAudioFile?.size ?? trackState.size ?? 0;
      uploadJobs.push({ id: `track:${trackState.id}`, size: Math.max(size, 1) });
    }

    const totalUploadBytes = uploadJobs.reduce((sum, job) => sum + job.size, 0);
    const updateUploadProgress = (id: string, loaded: number, total: number) => {
      if (totalUploadBytes <= 0) return;
      const normalizedLoaded = Math.max(0, Math.min(total || 1, loaded));
      uploadState.set(id, normalizedLoaded);
      const loadedBytes = uploadJobs.reduce(
        (sum, job) => sum + Math.min(job.size, uploadState.get(job.id) ?? 0),
        0
      );
      const next = Math.max(2, Math.min(96, Math.round((loadedBytes / totalUploadBytes) * 100)));
      setUploadProgress(next);
    };

    if (prepared.cover && prepared.cover.startsWith("data:") && !prepared.coverUpload) {
      try {
        const coverBlob = dataUrlToBlob(prepared.cover);
        const contentType = coverBlob.type || data.coverMeta?.mimeType || "image/jpeg";
        const fileExtension =
          contentType === "image/png" ? "png" : "jpg";
        const upload = await uploadBlobToStorage({
          fileName: `release-cover.${fileExtension}`,
          contentType,
          blob: coverBlob,
          kind: "cover",
          onProgress: (loaded, total) => updateUploadProgress("cover", loaded, total)
        });
        const coverUpload: UploadedCoverRef = {
          ...upload,
          width: data.coverMeta?.width,
          height: data.coverMeta?.height
        };
        prepared.cover = upload.url;
        prepared.coverUpload = coverUpload;
        set("cover", upload.url);
        set("coverUpload", coverUpload);
      } catch (error) {
        const reason =
          error instanceof Error && error.message
            ? ` Причина: ${error.message}`
            : "";
        throw new Error(
          `Не удалось загрузить обложку. Перезагрузите файл обложки и повторите отправку.${reason}`
        );
      }
    }

    const pendingTracks = preparedTracks.flatMap((track, index) => {
      const trackState = data.tracks[index];
      if (!trackState || track.hasAudio === false) return [];
      if (track.audioFile?.storageKey && track.audioFile?.url) return [];
      return [{ index, trackState }];
    });

    // A failed track must not discard the ones that did upload: each success is
    // stored on its track immediately, and only the failures are reported.
    const failures: string[] = [];
    await mapWithConcurrency(pendingTracks, 3, async ({ index, trackState }) => {
      const label = `№${index + 1} «${trackState.name}»`;
      if (!trackState.localAudioFile && !trackState.audioUrl) {
        failures.push(`Трек ${label} не содержит аудиофайл для загрузки.`);
        return;
      }
      try {
        const upload = await uploadTrackAudio(trackState, (loaded, total) =>
          updateUploadProgress(`track:${trackState.id}`, loaded, total)
        );
        preparedTracks[index] = { ...preparedTracks[index], audioFile: upload };
      } catch (error) {
        const reason = error instanceof Error && error.message ? ` Причина: ${error.message}` : "";
        failures.push(`Не удалось загрузить аудиофайл трека ${label}.${reason}`);
      }
    });

    if (failures.length > 0 && options.strict) {
      throw new Error(
        `${failures.join(" ")} Уже загруженные треки сохранены — повторите отправку, догрузятся только недостающие.`
      );
    }

    if (totalUploadBytes > 0) {
      setUploadProgress(96);
    }

    return prepared;
  }, [data, set, submissionData, uploadTrackAudio]);

  const doSubmit = React.useCallback(async () => {
    if (autosaveTimerRef.current != null) {
      window.clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    }

    const changeRequestMessage = data.changeRequest ? validateReleaseChangeRequest(data.changeRequest) : null;
    if (changeRequestMessage) {
      setStep("changes");
      setStepNavError(changeRequestMessage);
      return;
    }

    const localIssues = validateReleaseSubmission(submissionData).filter(
      (issue) => !isPendingLocalAudioIssue(issue, data.tracks)
    );

    if (localIssues.length > 0) {
      setSubmitErrors([...new Set(localIssues.map((issue) => issue.message))]);
      setSubmitErrorsBySection(groupMessagesBySection(localIssues));
      return;
    }

    setSubmitting(true);
    setUploadProgress(2);
    setSubmitPhase("uploading");
    setStep("upload");
    setSubmitErrors([]);
    setSubmitErrorsBySection({
      release_info: [],
      tracks: [],
      stores: [],
      pricing: []
    });

    try {
      const pendingSubmission = readPendingSubmission(
        window.localStorage,
        submissionMode === "new" ? draftReleaseIdRef.current : sourceReleaseId,
        submissionDataSnapshot
      );
      const preparedSubmissionData = await prepareSubmissionDataWithUploads({ strict: true });
      const preparedIssues = validateReleaseSubmission(preparedSubmissionData);
      if (preparedIssues.length > 0) {
        setStep("review");
        setSubmitErrors([...new Set(preparedIssues.map((issue) => issue.message))]);
        setSubmitErrorsBySection(groupMessagesBySection(preparedIssues));
        return;
      }
      setUploadProgress((current) => Math.max(current, 97));
      setSubmitPhase("saving");
      const draftPayload: ReleaseDraftSaveRequest = {
        releaseId:
          submissionMode === "new" ? draftReleaseIdRef.current : sourceReleaseId,
        data: preparedSubmissionData
      };

      if (submissionMode === "edit" && !draftPayload.releaseId) {
        setSubmitErrors([
          "Не найден идентификатор релиза для отправки на модерацию."
        ]);
        return;
      }

      const draftMethod =
        submissionMode === "new" && !draftReleaseIdRef.current ? "POST" : "PATCH";
      let savedDraft = pendingSubmission?.draft;
      let sentToLabel = false;
      const draftResult = await submitReleaseWithLatestDraft({
        savedDraft,
        saveLatestDraft: async () => {
          savedDraft = await persistDraft({ method: draftMethod, payload: draftPayload });
          return savedDraft;
        },
        submitForModeration: async (releaseId: string) => {
          setSubmitPhase("submitting");

          const payload: ReleaseSubmitRequest = {
            mode: resolveReleaseSubmitMode(submissionMode, currentStatus),
            releaseId,
            currentStatus,
            moderationStarted,
            ...(useFreeRelease && (submissionMode === "new" || unpaidResubmit) ? { useFreeRelease: true } : {}),
            ...(useReferralBonus && !useFreeRelease && (submissionMode === "new" || unpaidResubmit) ? { useReferralBonus: true } : {}),
            data: preparedSubmissionData
          };

          const idempotencyKey = resolveSubmissionKey(pendingSubmission, payload, () => crypto.randomUUID());
          savePendingSubmission(window.localStorage, {
            key: idempotencyKey, snapshot: submissionDataSnapshot,
            draft: savedDraft!, payload
          });
          const response = await fetch("/api/releases/submit", {
            method: "POST",
            headers: { "Content-Type": "application/json", "Idempotency-Key": idempotencyKey },
            body: JSON.stringify(payload)
          });

          if (!response.ok) {
            const parsed = (await response.json().catch(() => null)) as
              | ReleaseSubmitFailureResponse
              | { error?: string; message?: string }
              | null;
            if (parsed && "errors" in parsed && Array.isArray(parsed.errors)) {
              setSubmitErrors([...new Set(parsed.errors.map((issue) => issue.message))]);
              if ("errors_by_step" in parsed && parsed.errors_by_step) {
                setSubmitErrorsBySection({
                  release_info: (parsed.errors_by_step.release_info ?? []).map((issue) => issue.message),
                  tracks: (parsed.errors_by_step.tracks ?? []).map((issue) => issue.message),
                  stores: (parsed.errors_by_step.stores ?? []).map((issue) => issue.message),
                  pricing: (parsed.errors_by_step.pricing ?? []).map((issue) => issue.message)
                });
              } else {
                setSubmitErrorsBySection(groupMessagesBySection(parsed.errors));
              }
            } else {
              const fallbackMessage =
                parsed && "message" in parsed && typeof parsed.message === "string"
                  ? parsed.message
                  : parsed && "error" in parsed
                    ? parsed.error
                    : undefined;
              setSubmitErrors([
                fallbackMessage ??
                  "Не удалось отправить релиз на модерацию. Попробуйте позже."
              ]);
              setSubmitErrorsBySection({
                release_info: [],
                tracks: [],
                stores: [],
                pricing: []
              });
            }
            throw new Error("submit_failed");
          }

          const parsed = (await response.json().catch(() => null)) as
            | ReleaseSubmitSuccessResponse
            | null;
          if (!parsed?.ok) throw new Error("Не удалось подтвердить отправку релиза. Повторите попытку.");
          if (parsed.ok) {
            if ("sentToLabel" in parsed && parsed.sentToLabel === true) sentToLabel = true;
            completePendingSubmission(window.localStorage, releaseId);
            setLastSubmitResult(parsed);
            setUploadProgress(100);
          }
        }
      });
      window.dispatchEvent(
        new CustomEvent("dashboard:drafts-count", {
          detail: { draftsCount: draftResult.draftsCount }
        })
      );
      window.dispatchEvent(new CustomEvent("dashboard:release-counts-refresh"));
      setDraftStatus("saved");
      initialSnapshotRef.current = submissionDataSnapshot;

      setHasSubmittedToModeration(true);
      initialSnapshotRef.current = submissionDataSnapshot;
      setDraftStatus("idle");

      try {
        const draftCountResponse = await fetch("/api/releases/draft/count", {
          method: "GET"
        });
        if (draftCountResponse.ok) {
          const draftCountPayload = (await draftCountResponse.json()) as {
            draftsCount?: number;
          };
          if (typeof draftCountPayload.draftsCount === "number") {
            window.dispatchEvent(
              new CustomEvent("dashboard:drafts-count", {
                detail: { draftsCount: draftCountPayload.draftsCount }
              })
            );
            window.dispatchEvent(new CustomEvent("dashboard:release-counts-refresh"));
          }
        }
      } catch {
        // optional refresh for sidebar counters; ignore failure
      }

      // The submitted release is no longer editable. Replace the wizard URL so a
      // refresh or repeated click cannot reopen the form and submit it again.
      // An artist of a partner platform sends to the label, not to us: its page shows what is next.
      router.replace(sentToLabel ? `/dashboard/label?sent=${draftResult.releaseId}` : `/dashboard/releases/${draftResult.releaseId}?submitted=1`);

    } catch (error) {
      setStep("review");
      if (error instanceof Error && error.message === "submit_failed") {
        return;
      }
      const normalizedMessage =
        error instanceof Error && error.message === "Failed to fetch"
          ? "Ошибка сети при загрузке файлов. Перезагрузите аудио/обложку и повторите отправку."
          : error instanceof Error && error.message
            ? error.message
            : "Не удалось сохранить изменения или отправить релиз на модерацию. Попробуйте позже.";
      const lower = normalizedMessage.toLowerCase();
      const tracksRelated =
        lower.includes("аудиофайл трека") ||
        lower.includes("шаге «список треков»") ||
        lower.includes("загрузке файлов");
      const coverRelated =
        lower.includes("обложк");
      setSubmitErrors([
        normalizedMessage
      ]);
      setSubmitErrorsBySection({
        release_info: coverRelated ? [normalizedMessage] : [],
        tracks: tracksRelated ? [normalizedMessage] : [],
        stores: [],
        pricing: []
      });
    } finally {
      setSubmitting(false);
      setSubmitPhase("idle");
    }
  }, [
    currentStatus,
    data.changeRequest,
    data.tracks,
    moderationStarted,
    prepareSubmissionDataWithUploads,
    persistDraft,
    setStep,
    submissionData,
    submissionDataSnapshot,
    sourceReleaseId,
    submissionMode,
    useFreeRelease,
    useReferralBonus,
    unpaidResubmit,
    router
  ]);

  const handleSubmit = React.useCallback(async () => {
    if (submittingRef.current) return;
    setStepNavError(null);

    try {
      const response = await fetch("/api/verification/contract/status", {
        method: "GET",
        cache: "no-store"
      });
      if (response.ok) {
        const payload = (await response.json().catch(() => null)) as
          | ContractStatusPayload
          | null;
        if (!payload?.canCreateRelease) {
          setContractGateStatus(payload);
          setContractModalOpen(true);
          return;
        }
      }
    } catch {
      // optional: backend enforcement will still block submit if required
    }

    await doSubmit();
  }, [doSubmit]);

  const jumpToErrorSection = React.useCallback(
    (section: WizardErrorSection) => {
      if (section === "tracks") {
        setStep("tracks");
        return;
      }
      if (section === "stores") {
        setStep("stores");
        return;
      }
      if (section === "pricing") {
        setStep("review");
        return;
      }
      setStep("info");
    },
    [setStep]
  );

  const saveDraft = React.useCallback(
    async (manual: boolean): Promise<boolean> => {
      const allowAutosave = true;
      if (!manual && !allowAutosave) {
        return false;
      }
      if (step === "upload") {
        return false;
      }
      if (!manual && !hasDraftContent(data)) {
        return false;
      }

      const preparedSubmissionData = await prepareSubmissionDataWithUploads();

      const payload: ReleaseDraftSaveRequest = {
        releaseId:
          submissionMode === "new"
            ? draftReleaseIdRef.current
            : sourceReleaseId,
        data: preparedSubmissionData
      };

      if (submissionMode === "edit" && !payload.releaseId) {
        throw new Error("Не найден идентификатор релиза для сохранения черновика.");
      }

      const method =
        submissionMode === "new" && !draftReleaseIdRef.current ? "POST" : "PATCH";

      const parsed = await persistDraft({ method, payload });
      window.dispatchEvent(
        new CustomEvent("dashboard:drafts-count", {
          detail: { draftsCount: parsed.draftsCount }
        })
      );
      window.dispatchEvent(new CustomEvent("dashboard:release-counts-refresh"));
      setDraftStatus("saved");
      initialSnapshotRef.current = JSON.stringify(preparedSubmissionData);
      return true;
    },
    [
      data,
      prepareSubmissionDataWithUploads,
      persistDraft,
      sourceReleaseId,
      step,
      submissionMode
    ]
  );

  React.useEffect(() => {
    if (step === "upload") {
      return;
    }
    if (submitting || hasSubmittedToModeration) {
      return;
    }
    if (!hasDraftContent(data)) {
      return;
    }

    const seq = ++saveSeqRef.current;
    if (autosaveTimerRef.current != null) {
      window.clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    }

    autosaveTimerRef.current = window.setTimeout(() => {
      autosaveTimerRef.current = null;
      if (submittingRef.current) {
        return;
      }
      setDraftStatus("saving");

      void saveDraft(false)
        .then(() => {
          if (saveSeqRef.current !== seq) return;
        })
        .catch(() => {
          if (saveSeqRef.current !== seq) return;
          setDraftStatus("error");
        });
    }, 900);

    return () => {
      if (autosaveTimerRef.current != null) {
        window.clearTimeout(autosaveTimerRef.current);
        autosaveTimerRef.current = null;
      }
    };
  }, [data, hasSubmittedToModeration, saveDraft, step, submissionMode, submitting]);

  const proceedPendingNavigation = React.useCallback(() => {
    if (!pendingNavigation) return;
    const current = pendingNavigation;
    setPendingNavigation(null);
    if (current.type === "href") {
      router.push(current.href);
      return;
    }
    window.history.back();
  }, [pendingNavigation, router]);

  React.useEffect(() => {
    if (!shouldGuard) return;

    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };

    const onDocumentClick = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target) return;
      if (!wizardRootRef.current?.contains(target)) return;
      const anchor = target.closest("a[href]") as HTMLAnchorElement | null;
      if (!anchor) return;
      if (
        anchor.dataset.bypassWizardGuard === "true" ||
        anchor.closest("[data-dashboard-sidebar='true']")
      ) {
        return;
      }
      const href = anchor.getAttribute("href");
      if (!href) return;
      if (href.startsWith("#")) return;
      if (anchor.target && anchor.target !== "_self") return;
      if (href === pathname) return;
      if (/^https?:\/\//u.test(href)) return;

      event.preventDefault();
      setGuardError(null);
      setPendingNavigation({ type: "href", href });
      setGuardOpen(true);
    };

    const onPopState = () => {
      window.history.pushState({ wizardGuard: true }, "", window.location.href);
      setGuardError(null);
      setPendingNavigation({ type: "back" });
      setGuardOpen(true);
    };

    window.history.pushState({ wizardGuard: true }, "", window.location.href);
    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("click", onDocumentClick, true);
    window.addEventListener("popstate", onPopState);

    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("click", onDocumentClick, true);
      window.removeEventListener("popstate", onPopState);
    };
  }, [pathname, shouldGuard]);

  const onGuardKeepEditing = () => {
    setGuardError(null);
    setGuardOpen(false);
    setPendingNavigation(null);
  };

  const onGuardDiscard = () => {
    setGuardError(null);
    setGuardOpen(false);
    proceedPendingNavigation();
  };

  const onGuardSave = async () => {
    setGuardSaving(true);
    setGuardError(null);
    try {
      const saved = await saveDraft(true);
      if (!saved) {
        setGuardError("Нет изменений для сохранения в черновик.");
        return;
      }
      setGuardOpen(false);
      proceedPendingNavigation();
    } catch (saveError) {
      setGuardError(
        saveError instanceof Error
          ? saveError.message
          : "Не удалось сохранить черновик перед выходом."
      );
    } finally {
      setGuardSaving(false);
    }
  };

  const timelineItems = copyAreas
    ? steps.map((item, index) => ({ key: item.id, label: item.id === "upload" ? "Финал" : `Шаг ${index + 1}` }))
    : WIZARD_TIMELINE;
  const timelineIndex = copyAreas ? Math.max(idx, 0) : STEP_CHROME[step].timelineIndex;
  const currentChrome = copyAreas
    ? { ...STEP_CHROME[step], section: timelineItems[timelineIndex]?.label ?? STEP_CHROME[step].section }
    : STEP_CHROME[step];
  const resolveStepNumber = (stepId: StepId): string | null => {
    if (!copyAreas) return null;
    const position = steps.findIndex((item) => item.id === stepId);
    return position >= 0 ? `Шаг ${position + 1}` : null;
  };

  return (
    <TrackUploadStatusContext.Provider value={trackUploadStatusValue}>
    <div ref={wizardRootRef} className="pb-16 pt-2">
      {canMeasureStoredAudio && data.tracks.map(({ id, hasAudio, audioUpload, durationSec }) => {
        const key = audioUpload?.storageKey;
        const url = audioUpload?.url;
        if (!hasAudio || durationSec || !key?.startsWith("release-masters/") || !url) return null;
        return (
          <audio
            key={`${id}:${key}`}
            src={url}
            preload="metadata"
            hidden
            onLoadedMetadata={({ currentTarget }) => {
              const duration = currentTarget.duration;
              if (!Number.isFinite(duration) || duration <= 0) return;
              updateTracks((tracks) => tracks.map((track) => (
                track.id === id && track.audioUpload?.storageKey === key && !track.durationSec
                  ? { ...track, durationSec: duration }
                  : track
              )));
            }}
          />
        );
      })}
      <div className="mx-auto w-full max-w-[960px] space-y-6">
        <div className="mx-auto flex w-full max-w-[860px] flex-wrap items-end justify-between gap-3">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-[24px] font-semibold tracking-[-0.03em] text-white sm:text-[28px]">{pageTitle}</h1>
              {submissionMode === "new" ? (
                <span
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.05] px-3 py-1 text-[12px] font-medium text-white/75"
                  )}
                >
                  <span
                    aria-hidden
                    className={cn(
                      "size-1.5 rounded-full",
                      draftStatus === "saving" && "animate-pulse bg-[#a78bfa]",
                      draftStatus === "saved" && "bg-emerald-300",
                      draftStatus === "error" && "bg-rose-300",
                      draftStatus === "idle" && "bg-white/40"
                    )}
                  />
                  {draftStatus === "saving" && "Черновик сохраняется"}
                  {draftStatus === "saved" && "Черновик сохранён"}
                  {draftStatus === "error" && "Ошибка сохранения"}
                  {draftStatus === "idle" && "Рабочий черновик"}
                </span>
              ) : null}
            </div>
          </div>
        </div>

        <div className="mx-auto w-full max-w-[860px] space-y-5">
          <ReleaseWizardTimeline items={timelineItems} activeIndex={timelineIndex} />
          <LegacyImprintNotice access={imprintAccess} />

          {warningVisible ? (
            <div className="relative rounded-[20px] border border-white/10 bg-white/[0.03] px-4 py-3.5 pr-12 text-white sm:px-5">
              <div className="flex items-start gap-3">
                <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-full bg-rose-400/10 text-rose-200">
                  <AlertTriangle className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <p className="text-[14px] font-semibold">Только clean-версии без наркотематики</p>
                  <p className="mt-0.5 max-w-3xl text-[13px] leading-6 text-white/55">
                    По закону РФ запрещена дистрибуция треков с наркотематикой. Принимается только clean-версия без упоминаний запрещённых веществ.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setWarningVisible(false)}
                className="absolute right-3 top-3 grid size-8 place-items-center rounded-full text-white/40 transition-colors hover:bg-white/[0.06] hover:text-white"
                aria-label="Закрыть предупреждение"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          ) : null}

          {/* These steps draw their own «Шаг N» heading inside the card; a second one above it doubled the title. */}
          {!STEPS_WITH_OWN_HEADING.has(step) ? (
          <div className="space-y-2">
            <p className="text-[13px] font-medium text-[#c4b5fd]">{currentChrome.section}</p>
            <h2 className="text-[26px] font-bold leading-[1.1] tracking-[-0.03em] text-white sm:text-[34px]">{currentChrome.title}</h2>
            <p className="max-w-2xl text-[14px] leading-6 text-white/55">{currentChrome.description}</p>
          </div>
          ) : null}

          {stepNavError ? (
            <div className="rounded-[16px] border border-rose-300/25 bg-rose-500/[0.06] px-4 py-3 text-[13.5px] text-rose-100">
              <div className="flex items-start gap-3">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
                <p>{stepNavError}</p>
              </div>
            </div>
          ) : null}

          <ServerBusyNotice visible={serverCheck.status === "checking" || submitting} />

          {validationToast ? (
            <div className="pointer-events-none fixed bottom-6 right-6 z-[70] max-w-[420px] rounded-[18px] border border-rose-400/45 bg-[linear-gradient(180deg,rgba(127,29,29,0.3),rgba(32,18,20,0.96))] px-4 py-3 text-[13.5px] text-rose-50 shadow-[0_24px_60px_-28px_rgba(251,113,133,0.55)]">
              <div className="flex items-start gap-3">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
                <p>{validationToast}</p>
              </div>
            </div>
          ) : null}

          <AnimatePresence mode="wait">
            <motion.div
              key={step}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
              className="mx-auto w-full max-w-[860px]"
            >
              <StepNumberContext.Provider value={resolveStepNumber}>
              {step === "changes" ? <StepChanges /> : null}
              {step === "intro" ? <StepIntro /> : null}
              {step === "cover" ? <StepInfo section="cover" /> : null}
              {step === "info" ? <StepInfo section="basics" imprintAccess={imprintAccess} /> : null}
              {step === "persons" ? <StepInfo section="persons" /> : null}
              {step === "codes" ? <StepInfo section="codes" /> : null}
              {step === "stores" ? <StepInfo section="stores" /> : null}
              {step === "tracks" ? <StepTracks /> : null}
              {step === "lyrics" ? <StepLyrics /> : null}
              {step === "extras" ? <StepExtras /> : null}
              {step === "review" ? (
                <div className="mb-5 space-y-3">
                  {serverCheck.status === "done" ? <PaidTwinNotice twin={serverCheck.result.paidTwin} /> : null}
                  <ServerCheckSummary state={serverCheck} onRetry={() => void runServerCheck()} />
                </div>
              ) : null}
              {step === "review" ? (
                <StepReview
                  onSubmit={handleSubmit}
                  errors={submitErrors}
                  errorsBySection={submitErrorsBySection}
                  onJumpToSection={jumpToErrorSection}
                  blockingErrors={validationMessages}
                  stepIssues={stepIssuesWithSubmit}
                  isSubmitting={submitting}
                  submitPhase={submitPhase}
                  freeRelease={
                    (submissionMode === "new" && !copyOfReleaseId && !copyOriginal) || unpaidResubmit
                      ? {
                          enabled: useFreeRelease,
                          onChange: setUseFreeRelease,
                          releaseId: submissionMode === "new" ? draftReleaseIdRef.current : sourceReleaseId
                        }
                      : undefined
                  }
                  referralBonus={
                    ((submissionMode === "new" && !copyOfReleaseId && !copyOriginal) || unpaidResubmit) && !useFreeRelease
                      ? { enabled: useReferralBonus, onChange: setUseReferralBonus }
                      : undefined
                  }
                  copyOriginal={copyOriginal}
                  onBack={goPrev}
                  labelReleaseId={(submissionMode === "new" ? draftReleaseIdRef.current : sourceReleaseId) ?? undefined}
                />
              ) : null}
              {step === "upload" ? (
                <StepUpload
                  submitResult={lastSubmitResult}
                  progress={uploadProgress}
                  submitPhase={submitPhase}
                />
              ) : null}
              </StepNumberContext.Provider>
            </motion.div>
          </AnimatePresence>
        </div>

      <VerificationAccessModal
        open={contractModalOpen}
        status={
          contractGateStatus ?? {
          status: "not_signed",
          signed: false,
          isVerified: false,
          canSubmitReleases: false,
          canCreateRelease: false,
          signedAt: null,
          contractVersion: null,
          contractNumber: null,
          reason: "Для выпуска релизов необходимо пройти верификацию и подписать договор.",
          rejectionReason: null,
          rejectionKind: null,
          verificationId: null
        }
        }
        onClose={() => {
          setContractModalOpen(false);
          setStepNavError("Для выпуска релизов необходимо пройти верификацию и подписать договор.");
        }}
      />

      {/* nav buttons (hidden on review/upload — review has its own CTA) */}
      {step !== "review" && step !== "upload" ? (
        <div className="mt-6 flex items-center justify-between">
          <button
            type="button"
            onClick={goPrev}
            disabled={idx === 0}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg border border-white/[0.06] bg-white/[0.02] px-4 py-2 text-[12.5px] text-white/75 transition-colors hover:border-white/[0.16] hover:bg-white/[0.05] hover:text-white",
              idx === 0 && "cursor-not-allowed opacity-40 hover:bg-white/[0.02]"
            )}
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Назад
          </button>

          <button
            type="button"
            onClick={goNext}
            className="inline-flex items-center gap-1.5 rounded-[14px] bg-[#7b61ff] px-4 py-2.5 text-[12.5px] font-semibold text-white transition-all hover:-translate-y-0.5 hover:bg-[var(--ux-accent-strong)]"
          >
            Далее
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : null}

        {guardOpen ? (
          <div className="fixed inset-0 z-50 grid place-items-center bg-black/55 p-4">
          <div className="w-full max-w-md rounded-2xl border border-white/[0.16] bg-[#12141c] p-5 shadow-2xl">
            <h3 className="text-[20px] font-semibold text-white">
              Сохранить изменения в черновик?
            </h3>
            <p className="mt-2 text-[15px] font-medium text-white/70">
              У вас есть несохранённые изменения. Выберите действие перед выходом.
            </p>
            {guardError ? (
              <p className="mt-3 text-[14px] font-medium text-rose-300">{guardError}</p>
            ) : null}
            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={onGuardKeepEditing}
                className="rounded-xl border border-white/[0.14] px-3.5 py-2 text-[14px] font-medium text-white/82 transition-colors hover:bg-white/[0.06]"
              >
                Отмена
              </button>
              <button
                type="button"
                onClick={onGuardDiscard}
                className="rounded-xl border border-rose-400/30 px-3.5 py-2 text-[14px] font-medium text-rose-200 transition-colors hover:bg-rose-400/10"
              >
                Не сохранять
              </button>
              <button
                type="button"
                onClick={() => {
                  void onGuardSave();
                }}
                disabled={guardSaving}
                className="rounded-xl bg-[#7b61ff] px-3.5 py-2 text-[14px] font-semibold text-white transition-colors hover:bg-[#8b4ff7] disabled:opacity-60"
              >
                {guardSaving ? "Сохраняем..." : "Сохранить"}
              </button>
            </div>
          </div>
          </div>
        ) : null}
      </div>
    </div>
    </TrackUploadStatusContext.Provider>
  );
}
