"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import * as React from "react";
import { createPortal } from "react-dom";
import {
  Archive,
  AudioLines,
  Bot,
  ChevronDown,
  CheckCircle2,
  CircleAlert,
  Download,
  ImagePlus,
  ArrowUp,
  Loader2,
  Music2,
  PlayCircle,
  RefreshCw,
  Sparkles,
  Video,
  Plus,
  Wand2,
  X,
  Zap
} from "lucide-react";
import {
  CHAT_MAX_PROMPT_CHARS,
  REFERENCE_SONG_MAX_LYRICS,
  REFERENCE_SONG_MODEL_ID,
  imageModelCanEdit,
  videoModelTakesImage
} from "@/lib/ai-studio-fal-models";
import type { SongView } from "@/lib/ai-song-details";
import { SongList, type SongRow } from "@/components/ai/ai-song-list";

import type { AiStudioWorkspaceTab } from "@/app/(dashboard)/dashboard/ai-studio/page-data";
import type {
  AiStudioChatMessageResponse,
  AiStudioChatThreadResponse,
  AiStudioModelCatalogResponse,
  AiStudioModelOptionResponse,
  AiTokenPackageResponse,
  AiStudioGenerateRequest,
  AiStudioGenerateResponse
} from "@/lib/api/contracts";
import type { AiStudioEntitlements, AiStudioSection } from "@/lib/ai-studio";
import type { AiChatThreadPayload as AiStudioChatThreadPayload } from "@/lib/ai-chat-service";
import {
  AI_TOKEN_TOPUP_BONUS_TIERS,
  AI_TOKEN_TOPUP_MAX_RUB,
  AI_TOKEN_TOPUP_MIN_RUB,
  AI_TOKEN_TOPUP_PRESETS_RUB,
  formatAiTokenAmount,
  formatTokenRub,
  getAiTokenTopup
} from "@/lib/ai-studio";
import { formatRubCurrency } from "@/lib/currency-format";
import { DashboardEmptyState } from "@/components/layout/dashboard-shell";
import { useCurrentUser } from "@/components/user/user-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { getAiStudioVideoDurationTokenCost, resolveAiStudioGenerationCostTokens } from "@/lib/ai-studio";
import { cn } from "@/lib/utils";
import { ChipMenu, FormatChips, ModelPicker, type ModelPickerOption } from "@/components/ai/ai-studio-menus";
import {
  AI_STUDIO_EFFECT_PRESETS,
  AI_STUDIO_REFERENCE_TAG,
  AI_STUDIO_STYLE_PRESETS,
  buildAiStudioPrompt,
  findAiStudioPreset
} from "@/lib/ai-studio-presets";
import {
  getAiStudioModelHint,
  getAiStudioParamGroupLabel,
  getAiStudioParamOptionHint,
  getAiStudioParamOptionLabel,
  parseAiStudioAspect
} from "@/lib/ai-studio-ui";
import { openPaymentPage } from "@/lib/telegram-mini-app-client";

const WORKSPACE_TABS: Array<{
  id: AiStudioWorkspaceTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: "chat", label: "Чат", icon: Bot },
  { id: "image", label: "Обложки и арт", icon: ImagePlus },
  { id: "video", label: "Видео", icon: Video },
  { id: "audio", label: "Музыка", icon: Music2 }
];

const CLIENT_SWITCH_TABS = new Set<AiStudioWorkspaceTab>(["chat", "image", "video", "audio"]);

const LIBRARY_TABS: Array<{ id: AiStudioWorkspaceTab; label: string }> = [
  { id: "archive", label: "Генерации" },
  { id: "uploads", label: "Мои загрузки" }
];

const CHAT_EXAMPLE_PROMPTS = [
  "Напиши описание релиза для площадок",
  "Помоги дописать текст песни: вот куплет —",
  "Придумай промпт для обложки под мой трек",
  "Напиши пост о выходе релиза для VK и Telegram",
  "Составь питч трека для редакторов плейлистов",
  "Придумай 5 идей для TikTok под новый трек"
];

const SECTION_EXAMPLE_PROMPTS: Record<AiStudioSection, string[]> = {
  chat: [],
  image: [
    "Обложка для сингла: ночной город, неон, фиолетовые тона",
    "Минималистичная обложка, силуэт артиста на закате",
    "Промо-арт для релиза в стиле аниме"
  ],
  video: [
    "Медленный пролёт над ночным городом в неоне, 10 секунд",
    "Абстрактные жидкие формы в ритм музыки"
  ],
  audio: [
    "Мелодичный поп-бит, 100 BPM, лёгкая гитара",
    "Тёмный трэп-бит с глубоким басом, 140 BPM"
  ]
};

const TAB_TO_SECTION: Partial<Record<AiStudioWorkspaceTab, AiStudioSection>> = {
  chat: "chat",
  image: "image",
  video: "video",
  audio: "audio"
};

const MODEL_PARAM_PRESETS: Record<AiStudioSection, { label: string; options: string[] }[]> = {
  chat: [
    { label: "Mode", options: ["GPT-4o", "Native", "Priority"] },
    { label: "Queue", options: ["Standard", "Priority"] },
    { label: "Access", options: ["Early access", "Stable"] }
  ],
  image: [
    { label: "Style", options: ["Cover", "Promo", "Poster", "Abstract"] },
    { label: "Quality", options: ["Fast", "Pro", "Ultra"] },
    { label: "Format", options: ["1:1", "4:5", "16:9"] }
  ],
  video: [
    { label: "Duration", options: ["5 sec", "8 sec", "10 sec"] },
    { label: "Quality", options: ["480p", "720p", "1080p"] },
    { label: "Format", options: ["9:16", "16:9", "1:1"] }
  ],
  // Music has no preset pickers: the style is free text with suggested tags (see MusicCreatePanel).
  audio: []
};

const SECTION_PROMPTS: Record<AiStudioSection, string> = {
  chat: "Напишите задачу для AI-ассистента...",
  image: "Опишите визуал, обложку или промо-арт...",
  video: "Опишите сцену, движение и настроение видео...",
  audio: "Опишите стиль, BPM, настроение и референсы..."
};

const MODEL_PICKER_TITLES: Record<AiStudioSection, string> = {
  chat: "Модель для чата",
  image: "Модель для обложек",
  video: "Модель для видео",
  audio: "Модель для музыки"
};

const MODEL_PRICE_NOTES: Record<AiStudioSection, string> = {
  chat: "Цена за одно сообщение",
  image: "Цена за одну картинку",
  video: "Цена за 5 секунд в 480p, длина и качество меняют цену",
  audio: "Цена за один трек"
};

const SECTION_COST_LABELS: Record<AiStudioSection, string> = {
  chat: "25 токенов",
  image: "10 токенов",
  video: "500 токенов",
  audio: "150 токенов"
};

export interface AiStudioHistoryItem {
  id: string;
  createdAt: string;
  section: string;
  modelCode: string;
  prompt: string;
  status: string;
  costTokens: number;
  resultUrl: string | null;
  song?: SongView;
}

export interface AiStudioUploadItem {
  id: string;
  createdAt: string;
  fileName: string;
  storageKey: string;
  url: string | null;
  mimeType: string;
  sizeBytes: number;
  section: string;
}

export interface AiStudioPageProps {
  activeTab: AiStudioWorkspaceTab;
  userName: string;
  aiStudioStatus: "preparing" | "active";
  aiTokenBalance: number;
  pendingAiTokenBalance: number;
  /** This month's subscription allowance and what is left of it. */
  subscriptionTokens?: { allowance: number; remaining: number; periodEnd: string | null } | null;
  royaltyBalance: number;
  entitlements: AiStudioEntitlements;
  initialModelCatalog: AiStudioModelCatalogResponse;
  chatThreads: AiStudioChatThreadResponse[];
  activeChatThreadId: string | null;
  activeChatThread: AiStudioChatThreadPayload | null;
  history: AiStudioHistoryItem[];
  uploads: AiStudioUploadItem[];
  notifications?: Array<{
    id: string;
    kind: string;
    title: string;
    message: string;
    ctaLabel: string | null;
    ctaHref: string | null;
    createdAt: string;
  }>;
  paymentStatus?: "success" | "pending" | "waiting_for_capture" | "succeeded" | "canceled" | "already_confirmed" | "preparing" | null;
  paymentSummary?: {
    packageName: string;
    baseTokens: number;
    bonusTokens: number;
    totalTokens: number;
  } | null;
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric"
  }).format(new Date(value));
}

function formatSize(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function sanitizeUploadFileName(fileName: string) {
  return fileName
    .trim()
    .replace(/[^\p{L}\p{N}._-]+/gu, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "") || "reference-file";
}

function inferUploadContentType(file: File) {
  if (file.type) return file.type;
  const name = file.name.toLowerCase();
  if (/\.(png)$/u.test(name)) return "image/png";
  if (/\.(jpe?g)$/u.test(name)) return "image/jpeg";
  if (/\.(webp)$/u.test(name)) return "image/webp";
  if (/\.(gif)$/u.test(name)) return "image/gif";
  if (/\.(mp3)$/u.test(name)) return "audio/mpeg";
  if (/\.(wav)$/u.test(name)) return "audio/wav";
  if (/\.(ogg)$/u.test(name)) return "audio/ogg";
  if (/\.(m4a)$/u.test(name)) return "audio/mp4";
  if (/\.(flac)$/u.test(name)) return "audio/flac";
  return "application/octet-stream";
}

function getDefaultModelId(models: AiStudioModelOptionResponse[]) {
  return models.find((item) => item.recommended)?.id ?? models[0]?.id ?? "";
}

function getModelPrice(model?: AiStudioModelOptionResponse | null) {
  return model?.priceTokens ?? 0;
}

const RESULT_KIND_LABELS: Record<string, string> = { image: "Изображение", video: "Видео", audio: "Аудио", chat: "Чат" };

/** What artists see as the name of a result: its kind only, never the model or the prompt. */
function getResultKindLabel(section: string): string {
  return RESULT_KIND_LABELS[section] ?? "Работа";
}

function formatResultTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("ru-RU", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(date);
}

/** «2 500 токенов ≈ 1 250 ₽»: tokens with their price in money next to them. */
function formatTokenCost(value: number) {
  return `${formatAiTokenAmount(value)} токенов ${formatTokenRub(value)}`;
}

function getModelInputs(model: {
  supportsReference?: boolean;
  supportsAudio?: boolean;
  supportsVideo?: boolean;
  supportsImage?: boolean;
}) {
  const inputs = ["Текст"];
  if (model.supportsImage || model.supportsReference) inputs.push("Изображение");
  if (model.supportsVideo) inputs.push("Видео");
  if (model.supportsAudio) inputs.push("Аудио");
  return inputs.join(" + ");
}

interface AiStudioReferenceFile {
  id: string;
  name: string;
  size: number;
  kind: "image" | "audio";
  storageKey: string;
  url: string | null;
  /** «Изменить»: one of the artist's own results, attached as the photo to change. */
  generationId?: string;
}

/** Model picked when the artist attaches a photo to a model that cannot take one. */
const DEFAULT_IMAGE_EDIT_MODEL_ID = "google/nano-banana-2.1";
/** Song models with a real lyrics field; «Свой текст» switches to Mureka from the others. */
const DEFAULT_LYRICS_MODEL_ID = "mureka/v9.5/generate/song";
const LYRICS_MODEL_IDS = new Set([DEFAULT_LYRICS_MODEL_ID, "minimax/music-3", REFERENCE_SONG_MODEL_ID]);
/** A clip from this price (1 000 tokens ≈ 500 ₽) asks first and offers a cheap draft. */
const EXPENSIVE_VIDEO_TOKENS = 1000;
const VIDEO_DRAFT_PARAMS = { Duration: "5 sec", Quality: "480p" };
/** «Свой трек»: the artist's own track as a reference, sung by «MiniMax по референсу». */
const MUSIC_REFERENCE_ENABLED = true;

interface PresignedUploadTarget {
  key: string;
  url: string;
  method?: string;
  bucket?: string | null;
  mock?: boolean;
}

interface AiUploadMutationResponse {
  upload: AiStudioUploadItem;
}

interface AiStudioPreviewGeneration {
  id: string;
  section: AiStudioSection;
  modelCode: string;
  prompt: string;
  resultUrl: string | null;
  createdAt: string;
}

interface AiStudioMediaConversationItem {
  id: string;
  section: AiStudioSection;
  prompt: string;
  modelCode: string;
  createdAt: string;
  status: "pending" | "ready";
  resultUrl: string | null;
  song?: SongView;
}

function isQueuedGenerationStatus(status: string | null | undefined): boolean {
  return status === "processing" || status === "saving";
}

export function AiStudioPage({
  activeTab: activeTabProp,
  userName,
  aiStudioStatus,
  aiTokenBalance,
  pendingAiTokenBalance,
  subscriptionTokens = null,
  entitlements,
  initialModelCatalog,
  chatThreads,
  activeChatThreadId,
  activeChatThread,
  history,
  uploads,
  notifications = [],
  paymentStatus = null,
  paymentSummary = null
}: AiStudioPageProps) {
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  const { refresh: refreshUser } = useCurrentUser();
  // Чат, обложки, видео и музыка переключаются на клиенте (history.pushState): без перезагрузки
  // и без скелетона dashboard/loading.tsx. Вкладка берётся из адреса, поэтому «назад» тоже работает.
  const pathTab = pathname?.split("/").filter(Boolean).pop() ?? "";
  const activeTab: AiStudioWorkspaceTab =
    CLIENT_SWITCH_TABS.has(activeTabProp) && CLIENT_SWITCH_TABS.has(pathTab as AiStudioWorkspaceTab)
      ? (pathTab as AiStudioWorkspaceTab)
      : activeTabProp;
  const switchTool = React.useCallback(
    (event: React.MouseEvent<HTMLAnchorElement>, tab: AiStudioWorkspaceTab) => {
      if (!CLIENT_SWITCH_TABS.has(activeTabProp) || !CLIENT_SWITCH_TABS.has(tab)) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
      event.preventDefault();
      if (tab === activeTab) return;
      window.history.pushState(null, "", `/dashboard/ai-studio/${tab}`);
    },
    [activeTab, activeTabProp]
  );
  const activeSection = TAB_TO_SECTION[activeTab] ?? null;
  const isStudioPreparing = aiStudioStatus === "preparing";
  const modelWorkspaceSection =
    activeSection === "image" || activeSection === "video" || activeSection === "audio" ? activeSection : null;
  const showModelWorkspace = activeTab === "image" || activeTab === "video" || activeTab === "audio";
  const isLibraryTab = activeTab === "archive" || activeTab === "uploads";
  const [modelCatalog, setModelCatalog] = React.useState(initialModelCatalog);
  const [earlyAccess, setEarlyAccess] = React.useState(false);
  const [aiTokenBalanceValue, setAiTokenBalanceValue] = React.useState(aiTokenBalance);
  const [pendingAiTokenBalanceValue, setPendingAiTokenBalanceValue] = React.useState(pendingAiTokenBalance);
  const [selectedMode, setSelectedMode] = React.useState("Native");
  const [selectedPriority, setSelectedPriority] = React.useState("Standard");
  const [uploadsState, setUploadsState] = React.useState(uploads);
  const [uploadingReferenceCount, setUploadingReferenceCount] = React.useState(0);
  const [referenceFilesBySection, setReferenceFilesBySection] = React.useState<
    Record<AiStudioSection, AiStudioReferenceFile[]>
  >({
    chat: [],
    image: [],
    video: [],
    audio: []
  });
  const [activationModalOpen, setActivationModalOpen] = React.useState(false);
  const [purchaseModalOpen, setPurchaseModalOpen] = React.useState(searchParams.get("buyTokens") === "1");
  const [purchaseConfirmPackage, setPurchaseConfirmPackage] = React.useState<AiTokenPackageResponse | null>(null);
  // Free look presets for covers and clips: they only add words to the prompt.
  const [presetsBySection, setPresetsBySection] = React.useState<
    Record<"image" | "video", { style: string | null; effect: string | null }>
  >({ image: { style: null, effect: null }, video: { style: null, effect: null } });
  const [purchaseBusy, setPurchaseBusy] = React.useState(false);
  const [toastMessage, setToastMessage] = React.useState<string | null>(null);
  const [paymentBannerVisible, setPaymentBannerVisible] = React.useState(Boolean(paymentStatus));
  const [selectedModelBySection, setSelectedModelBySection] = React.useState<Record<AiStudioSection, string>>(() => ({
    chat: getDefaultModelId(initialModelCatalog.sections.chat),
    image: getDefaultModelId(initialModelCatalog.sections.image),
    video: getDefaultModelId(initialModelCatalog.sections.video),
    audio: getDefaultModelId(initialModelCatalog.sections.audio)
  }));
  const [promptBySection, setPromptBySection] = React.useState<Record<AiStudioSection, string>>({
    chat: "",
    image: "",
    video: "",
    audio: ""
  });
  const [selectedParamsBySection, setSelectedParamsBySection] = React.useState<
    Record<AiStudioSection, Record<string, string>>
  >({
    chat: {
      Mode: "GPT-4o",
      Queue: "Standard",
      Access: "Stable"
    },
    image: {
      Style: "Cover",
      Quality: "Fast",
      Format: "1:1"
    },
    video: {
      Duration: "5 sec",
      Quality: "480p",
      Format: "9:16"
    },
    audio: {
      Type: "Песня",
      Style: ""
    }
  });
  const [selectionOpen, setSelectionOpen] = React.useState(false);
  const [selectionField, setSelectionField] = React.useState<"model" | "mode" | "priority" | "param" | null>(null);
  const [selectionParamLabel, setSelectionParamLabel] = React.useState<string | null>(null);
  const [generationProgress, setGenerationProgress] = React.useState(0);
  const [generationBusy, setGenerationBusy] = React.useState(false);
  const [chatThreadsState, setChatThreadsState] = React.useState(chatThreads);
  // The thread the chat is showing now; null = a new chat. Changes on the client when a chat is opened.
  const [currentChatThreadId, setCurrentChatThreadId] = React.useState<string | null>(
    activeChatThread?.id ?? activeChatThreadId
  );
  const [chatMessages, setChatMessages] = React.useState<AiStudioChatMessageResponse[]>(
    activeChatThread?.messages ?? []
  );
  const [chatModelId, setChatModelId] = React.useState(
    activeChatThread?.modelCode || getDefaultModelId(initialModelCatalog.sections.chat)
  );
  const [chatBusy, setChatBusy] = React.useState(false);
  const [latestGenerationBySection, setLatestGenerationBySection] = React.useState<
    Partial<Record<AiStudioSection, AiStudioPreviewGeneration>>
  >({});
  const [mediaConversationBySection, setMediaConversationBySection] = React.useState<
    Partial<Record<AiStudioSection, AiStudioMediaConversationItem[]>>
  >({});
  // Videos run in the fal.ai queue: ids still being made, and results that arrived on this page.
  const [queuedGenerationIds, setQueuedGenerationIds] = React.useState<string[]>(() =>
    history.filter((item) => !item.resultUrl && isQueuedGenerationStatus(item.status)).map((item) => item.id)
  );
  const [queuedResults, setQueuedResults] = React.useState<Record<string, string | null>>({});
  // Song details that arrive when a queued song is ready, and the artist's own changes (title, stems).
  const [queuedSongs, setQueuedSongs] = React.useState<Record<string, SongView>>({});
  const [songPatches, setSongPatches] = React.useState<Record<string, Partial<SongView>>>({});
  const withSongPatch = React.useCallback(
    (id: string, song: SongView | undefined): SongView | undefined =>
      song && songPatches[id] ? { ...song, ...songPatches[id] } : song,
    [songPatches]
  );
  const [failedQueuedIds, setFailedQueuedIds] = React.useState<string[]>([]);
  const queuePollBusyRef = React.useRef(false);

  React.useEffect(() => {
    setAiTokenBalanceValue(aiTokenBalance);
  }, [aiTokenBalance]);

  React.useEffect(() => {
    setPendingAiTokenBalanceValue(pendingAiTokenBalance);
  }, [pendingAiTokenBalance]);

  React.useEffect(() => {
    setUploadsState(uploads);
  }, [uploads]);

  React.useEffect(() => {
    if (searchParams.get("buyTokens") === "1") {
      setPurchaseModalOpen(true);
    }
  }, [searchParams]);

  React.useEffect(() => {
    const repeatId = searchParams.get("repeat");
    if (!repeatId) return;

    const item = history.find((entry) => entry.id === repeatId);
    if (!item) return;

    setPromptBySection((current) => ({
      ...current,
      [item.section as AiStudioSection]: item.prompt
    }));
    setSelectedModelBySection((current) => ({
      ...current,
      [item.section as AiStudioSection]:
        current[item.section as AiStudioSection] || item.modelCode || current[item.section as AiStudioSection]
    }));
  }, [history, searchParams]);

  React.useEffect(() => {
    if (!toastMessage) return;
    const timer = window.setTimeout(() => setToastMessage(null), 2500);
    return () => window.clearTimeout(timer);
  }, [toastMessage]);

  React.useEffect(() => {
    if (paymentStatus === "success" || paymentStatus === "succeeded" || paymentStatus === "already_confirmed") {
      if (paymentSummary?.totalTokens) {
        setToastMessage(
          `Оплата подтверждена. Начислено ${formatAiTokenAmount(paymentSummary.totalTokens)} AI-токенов.`
        );
      } else {
        setToastMessage("Оплата подтверждена. AI-токены начислены.");
      }
      return;
    }

    if (paymentStatus === "preparing") {
      setToastMessage(
        paymentSummary?.totalTokens
          ? `Оплата подтверждена. ${formatAiTokenAmount(paymentSummary.totalTokens)} AI-токенов ожидают активации AI Studio.`
          : "Оплата подтверждена. AI-токены будут начислены после активации AI Studio."
      );
      return;
    }

    if (paymentStatus === "pending" || paymentStatus === "waiting_for_capture") {
      setToastMessage("Платёж ещё не подтверждён YooKassa. Если деньги списались, обновите страницу через несколько секунд.");
      return;
    }

    if (paymentStatus) {
      setToastMessage("Платёж не был подтверждён.");
    }
  }, [paymentStatus, paymentSummary]);

  React.useEffect(() => {
    setPaymentBannerVisible(Boolean(paymentStatus));
  }, [paymentStatus]);

  React.useEffect(() => {
    if (!paymentStatus || !searchParams.get("pay_order")) return;

    const params = new URLSearchParams(searchParams.toString());
    params.delete("pay_order");
    const nextUrl = params.toString() ? `${pathname}?${params.toString()}` : pathname;
    router.replace(nextUrl, { scroll: false });
  }, [pathname, paymentStatus, router, searchParams]);

  React.useEffect(() => {
    setChatThreadsState(chatThreads);
  }, [chatThreads]);

  React.useEffect(() => {
    setCurrentChatThreadId(activeChatThread?.id ?? activeChatThreadId);
    setChatMessages(activeChatThread?.messages ?? []);
    setChatModelId(activeChatThread?.modelCode || getDefaultModelId(initialModelCatalog.sections.chat));
    setPromptBySection((current) => ({
      ...current,
      chat: ""
    }));
  }, [activeChatThread, activeChatThreadId, initialModelCatalog.sections.chat]);

  React.useEffect(() => {
    setSelectionOpen(false);
    setSelectionField(null);
    setSelectionParamLabel(null);
    setGenerationProgress(0);
  }, [activeTab]);

  const showToast = React.useCallback((message: string) => {
    setToastMessage(message);
  }, []);

  const openPurchaseModal = React.useCallback(() => {
    setPurchaseModalOpen(true);
  }, []);

  const closePurchaseModal = React.useCallback(() => {
    setPurchaseConfirmPackage(null);
    setPurchaseModalOpen(false);
  }, []);

  const handlePurchasePackage = React.useCallback((tokenPackage: AiTokenPackageResponse) => {
    setPurchaseConfirmPackage(tokenPackage);
  }, []);

  const confirmPurchase = React.useCallback(async () => {
    if (!purchaseConfirmPackage) return;

    setPurchaseBusy(true);
    try {
      const response = await fetch("/api/ai/tokens/buy", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          packageCode: purchaseConfirmPackage.code,
          returnPath: window.location.pathname
        })
      });
      const payload = (await response.json().catch(() => null)) as
        | { ok?: boolean; confirmationUrl?: string; error?: string }
        | null;

      if (!response.ok || !payload?.ok || !payload.confirmationUrl) {
        throw new Error(payload?.error ?? "Не удалось перейти к оплате AI-токенов.");
      }

      setPurchaseConfirmPackage(null);
      setPurchaseModalOpen(false);
      openPaymentPage(payload.confirmationUrl);
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Не удалось перейти к оплате AI-токенов.");
    } finally {
      setPurchaseBusy(false);
    }
  }, [purchaseConfirmPackage, showToast]);

  const currentModels = React.useMemo(
    () => (activeSection && activeSection !== "chat" ? modelCatalog.sections[activeSection] ?? [] : []),
    [activeSection, modelCatalog]
  );
  const visibleModels = React.useMemo(
    () => currentModels.filter((model) => earlyAccess || !/preview|experimental/i.test(model.label)),
    [currentModels, earlyAccess]
  );
  const hasStudioAccessState =
    entitlements.hasAccess || aiTokenBalanceValue > 0 || pendingAiTokenBalanceValue > 0;
  const shouldShowPreparingState = isStudioPreparing && hasStudioAccessState;
  const requiresStudioActivation =
    !shouldShowPreparingState &&
    !entitlements.hasAccess &&
    aiTokenBalanceValue <= 0 &&
    pendingAiTokenBalanceValue <= 0;
  const selectedModel =
    activeSection && activeSection !== "chat"
      ? visibleModels.find((model) => model.id === selectedModelBySection[activeSection]) ?? visibleModels[0] ?? null
      : null;
  const chatModels = React.useMemo(
    () => (modelCatalog.sections.chat ?? []).filter((model) => earlyAccess || !/preview|experimental/i.test(model.label)),
    [modelCatalog.sections.chat, earlyAccess]
  );
  const selectedChatModel = chatModels.find((model) => model.id === chatModelId) ?? chatModels[0] ?? null;
  const currentPrompt = activeSection ? promptBySection[activeSection] : "";
  const referenceFiles = React.useMemo(
    () => (activeSection && activeSection !== "chat" ? referenceFilesBySection[activeSection] ?? [] : []),
    [activeSection, referenceFilesBySection]
  );
  const currentGenerationPreview =
    activeSection && activeSection !== "chat"
      ? latestGenerationBySection[activeSection] ?? null
      : null;
  const currentMediaConversation = React.useMemo(
    () => (activeSection && activeSection !== "chat" ? mediaConversationBySection[activeSection] ?? [] : []),
    [activeSection, mediaConversationBySection]
  );
  const mediaModelPrice =
    activeSection && activeSection !== "chat" && selectedModel
      ? resolveAiStudioGenerationCostTokens({
          section: activeSection,
          modelCode: selectedModel.id,
          modelPriceTokens: getModelPrice(selectedModel),
          parameters: selectedParamsBySection[activeSection],
          referenceImageCount: referenceFiles.filter((file) => file.kind === "image").length
        })
      : 0;
  const chatModelPrice = Math.max(1, Math.trunc(selectedChatModel?.priceTokens ?? 25));
  const canGenerateMedia = Boolean(
    !shouldShowPreparingState &&
      !requiresStudioActivation &&
      activeSection &&
      activeSection !== "chat" &&
      currentPrompt.trim().length >= 6 &&
      uploadingReferenceCount === 0 &&
      aiTokenBalanceValue >= mediaModelPrice &&
      !generationBusy
  );
  const canSendChat = Boolean(
    !shouldShowPreparingState &&
      !requiresStudioActivation &&
      activeTab === "chat" &&
      currentPrompt.trim().length >= 1 &&
      aiTokenBalanceValue >= chatModelPrice &&
      !chatBusy
  );
  const composerCost = activeSection && activeSection !== "chat"
    ? selectedModel
      ? mediaModelPrice
      : SECTION_COST_LABELS[activeSection]
    : 0;
  const mediaDisabledHint = shouldShowPreparingState
    ? "AI Studio подготавливается"
    : requiresStudioActivation
      ? "Генерация станет доступна после активации AI Studio"
      : activeSection && activeSection !== "chat" && aiTokenBalanceValue < mediaModelPrice
        ? `Недостаточно токенов: нужно ${formatAiTokenAmount(mediaModelPrice)}`
        : null;
  const chatDisabledHint = shouldShowPreparingState
    ? "AI Studio подготавливается"
    : requiresStudioActivation
      ? "Чтобы отправить сообщение, получите токены — кнопки выше"
      : aiTokenBalanceValue < chatModelPrice
        ? `Недостаточно токенов: нужно ${formatAiTokenAmount(chatModelPrice)}`
        : null;
  const toolbarParams = activeSection && activeSection !== "chat" ? MODEL_PARAM_PRESETS[activeSection] : [];
  const mediaBlockedAction: { label: string; onClick: () => void } | null = requiresStudioActivation
    ? { label: "Получить токены", onClick: () => setActivationModalOpen(true) }
    : !shouldShowPreparingState && modelWorkspaceSection && aiTokenBalanceValue < mediaModelPrice
      ? { label: "Пополнить токены", onClick: () => openPurchaseModal() }
      : null;
  const recentWorks = React.useMemo(() => {
    if (!modelWorkspaceSection) return [];
    const sessionIds = new Set(currentMediaConversation.map((item) => item.id));
    return history.filter(
      (item) =>
        item.section === modelWorkspaceSection &&
        (item.resultUrl || queuedGenerationIds.includes(item.id) || queuedResults[item.id]) &&
        !sessionIds.has(item.id) &&
        !failedQueuedIds.includes(item.id)
    );
  }, [currentMediaConversation, failedQueuedIds, history, modelWorkspaceSection, queuedGenerationIds, queuedResults]);
  // Newest first: this session's generations (including ones still running), then saved works.
  const mediaResultRows = React.useMemo<MediaResultRow[]>(
    () => [
      ...[...currentMediaConversation].reverse().map((item) => ({
        id: item.id,
        section: item.section,
        prompt: item.prompt,
        modelCode: item.modelCode,
        createdAt: item.createdAt,
        resultUrl: item.resultUrl,
        pending: item.status === "pending",
        song: withSongPatch(item.id, item.song)
      })),
      ...recentWorks.map((item) => ({
        id: item.id,
        section: item.section,
        prompt: item.prompt,
        modelCode: item.modelCode,
        createdAt: item.createdAt,
        resultUrl: queuedResults[item.id] ?? item.resultUrl,
        pending: queuedGenerationIds.includes(item.id),
        song: withSongPatch(item.id, queuedSongs[item.id] ?? item.song)
      }))
    ],
    [currentMediaConversation, queuedGenerationIds, queuedResults, queuedSongs, recentWorks, withSongPatch]
  );

  React.useEffect(() => {
    if (queuedGenerationIds.length === 0) return;
    let cancelled = false;

    const poll = async () => {
      if (queuePollBusyRef.current) return;
      queuePollBusyRef.current = true;
      try {
        for (const id of queuedGenerationIds) {
          const response = await fetch(`/api/ai/generations/${id}/status`, { cache: "no-store" }).catch(() => null);
          if (!response || cancelled) continue;
          const state = (await response.json().catch(() => null)) as
            | { status: "processing" }
            | { status: "completed"; resultUrl: string | null; song?: SongView }
            | { status: "failed"; error?: string; newBalance?: number | null }
            | { status: "missing" }
            | null;
          // Only a real answer settles it; 401, 429 or a network hiccup means "ask again".
          if (!state || cancelled || !["completed", "failed", "missing"].includes(state.status)) continue;

          setQueuedGenerationIds((current) => current.filter((item) => item !== id));
          if (state.status === "completed") {
            setQueuedResults((current) => ({ ...current, [id]: state.resultUrl }));
            const readySong = state.song;
            if (readySong) setQueuedSongs((current) => ({ ...current, [id]: readySong }));
            setMediaConversationBySection((current) =>
              Object.fromEntries(
                Object.entries(current).map(([section, items]) => [
                  section,
                  (items ?? []).map((item) =>
                    item.id === id ? { ...item, status: "ready" as const, resultUrl: state.resultUrl, song: state.song } : item
                  )
                ])
              )
            );
            showToast("Готово! Результат уже в ленте и в «Моих работах».");
          } else {
            setFailedQueuedIds((current) => [...current, id]);
            setMediaConversationBySection((current) =>
              Object.fromEntries(
                Object.entries(current).map(([section, items]) => [section, (items ?? []).filter((item) => item.id !== id)])
              )
            );
            if (state.status === "failed") {
              showToast(state.error ?? "Генерация не удалась. Токены вернули на баланс.");
              if (typeof state.newBalance === "number") setAiTokenBalanceValue(state.newBalance);
              void refreshUser(true);
            }
          }
        }
      } finally {
        queuePollBusyRef.current = false;
      }
    };

    const first = window.setTimeout(() => void poll(), 3000);
    const timer = window.setInterval(() => void poll(), 6000);
    return () => {
      cancelled = true;
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, [queuedGenerationIds, refreshUser, showToast]);
  const repeatPrompt = (prompt: string) =>
    setPromptBySection((current) => ({
      ...current,
      [modelWorkspaceSection ?? "image"]: prompt
    }));
  // «Изменить»: the picture goes into the composer as the photo to change; the artist writes what to fix.
  const editImageResult = React.useCallback(
    (row: MediaResultRow) => {
      if (!row.resultUrl || !GENERATION_ID_PATTERN.test(row.id)) return;
      setReferenceFilesBySection((current) => ({
        ...current,
        image: [
          {
            id: `generation:${row.id}`,
            name: "Картинка из студии",
            size: 0,
            kind: "image" as const,
            storageKey: "",
            url: row.resultUrl,
            generationId: row.id
          },
          ...current.image.filter((file) => !file.generationId)
        ].slice(0, 8)
      }));
      if (!imageModelCanEdit(selectedModelBySection.image)) {
        setSelectedModelBySection((current) => ({ ...current, image: DEFAULT_IMAGE_EDIT_MODEL_ID }));
      }
      setPromptBySection((current) => ({ ...current, image: "" }));
      showToast("Картинка прикреплена. Напишите, что в ней изменить.");
    },
    [selectedModelBySection.image, showToast]
  );
  // «Оживить»: the picture becomes the first frame of a clip on the video tab.
  const animateImageResult = React.useCallback(
    (row: MediaResultRow) => {
      if (!row.resultUrl || !GENERATION_ID_PATTERN.test(row.id)) return;
      setReferenceFilesBySection((current) => ({
        ...current,
        video: [
          {
            id: `generation:${row.id}`,
            name: "Картинка из студии",
            size: 0,
            kind: "image" as const,
            storageKey: "",
            url: row.resultUrl,
            generationId: row.id
          }
        ]
      }));
      setPromptBySection((current) => ({ ...current, video: "" }));
      window.history.pushState(null, "", "/dashboard/ai-studio/video");
      showToast("Картинка станет первым кадром. Опишите, что в ролике должно двигаться.");
    },
    [showToast]
  );
  // «Ремикс», like Suno: the song's words and style back in the composer, on a model that sings given lyrics.
  const remixSong = React.useCallback(
    (row: SongRow) => {
      const lyrics = row.song?.lyrics?.trim() ?? "";
      setPromptBySection((current) => ({ ...current, audio: lyrics || row.prompt }));
      setSelectedParamsBySection((current) => ({
        ...current,
        audio: {
          ...current.audio,
          Mode: lyrics ? "lyrics" : "describe",
          Type: "Песня",
          ...(row.song?.style ? { Style: row.song.style } : {})
        }
      }));
      if (lyrics && !LYRICS_MODEL_IDS.has(selectedModelBySection.audio)) {
        setSelectedModelBySection((current) => ({ ...current, audio: DEFAULT_LYRICS_MODEL_ID }));
      }
      showToast(lyrics ? "Текст в поле ввода: поправьте строчку и нажмите «Создать»." : "Описание в поле ввода: поправьте и создайте заново.");
    },
    [selectedModelBySection.audio, showToast]
  );
  const mediaComposerPrice = mediaModelPrice || (typeof composerCost === "number" ? composerCost : 0);
  // An expensive clip waits for «Создать за …» in the modal; the draft button makes it cheap instead.
  const [expensiveVideoTokens, setExpensiveVideoTokens] = React.useState<number | null>(null);
  const expensiveVideoApprovedRef = React.useRef(false);
  const handleGenerate = React.useCallback(async () => {
    if (shouldShowPreparingState) {
      showToast("AI Studio ещё подготавливается. Проверьте статус немного позже.");
      return;
    }
    if (requiresStudioActivation) {
      setActivationModalOpen(true);
      return;
    }
    if (!activeSection || activeSection === "chat" || !canGenerateMedia || generationBusy) return;
    if (activeSection === "video" && mediaModelPrice >= EXPENSIVE_VIDEO_TOKENS && !expensiveVideoApprovedRef.current) {
      setExpensiveVideoTokens(mediaModelPrice);
      return;
    }
    expensiveVideoApprovedRef.current = false;

    const modelId = selectedModel?.id ?? getDefaultModelId(currentModels);
    if (!modelId) return;

    const requestPrompt = currentPrompt.trim();
    const requestId = crypto.randomUUID();
    setGenerationBusy(true);
    setGenerationProgress(8);
    setMediaConversationBySection((current) => ({
      ...current,
      [activeSection]: [
        ...(current[activeSection] ?? []),
        {
          id: requestId,
          section: activeSection,
          prompt: requestPrompt,
          modelCode: modelId,
          createdAt: new Date().toISOString(),
          status: "pending",
          resultUrl: null
        }
      ]
    }));

    try {
      const presets = activeSection === "image" || activeSection === "video" ? presetsBySection[activeSection] : null;
      const payload: AiStudioGenerateRequest = {
        section: activeSection,
        prompt: buildAiStudioPrompt({
          prompt: requestPrompt,
          styleId: presets?.style ?? null,
          effectId: presets?.effect ?? null,
          referenceCount: referenceFiles.length
        }),
        modelId,
        parameters: activeSection ? selectedParamsBySection[activeSection] : {},
        referenceFiles: referenceFiles.map((file) => ({
          uploadId: file.generationId ? undefined : file.id,
          generationId: file.generationId,
          name: file.name,
          kind: file.kind,
          size: file.size,
          storageKey: file.storageKey,
          url: file.url ?? undefined
        })),
        mode: selectedMode,
        priority: selectedPriority,
        earlyAccess
      };

      const response = await fetch("/api/ai/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });

      const result = (await response.json().catch(() => null)) as AiStudioGenerateResponse | { error?: string } | null;
      if (!response.ok || !result || !("success" in result) || !result.success) {
        throw new Error((result && "error" in result ? result.error : null) ?? "Не удалось запустить генерацию.");
      }

      setAiTokenBalanceValue(result.newBalance ?? aiTokenBalanceValue);
      setGenerationProgress(100);
      const queuedGeneration = result.generation;
      if (queuedGeneration && isQueuedGenerationStatus(queuedGeneration.status) && !result.previewUrl) {
        // Paid and queued (songs, pictures, videos); the result arrives through the status polling below.
        setMediaConversationBySection((current) => ({
          ...current,
          [activeSection]: (current[activeSection] ?? []).map((item) =>
            item.id === requestId ? { ...item, id: queuedGeneration.id, createdAt: queuedGeneration.createdAt } : item
          )
        }));
        setQueuedGenerationIds((current) => [...current, queuedGeneration.id]);
        setPromptBySection((current) => ({ ...current, [activeSection]: "" }));
        showToast(
          activeSection === "video"
            ? "Видео в работе, обычно 1–5 минут. Можно закрыть страницу: готовое появится в архиве."
            : activeSection === "audio"
              ? "Песня в работе, обычно 1–3 минуты. Можно закрыть страницу: готовая появится в архиве."
              : "Картинка в работе. Можно закрыть страницу: готовая появится в архиве."
        );
        return;
      }
      if (result.previewUrl || result.generation?.resultUrl) {
        const nextGeneration =
          result.generation
            ? {
                ...result.generation,
                resultUrl: result.previewUrl ?? result.generation.resultUrl
              }
            : {
                // Not saved on the server: a local id, so downloads use the result URL as is.
                id: `local-${requestId}`,
                section: activeSection,
                modelCode: modelId,
                prompt: requestPrompt,
                resultUrl: result.previewUrl ?? null,
                createdAt: new Date().toISOString()
              };

        setLatestGenerationBySection((current) => ({
          ...current,
          [activeSection]: nextGeneration
        }));
        setMediaConversationBySection((current) => ({
          ...current,
          [activeSection]: (current[activeSection] ?? []).map((item) =>
            item.id === requestId
              ? {
                  id: nextGeneration.id,
                  section: activeSection,
                  prompt: nextGeneration.prompt,
                  modelCode: nextGeneration.modelCode,
                  createdAt: nextGeneration.createdAt,
                  status: "ready",
                  resultUrl: nextGeneration.resultUrl
                }
              : item
          )
        }));
      }
      setPromptBySection((current) => ({
        ...current,
        [activeSection]: ""
      }));
      showToast("Генерация добавлена в архив");
      await refreshUser(true);
    } catch (error) {
      setGenerationProgress(0);
      setMediaConversationBySection((current) => ({
        ...current,
        [activeSection]: (current[activeSection] ?? []).filter((item) => item.id !== requestId)
      }));
      showToast(error instanceof Error ? error.message : "Не удалось запустить генерацию.");
    } finally {
      setGenerationBusy(false);
      window.setTimeout(() => setGenerationProgress(0), 600);
    }
  }, [
    activeSection,
    aiTokenBalanceValue,
    canGenerateMedia,
    currentPrompt,
    earlyAccess,
    generationBusy,
    mediaModelPrice,
    requiresStudioActivation,
    shouldShowPreparingState,
    currentModels,
    presetsBySection,
    referenceFiles,
    refreshUser,
    router,
    selectedMode,
    selectedPriority,
    selectedModel?.id,
    selectedParamsBySection,
    showToast
  ]);

  const handleSendChatMessage = React.useCallback(async () => {
    if (shouldShowPreparingState) {
      showToast("AI Studio ещё подготавливается. Проверьте статус немного позже.");
      return;
    }
    if (requiresStudioActivation) {
      setActivationModalOpen(true);
      return;
    }
    if (activeTab !== "chat" || !canSendChat || chatBusy) return;
    const prompt = currentPrompt.trim();
    if (!prompt || !selectedChatModel) return;

    setChatBusy(true);
    setGenerationProgress(8);

    try {
      const payload = {
        threadId: currentChatThreadId,
        modelId: selectedChatModel.id,
        prompt
      };

      const response = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });

      const result = (await response.json().catch(() => null)) as
        | {
            success?: boolean;
            newBalance?: number;
            transactionId?: string;
            thread?: AiStudioChatThreadResponse;
            userMessage?: AiStudioChatMessageResponse;
            assistantMessage?: AiStudioChatMessageResponse;
            error?: string;
          }
        | null;

      if (!response.ok || !result?.success || !result.thread || !result.userMessage || !result.assistantMessage) {
        throw new Error(result?.error ?? "Не удалось отправить сообщение.");
      }

      setAiTokenBalanceValue(result.newBalance ?? aiTokenBalanceValue);
      setPromptBySection((current) => ({
        ...current,
        chat: ""
      }));
      setChatMessages((current) =>
        [...current, result.userMessage, result.assistantMessage].filter(Boolean) as AiStudioChatMessageResponse[]
      );
      setCurrentChatThreadId(result.thread.id);
      setChatThreadsState((current) => {
        const next = current.filter((item) => item.id !== result.thread?.id);
        return [result.thread as AiStudioChatThreadResponse, ...next];
      });
      setChatModelId(result.thread.modelCode);
      window.history.replaceState(null, "", `/dashboard/ai-studio/chat?chat=${result.thread.id}`);
      showToast("Сообщение отправлено");
      await refreshUser(true);
    } catch (error) {
      setGenerationProgress(0);
      showToast(error instanceof Error ? error.message : "Не удалось отправить сообщение.");
    } finally {
      setChatBusy(false);
      window.setTimeout(() => setGenerationProgress(0), 600);
    }
  }, [
    activeChatThreadId,
    currentChatThreadId,
    activeTab,
    aiTokenBalanceValue,
    canSendChat,
    chatBusy,
    currentPrompt,
    requiresStudioActivation,
    refreshUser,
    router,
    selectedChatModel,
    showToast
  ]);

  // Chats open in place: no server render of the whole page, just one small request for the thread.
  const [chatLoadingId, setChatLoadingId] = React.useState<string | null>(null);
  const openNewChat = React.useCallback(() => {
    setCurrentChatThreadId(null);
    setChatMessages([]);
    setPromptBySection((current) => ({ ...current, chat: "" }));
    window.history.pushState(null, "", "/dashboard/ai-studio/chat?chat=new");
  }, []);

  const selectChatThread = React.useCallback(
    async (threadId: string) => {
      if (threadId === currentChatThreadId) return;
      setCurrentChatThreadId(threadId);
      setChatMessages([]);
      setChatLoadingId(threadId);
      window.history.pushState(null, "", `/dashboard/ai-studio/chat?chat=${encodeURIComponent(threadId)}`);
      try {
        const response = await fetch(`/api/ai/chat?threadId=${encodeURIComponent(threadId)}`, { cache: "no-store" });
        const payload = (await response.json().catch(() => null)) as { thread?: AiStudioChatThreadPayload } | null;
        if (!response.ok || !payload?.thread) throw new Error("Не удалось открыть чат.");
        setChatMessages(payload.thread.messages ?? []);
        if (payload.thread.modelCode) setChatModelId(payload.thread.modelCode);
        setPromptBySection((current) => ({ ...current, chat: "" }));
      } catch (error) {
        showToast(error instanceof Error ? error.message : "Не удалось открыть чат.");
      } finally {
        setChatLoadingId(null);
      }
    },
    [currentChatThreadId, showToast]
  );

  const onChooseModel = (modelId: string) => {
    if (!activeSection) return;
    setSelectedModelBySection((current) => ({
      ...current,
      [activeSection]: modelId
    }));
    setSelectionOpen(false);
    setSelectionField(null);
    setSelectionParamLabel(null);
  };

  const onChooseFieldValue = (value: string) => {
    if (!activeSection) return;
    if (selectionField === "model") {
      if (activeSection === "chat") {
        setChatModelId(value);
        setSelectionOpen(false);
        setSelectionField(null);
        setSelectionParamLabel(null);
      } else {
        onChooseModel(
          visibleModels.find((model) => model.label === value || model.id === value)?.id ??
            selectedModel?.id ??
            value
        );
      }
      return;
    }

    if (selectionField === "mode") {
      setSelectedMode(value);
      setSelectionOpen(false);
      setSelectionField(null);
      setSelectionParamLabel(null);
      return;
    }

    if (selectionField === "priority") {
      setSelectedPriority(value);
      setSelectionOpen(false);
      setSelectionField(null);
      setSelectionParamLabel(null);
      return;
    }

    if (selectionField === "param" && selectionParamLabel) {
      setSelectedParamsBySection((current) => ({
        ...current,
        [activeSection]: {
          ...current[activeSection],
          [selectionParamLabel]: value
        }
      }));
      setSelectionOpen(false);
      setSelectionField(null);
      setSelectionParamLabel(null);
    }
  };


  const uploadReferenceFile = React.useCallback(async (section: "image" | "video" | "audio", file: File) => {
    const contentType = inferUploadContentType(file);
    const targetResponse = await fetch("/api/uploads/presigned", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fileName: sanitizeUploadFileName(file.name),
        contentType,
        kind: file.type.startsWith("audio/") ? "audio" : undefined
      })
    });

    const target = (await targetResponse.json().catch(() => null)) as PresignedUploadTarget | { error?: string } | null;
    if (!targetResponse.ok || !target || !("url" in target) || !target.url || !target.key) {
      throw new Error(
        target && "error" in target && typeof target.error === "string"
          ? target.error
          : "Не удалось получить ссылку для загрузки файла."
      );
    }

    if (target.mock) {
      throw new Error("Хранилище файлов не настроено. Проверьте S3/MinIO переменные окружения.");
    }

    const uploadResponse = await fetch(target.url, {
      method: target.method ?? "PUT",
      headers: {
        "Content-Type": contentType
      },
      body: file
    });

    if (!uploadResponse.ok) {
      throw new Error("Ошибка загрузки файла в хранилище.");
    }

    const saveResponse = await fetch("/api/ai/uploads", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        section,
        fileName: file.name,
        storageKey: target.key,
        mimeType: contentType,
        sizeBytes: file.size
      })
    });

    const saved = (await saveResponse.json().catch(() => null)) as AiUploadMutationResponse | { error?: string } | null;
    if (!saveResponse.ok || !saved || !("upload" in saved) || !saved.upload) {
      throw new Error(
        saved && "error" in saved && typeof saved.error === "string"
          ? saved.error
          : "Не удалось сохранить запись о загруженном файле."
      );
    }

    return saved.upload;
  }, []);

  const onPickReferenceFiles = React.useCallback(async (files: FileList | File[]) => {
    const accepted = Array.from(files).filter((file) => {
      const contentType = inferUploadContentType(file);
      return contentType.startsWith("image/") || contentType.startsWith("audio/");
    });

    if (accepted.length === 0) {
      showToast("Можно загружать только image и audio референсы.");
      return;
    }

    const section = activeSection;
    if (section !== "image" && section !== "video" && section !== "audio") return;

    // Video: one photo, the first frame of the clip. A new photo replaces the old one.
    if (section === "video") {
      const photo = accepted.find((file) => inferUploadContentType(file).startsWith("image/"));
      if (!photo) {
        showToast("К видео можно прикрепить только фото: оно станет первым кадром.");
        return;
      }
      setUploadingReferenceCount((current) => current + 1);
      try {
        const upload = await uploadReferenceFile(section, photo);
        setUploadsState((current) => [upload, ...current.filter((item) => item.id !== upload.id)].slice(0, 24));
        setReferenceFilesBySection((current) => ({
          ...current,
          video: [
            {
              id: upload.id,
              name: upload.fileName,
              size: upload.sizeBytes,
              kind: "image" as const,
              storageKey: upload.storageKey,
              url: upload.url
            }
          ]
        }));
        showToast(
          videoModelTakesImage(selectedModelBySection.video)
            ? "Фото станет первым кадром. Формат кадра возьмётся из фото."
            : "Фото загружено, но эта модель его не оживит. Выберите другую модель."
        );
      } catch (error) {
        showToast(error instanceof Error ? error.message : "Не удалось загрузить фото.");
      } finally {
        setUploadingReferenceCount((current) => Math.max(0, current - 1));
      }
      return;
    }

    // Songs: one reference track (MP3/WAV). It replaces the old one, switches to the model that
    // takes it and to «Свой текст», since that model sings the artist's own words.
    if (section === "audio") {
      const track = accepted.find((file) => {
        const type = inferUploadContentType(file);
        return type.startsWith("audio/") && /\.(mp3|wav)$/iu.test(file.name);
      });
      if (!track) {
        showToast("Прикрепите свой трек в MP3 или WAV — длиннее 15 секунд.");
        return;
      }
      setUploadingReferenceCount((current) => current + 1);
      try {
        const upload = await uploadReferenceFile(section, track);
        setUploadsState((current) => [upload, ...current.filter((item) => item.id !== upload.id)].slice(0, 24));
        setReferenceFilesBySection((current) => ({
          ...current,
          audio: [
            {
              id: upload.id,
              name: upload.fileName,
              size: upload.sizeBytes,
              kind: "audio" as const,
              storageKey: upload.storageKey,
              url: upload.url
            }
          ]
        }));
        setSelectedModelBySection((current) => ({ ...current, audio: REFERENCE_SONG_MODEL_ID }));
        setSelectedParamsBySection((current) => ({ ...current, audio: { ...current.audio, Mode: "lyrics" } }));
        showToast(`Трек загружен. Впишите свои слова (до ${REFERENCE_SONG_MAX_LYRICS} символов) — споём в его звучании.`);
      } catch (error) {
        showToast(error instanceof Error ? error.message : "Не удалось загрузить трек.");
      } finally {
        setUploadingReferenceCount((current) => Math.max(0, current - 1));
      }
      return;
    }

    const currentCount = referenceFilesBySection[section]?.length ?? 0;
    const availableSlots = Math.max(0, 8 - currentCount);
    if (availableSlots === 0) {
      showToast("Можно прикрепить не более 8 референсов.");
      return;
    }

    const queue = accepted.slice(0, availableSlots);
    setUploadingReferenceCount((current) => current + queue.length);

    try {
      const uploaded = await Promise.all(
        queue.map(async (file) => {
          const upload = await uploadReferenceFile(section, file);
          return {
            upload,
            reference: {
              id: upload.id,
              name: upload.fileName,
              size: upload.sizeBytes,
              kind: upload.mimeType.startsWith("audio/") ? ("audio" as const) : ("image" as const),
              storageKey: upload.storageKey,
              url: upload.url
            }
          };
        })
      );

      setUploadsState((current) => {
        const existing = new Set(current.map((item) => item.id));
        const next = [...uploaded.map((item) => item.upload).filter((item) => !existing.has(item.id)), ...current];
        return next.slice(0, 24);
      });
      setReferenceFilesBySection((current) => ({
        ...current,
        [section]: [...current[section], ...uploaded.map((item) => item.reference)].slice(0, 8)
      }));
      const switchModel =
        section === "image" &&
        uploaded.some((item) => item.reference.kind === "image") &&
        !imageModelCanEdit(selectedModelBySection.image);
      if (switchModel) {
        setSelectedModelBySection((current) => ({ ...current, image: DEFAULT_IMAGE_EDIT_MODEL_ID }));
      }
      showToast(
        switchModel
          ? "Фото загружено. Эта модель не работает с фото, поэтому выбрана Nano Banana."
          : queue.length === 1
            ? "Референс загружен"
            : `Загружено референсов: ${queue.length}`
      );
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Не удалось загрузить референс.");
    } finally {
      setUploadingReferenceCount((current) => Math.max(0, current - queue.length));
    }
  }, [activeSection, referenceFilesBySection, selectedModelBySection.image, selectedModelBySection.video, showToast, uploadReferenceFile]);

  const onRemoveReferenceFile = React.useCallback((id: string) => {
    const section = activeSection;
    if (section !== "image" && section !== "video" && section !== "audio") return;
    setReferenceFilesBySection((current) => ({
      ...current,
      [section]: current[section].filter((file) => file.id !== id)
    }));
    // Without the track the reference model has nothing to follow: back to the lyrics model.
    if (section === "audio") {
      setSelectedModelBySection((current) =>
        current.audio === REFERENCE_SONG_MODEL_ID ? { ...current, audio: DEFAULT_LYRICS_MODEL_ID } : current
      );
    }
  }, [activeSection]);

  const handleDeleteUpload = React.useCallback(async (uploadId: string) => {
    try {
      const response = await fetch(`/api/ai/uploads/${encodeURIComponent(uploadId)}`, {
        method: "DELETE"
      });
      const payload = (await response.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!response.ok || !payload?.ok) {
        throw new Error(payload?.error ?? "Не удалось удалить файл.");
      }

      setUploadsState((current) => current.filter((item) => item.id !== uploadId));
      setReferenceFilesBySection((current) => ({
        chat: current.chat,
        image: current.image.filter((file) => file.id !== uploadId),
        video: current.video.filter((file) => file.id !== uploadId),
        audio: current.audio.filter((file) => file.id !== uploadId)
      }));
      showToast("Файл удалён");
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Не удалось удалить файл.");
    }
  }, [showToast]);

  const handleOpenSubscription = React.useCallback(() => {
    setActivationModalOpen(false);
    router.push("/dashboard/subscription");
  }, [router]);

  const handleOpenTokenPurchase = React.useCallback(() => {
    setActivationModalOpen(false);
    openPurchaseModal();
  }, [openPurchaseModal]);

  const modelPickerOptions = (models: AiStudioModelOptionResponse[]): ModelPickerOption[] =>
    models.map((model) => ({
      id: model.id,
      label: model.label,
      description: getAiStudioModelHint(model.label),
      price: (() => {
        if (model.priceTokens == null) return null;
        // Songs cost by mode and length (Mureka writing its own words is dearer), so show the real price.
        const tokens =
          modelWorkspaceSection === "audio"
            ? resolveAiStudioGenerationCostTokens({
                section: "audio",
                modelCode: model.id,
                modelPriceTokens: model.priceTokens,
                parameters: selectedParamsBySection.audio
              })
            : modelWorkspaceSection === "image"
              ? resolveAiStudioGenerationCostTokens({
                  section: "image",
                  modelCode: model.id,
                  modelPriceTokens: model.priceTokens,
                  parameters: selectedParamsBySection.image,
                  referenceImageCount: referenceFiles.filter((file) => file.kind === "image").length
                })
              : model.priceTokens;
        return `${formatAiTokenAmount(tokens)} ток. ${formatTokenRub(tokens)}`;
      })()
    }));
  const setSectionParam = (section: AiStudioSection, key: string, value: string) =>
    setSelectedParamsBySection((current) => ({
      ...current,
      [section]: { ...current[section], [key]: value }
    }));
  const modelChipFor = (placement: "up" | "down") =>
    modelWorkspaceSection ? (
      <ModelPicker
        title={MODEL_PICKER_TITLES[modelWorkspaceSection]}
        priceNote={MODEL_PRICE_NOTES[modelWorkspaceSection]}
        options={modelPickerOptions(visibleModels)}
        value={selectedModel?.id ?? null}
        onSelect={(id) =>
          setSelectedModelBySection((current) => ({ ...current, [modelWorkspaceSection]: id }))
        }
        placement={placement}
      />
    ) : null;
  const modelChip = modelChipFor("up");
  const formatParam = toolbarParams.find((param) => param.label === "Format") ?? null;
  const setSectionPreset = (section: "image" | "video", kind: "style" | "effect", value: string) =>
    setPresetsBySection((current) => ({
      ...current,
      [section]: { ...current[section], [kind]: value === "none" ? null : value }
    }));
  const formatChips =
    modelWorkspaceSection && formatParam ? (
      <FormatChips
        label={getAiStudioParamGroupLabel(modelWorkspaceSection, "Format")}
        options={formatParam.options.map((option) => ({
          id: option,
          label: formatComposerParamChip("Format", option),
          aspect: parseAiStudioAspect(option)
        }))}
        value={selectedParamsBySection[modelWorkspaceSection].Format ?? null}
        onSelect={(value) => setSectionParam(modelWorkspaceSection, "Format", value)}
      />
    ) : null;
  const paramChips = modelWorkspaceSection ? (
      <>
        {toolbarParams
          .filter((param) => param.label !== "Format")
          .map((param) => {
            const groupLabel = getAiStudioParamGroupLabel(modelWorkspaceSection, param.label);
            const current = selectedParamsBySection[modelWorkspaceSection][param.label] ?? null;
            return (
              <ChipMenu
                key={param.label}
                title={groupLabel}
                label={current ? `${groupLabel}: ${getAiStudioParamOptionLabel(param.label, current)}` : groupLabel}
                items={param.options.map((option) => {
                  const videoParams = selectedParamsBySection.video;
                  const durationCost =
                    modelWorkspaceSection === "video" && selectedModel && (param.label === "Duration" || param.label === "Quality")
                      ? param.label === "Duration"
                        ? getAiStudioVideoDurationTokenCost(selectedModel.id, option, videoParams.Quality)
                        : getAiStudioVideoDurationTokenCost(selectedModel.id, videoParams.Duration ?? "5 sec", option)
                      : null;
                  return {
                    id: option,
                    label: getAiStudioParamOptionLabel(param.label, option),
                    description: getAiStudioParamOptionHint(param.label, option),
                    meta: durationCost != null ? `итого ${formatAiTokenAmount(durationCost)} ток. ${formatTokenRub(durationCost)}` : null
                  };
                })}
                value={current}
                onSelect={(value) => setSectionParam(modelWorkspaceSection, param.label, value)}
              />
            );
          })}
        {modelWorkspaceSection === "image" || modelWorkspaceSection === "video" ? (
          <>
            <ChipMenu
              title="Стиль"
              label={`Стиль: ${findAiStudioPreset(AI_STUDIO_STYLE_PRESETS, presetsBySection[modelWorkspaceSection].style)?.label ?? "свой"}`}
              items={[
                { id: "none", label: "Без стиля", description: "Только ваш запрос", meta: null },
                ...AI_STUDIO_STYLE_PRESETS.map((preset) => ({ id: preset.id, label: preset.label, description: null, meta: "бесплатно" }))
              ]}
              value={presetsBySection[modelWorkspaceSection].style ?? "none"}
              onSelect={(value) => setSectionPreset(modelWorkspaceSection, "style", value)}
            />
            <ChipMenu
              title="Эффект"
              label={`Эффект: ${findAiStudioPreset(AI_STUDIO_EFFECT_PRESETS, presetsBySection[modelWorkspaceSection].effect)?.label ?? "нет"}`}
              items={[
                { id: "none", label: "Без эффекта", description: null, meta: null },
                ...AI_STUDIO_EFFECT_PRESETS.map((preset) => ({ id: preset.id, label: preset.label, description: null, meta: "бесплатно" }))
              ]}
              value={presetsBySection[modelWorkspaceSection].effect ?? "none"}
              onSelect={(value) => setSectionPreset(modelWorkspaceSection, "effect", value)}
            />
          </>
        ) : null}
      </>
    ) : null;
  const composerControls = (
    <>
      {modelChip}
      {paramChips}
    </>
  );
  const mediaComposer = (
    <GptComposer
      value={currentPrompt}
      onChange={(value) =>
        setPromptBySection((current) => ({
          ...current,
          [modelWorkspaceSection ?? "image"]: value
        }))
      }
      placeholder={SECTION_PROMPTS[modelWorkspaceSection ?? "image"]}
      onSubmit={handleGenerate}
      canSubmit={canGenerateMedia}
      busy={generationBusy}
      chips={composerControls}
      topChips={formatChips}
      onAttach={onPickReferenceFiles}
      attachBusy={uploadingReferenceCount > 0}
      referenceFiles={referenceFiles}
      onRemoveReference={onRemoveReferenceFile}
      priceLabel={mediaComposerPrice > 0 ? `Итого: ${formatTokenCost(mediaComposerPrice)}` : null}
      blockedAction={mediaBlockedAction}
      progress={generationProgress}
      hint={generationBusy || mediaBlockedAction ? null : mediaDisabledHint}
    />
  );
  return (
    <>
      {/* Desktop: the studio fits the viewport and only its inner areas scroll, so nothing jumps. */}
      <div className="flex flex-col gap-4 pb-28 motion-safe:animate-[aiStudioEnter_160ms_cubic-bezier(0.22,1,0.36,1)] xl:h-[calc(100dvh-136px)] xl:pb-0">
        <div className="flex min-h-0 flex-1 flex-col gap-4 xl:overflow-y-auto">
          <section className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-3 rounded-[24px] border border-white/[0.08] bg-[#11131b] px-4 py-3">
            <div className="min-w-0">
              <h1 className="font-display text-[22px] font-bold leading-tight tracking-[-0.02em] text-white">AI Студия</h1>
              <p className="text-[12px] font-medium text-white/50">Обложки, клипы и музыка для релиза</p>
            </div>
            <nav
              aria-label="Инструменты AI Студии"
              className="flex w-full gap-1 overflow-x-auto rounded-2xl border border-white/[0.08] bg-black/20 p-1 sm:w-auto"
            >
              {WORKSPACE_TABS.map((tab) => {
                const isActive = activeTab === tab.id;
                const Icon = tab.icon;
                return (
                  <Link
                    key={tab.id}
                    href={`/dashboard/ai-studio/${tab.id}`}
                    scroll={false}
                    onClick={(event) => switchTool(event, tab.id)}
                    aria-current={isActive ? "page" : undefined}
                    className={cn(
                      "inline-flex h-10 flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-xl px-3 text-[13.5px] font-semibold transition-colors sm:flex-none sm:px-3.5",
                      isActive
                        ? "bg-[#7b61ff] text-white shadow-[0_8px_20px_-10px_rgba(123,97,255,0.95)]"
                        : "text-white/60 hover:bg-white/[0.05] hover:text-white"
                    )}
                  >
                    <Icon className="hidden h-4 w-4 sm:block" />
                    <span className="sm:hidden">{tab.id === "image" ? "Обложки" : tab.label}</span>
                    <span className="hidden sm:inline">{tab.label}</span>
                  </Link>
                );
              })}
            </nav>
            <div className="flex w-full items-center justify-between gap-2.5 sm:ml-auto sm:w-auto sm:justify-end">
              <Link
                href="/dashboard/ai-studio/archive"
                aria-current={isLibraryTab ? "page" : undefined}
                className={cn(
                  "inline-flex h-10 items-center gap-2 whitespace-nowrap rounded-xl border px-3.5 text-[13.5px] font-semibold transition-colors",
                  isLibraryTab
                    ? "border-[#8f7bff]/60 bg-[#7b61ff]/15 text-white"
                    : "border-white/[0.1] text-white/80 hover:bg-white/[0.05] hover:text-white"
                )}
              >
                <Archive className="h-4 w-4" />
                Мои работы
              </Link>
              <div
                title={
                  subscriptionTokens && subscriptionTokens.allowance > 0
                    ? `По подписке осталось ${formatAiTokenAmount(subscriptionTokens.remaining)} из ${formatAiTokenAmount(subscriptionTokens.allowance)}${formatTokenPeriodEnd(subscriptionTokens.periodEnd) ? `, обновятся ${formatTokenPeriodEnd(subscriptionTokens.periodEnd)}` : ""}`
                    : undefined
                }
                className="flex h-10 items-center gap-2 rounded-xl border border-[#7b61ff]/35 bg-[#7b61ff]/[0.12] pl-3 pr-1"
              >
                <Zap className="h-4 w-4 text-[#b9abff]" aria-hidden="true" />
                <span className="text-[15px] font-bold tabular-nums text-white">{formatAiTokenAmount(aiTokenBalanceValue)}</span>
                <span className="hidden text-[12.5px] text-[#c9c2f5] sm:inline">токенов</span>
                {pendingAiTokenBalanceValue > 0 ? (
                  <span className="text-[12.5px] text-amber-200">
                    +{formatAiTokenAmount(pendingAiTokenBalanceValue)} ожидают
                  </span>
                ) : null}
                <button
                  type="button"
                  onClick={openPurchaseModal}
                  className="ml-1 inline-flex h-8 items-center rounded-[9px] bg-[#7b61ff] px-3 text-[12.5px] font-semibold text-white transition hover:bg-[#7b61ff]"
                >
                  Пополнить
                </button>
              </div>
            </div>
          </section>

          {requiresStudioActivation && activeTab !== "archive" && activeTab !== "uploads" ? (
            <AiStudioActivationBanner
              section={activeSection ?? "image"}
              onOpenSubscription={handleOpenSubscription}
              onOpenTokenPurchase={handleOpenTokenPurchase}
            />
          ) : null}

          {isLibraryTab ? (
            <nav aria-label="Мои работы" className="flex gap-1 self-start rounded-2xl border border-white/[0.08] bg-[#11131b] p-1">
              {LIBRARY_TABS.map((tab) => (
                <Link
                  key={tab.id}
                  href={`/dashboard/ai-studio/${tab.id}`}
                  aria-current={activeTab === tab.id ? "page" : undefined}
                  className={cn(
                    "inline-flex h-9 items-center rounded-xl px-4 text-[13px] font-semibold transition-colors",
                    activeTab === tab.id ? "bg-white/[0.1] text-white" : "text-white/60 hover:text-white"
                  )}
                >
                  {tab.label}
                </Link>
              ))}
            </nav>
          ) : null}

          {paymentStatus && paymentBannerVisible ? (
            <PaymentStatusBanner
              status={paymentStatus}
              paymentSummary={paymentSummary}
              onClose={() => setPaymentBannerVisible(false)}
            />
          ) : null}

          {activeTab === "chat" ? (
            shouldShowPreparingState ? (
              <AiStudioPreparingState pendingTokens={pendingAiTokenBalanceValue} onRefresh={() => router.refresh()} />
            ) : (
              <ChatWorkspace
                userName={userName}
                chatThreads={chatThreadsState}
                activeChatThreadId={currentChatThreadId}
                onSelectChatThread={(threadId) => void selectChatThread(threadId)}
                loadingThreadId={chatLoadingId}
                modelLabel={selectedChatModel?.label ?? "GPT-4o"}
                modelPrice={chatModelPrice}
                aiTokenBalance={aiTokenBalanceValue}
                modelMenu={
                  <ModelPicker
                    title={MODEL_PICKER_TITLES.chat}
                    priceNote={MODEL_PRICE_NOTES.chat}
                    options={modelPickerOptions(chatModels)}
                    value={selectedChatModel?.id ?? null}
                    onSelect={setChatModelId}
                  />
                }
                onOpenModelSelector={() => {
                  setSelectionOpen(true);
                  setSelectionField("model");
                  setSelectionParamLabel(null);
                }}
                messages={chatMessages}
                prompt={currentPrompt}
                onPromptChange={(value) =>
                  setPromptBySection((current) => ({
                    ...current,
                    chat: value
                  }))
                }
                onSend={handleSendChatMessage}
                sending={chatBusy}
                canSend={canSendChat}
                progress={generationProgress}
                onNewChat={openNewChat}
                disabledHint={chatBusy ? null : chatDisabledHint}
              />
            )
          ) : null}

          {showModelWorkspace && shouldShowPreparingState ? (
            <section className="flex-1 overflow-y-auto rounded-[24px] border border-white/[0.06] bg-[#15161d] p-4 sm:p-6">
              <AiStudioPreparingState
                pendingTokens={pendingAiTokenBalanceValue}
                onRefresh={() => router.refresh()}
                compact
              />
            </section>
          ) : null}

          {showModelWorkspace && !shouldShowPreparingState && modelWorkspaceSection === "audio" ? (
            <section className="grid min-h-[640px] flex-1 overflow-hidden rounded-[24px] border border-white/[0.06] bg-[#15161d] lg:grid-cols-[400px_minmax(0,1fr)] xl:min-h-0">
              <MusicCreatePanel
                prompt={currentPrompt}
                onPromptChange={repeatPrompt}
                modelChip={modelChipFor("down")}
                styleValue={selectedParamsBySection.audio.Style ?? ""}
                onStyleChange={(value) => setSectionParam("audio", "Style", value)}
                instrumental={selectedParamsBySection.audio.Type === "Инструментал"}
                onInstrumentalChange={(value) => setSectionParam("audio", "Type", value ? "Инструментал" : "Песня")}
                lyricsMode={selectedParamsBySection.audio.Mode === "lyrics"}
                onLyricsModeChange={(value) => {
                  setSectionParam("audio", "Mode", value ? "lyrics" : "describe");
                  // Lyria and ElevenLabs do not sing given words exactly; Mureka has a lyrics field.
                  if (value && !LYRICS_MODEL_IDS.has(selectedModelBySection.audio)) {
                    setSelectedModelBySection((current) => ({ ...current, audio: DEFAULT_LYRICS_MODEL_ID }));
                    showToast("Для своего текста выбрана Mureka: она поёт слова точно как написано.");
                  }
                }}
                voice={selectedParamsBySection.audio.Voice ?? "auto"}
                onVoiceChange={(value) => setSectionParam("audio", "Voice", value)}
                length={selectedParamsBySection.audio.Length ?? "auto"}
                onLengthChange={(value) => setSectionParam("audio", "Length", value)}
                lyricsSupported={!/elevenlabs/u.test(selectedModel?.id ?? "")}
                onAttach={onPickReferenceFiles}
                attachBusy={uploadingReferenceCount > 0}
                referenceFiles={referenceFiles}
                onRemoveReference={onRemoveReferenceFile}
                price={mediaComposerPrice}
                canGenerate={canGenerateMedia}
                generationBusy={generationBusy}
                generationProgress={generationProgress}
                onGenerate={handleGenerate}
                blockedAction={mediaBlockedAction}
                hint={generationBusy || mediaBlockedAction ? null : mediaDisabledHint}
              />
              <SongList
                items={mediaResultRows}
                onRepeat={repeatPrompt}
                onRemix={remixSong}
                onSongChange={(id, patch) =>
                  setSongPatches((current) => ({ ...current, [id]: { ...current[id], ...patch } }))
                }
                onBalanceChange={setAiTokenBalanceValue}
                showToast={showToast}
              />
            </section>
          ) : null}

          {showModelWorkspace && !shouldShowPreparingState && modelWorkspaceSection !== "audio" ? (
            <section className="flex min-h-[72vh] flex-1 flex-col overflow-hidden rounded-[24px] border border-white/[0.06] bg-[#15161d] xl:min-h-0">
              {mediaResultRows.length > 0 ? (
                <>
                  <MediaChatFeed items={mediaResultRows} onRepeat={repeatPrompt} onEdit={editImageResult} onAnimate={animateImageResult} />
                  <div className="flex shrink-0 justify-center px-4 pb-4 pt-2 sm:px-6">{mediaComposer}</div>
                </>
              ) : (
                <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-4">
                  <div className="my-auto flex flex-col items-center py-8">
                    <h2 className="text-center font-display text-[34px] font-extrabold uppercase tracking-[-0.02em] text-white/90 sm:text-[44px]">
                      С чего начнём?
                    </h2>
                    <div className="mt-8 flex max-w-[920px] flex-wrap justify-center gap-2">
                      {SECTION_EXAMPLE_PROMPTS[modelWorkspaceSection ?? "image"].map((example) => (
                        <button
                          key={example}
                          type="button"
                          onClick={() => repeatPrompt(example)}
                          className="rounded-2xl bg-white/[0.05] px-3.5 py-2.5 text-[13px] font-medium text-white/70 transition hover:bg-white/[0.09] hover:text-white"
                        >
                          {example}
                        </button>
                      ))}
                    </div>
                    <div className="mt-3 flex w-full justify-center">{mediaComposer}</div>
                  </div>
                </div>
              )}
            </section>
          ) : null}

          {activeTab === "uploads" ? (
            shouldShowPreparingState ? (
              <AiStudioPreparingState pendingTokens={pendingAiTokenBalanceValue} onRefresh={() => router.refresh()} compact />
            ) : (
              <UploadsSection uploads={uploadsState} onDeleteUpload={handleDeleteUpload} />
            )
          ) : null}
          {activeTab === "archive" ? (
            shouldShowPreparingState ? (
              <AiStudioPreparingState pendingTokens={pendingAiTokenBalanceValue} onRefresh={() => router.refresh()} compact />
            ) : (
              <ArchiveSection history={history} />
            )
          ) : null}

          {activationModalOpen ? (
            <ActivationRequiredModal
              onClose={() => setActivationModalOpen(false)}
              onOpenSubscription={handleOpenSubscription}
              onOpenTokenPurchase={handleOpenTokenPurchase}
            />
          ) : null}

          {purchaseModalOpen ? (
            <TokenPurchaseModal
              balance={aiTokenBalanceValue}
              subscriptionTokens={subscriptionTokens}
              onClose={closePurchaseModal}
              onChoosePackage={handlePurchasePackage}
            />
          ) : null}

          {expensiveVideoTokens !== null ? (
            <ExpensiveVideoModal
              tokens={expensiveVideoTokens}
              draftTokens={getAiStudioVideoDurationTokenCost(
                getDefaultModelId(modelCatalog.sections.video),
                VIDEO_DRAFT_PARAMS.Duration,
                VIDEO_DRAFT_PARAMS.Quality
              )}
              onCancel={() => setExpensiveVideoTokens(null)}
              onDraft={() => {
                setExpensiveVideoTokens(null);
                setSelectedModelBySection((current) => ({
                  ...current,
                  video: getDefaultModelId(modelCatalog.sections.video)
                }));
                setSelectedParamsBySection((current) => ({
                  ...current,
                  video: { ...current.video, ...VIDEO_DRAFT_PARAMS }
                }));
                showToast("Выбран черновик. Нажмите «Создать», когда будете готовы.");
              }}
              onConfirm={() => {
                setExpensiveVideoTokens(null);
                expensiveVideoApprovedRef.current = true;
                void handleGenerate();
              }}
            />
          ) : null}
          {purchaseConfirmPackage ? (
            <PurchaseConfirmModal
              packageName={purchaseConfirmPackage.name}
              packageTokens={purchaseConfirmPackage.tokenAmount}
              packageBonusTokens={purchaseConfirmPackage.bonusTokens}
              packagePriceRub={purchaseConfirmPackage.priceRub}
              busy={purchaseBusy}
              onCancel={() => setPurchaseConfirmPackage(null)}
              onConfirm={() => {
                void confirmPurchase();
              }}
            />
          ) : null}

          {toastMessage ? <FloatingToast message={toastMessage} /> : null}

          {selectionOpen && (activeTab === "chat" || showModelWorkspace) ? (
            <SelectionPopover
              section={activeSection ?? "chat"}
              field={selectionField}
              label={selectionParamLabel}
          models={activeSection === "chat" ? chatModels : visibleModels}
          currentModelId={activeSection === "chat" ? chatModelId : selectedModel?.id ?? ""}
          currentParamValue={
            selectionParamLabel
              ? selectedParamsBySection[activeSection ?? "chat"][selectionParamLabel] ?? null
              : null
          }
          videoParams={selectedParamsBySection.video}
          onChooseValue={onChooseFieldValue}
          onClose={() => setSelectionOpen(false)}
        />
      ) : null}
        </div>
      </div>

      <style jsx global>{`
        @keyframes aiStudioEnter {
          from {
            opacity: 0;
            transform: translateY(6px);
          }
          to {
            opacity: 1;
            transform: translateY(0);
          }
        }
      `}</style>
    </>
  );
}

function AiStudioPreparingState({
  pendingTokens,
  onRefresh,
  compact = false
}: {
  pendingTokens: number;
  onRefresh: () => void;
  compact?: boolean;
}) {
  return (
    <div className={cn("grid place-items-center rounded-[24px] border border-dashed border-white/[0.08] bg-white/[0.02] px-6 text-center", compact ? "min-h-[420px]" : "min-h-[520px]")}>
      <div className="max-w-2xl space-y-4">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full border border-white/[0.08] bg-white/[0.04] text-white/60">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
        <div className="space-y-2">
          <div className="text-[24px] font-semibold text-white">Подготавливаем вашу AI Studio</div>
          <p className="text-[15px] leading-7 text-white/62">
            Мы уже получили ваш заказ. Сейчас автоматически выполняется подключение вычислительной инфраструктуры и
            подготовка вашей персональной AI-среды.
          </p>
        </div>
        <div className="grid gap-2 rounded-[24px] border border-white/[0.08] bg-white/[0.03] p-4 text-left text-[14px] text-white/72">
          <div>✓ AI-токены будут автоматически начислены</div>
          <div>✓ Все AI-инструменты станут доступны</div>
          <div>✓ Генерация начнёт работать без дополнительных действий</div>
        </div>
        <div className="grid gap-2 rounded-[24px] border border-white/[0.08] bg-white/[0.03] p-4 text-left text-[14px] text-white/72">
          <div className="flex items-center justify-between gap-3">
            <span>Статус AI Studio</span>
            <span className="text-amber-200">Подготовка</span>
          </div>
          <div className="flex items-center justify-between gap-3">
            <span>Ожидающие AI-токены</span>
            <span className="font-semibold text-white">{formatAiTokenAmount(pendingTokens)}</span>
          </div>
        </div>
        <p className="text-[13px] font-medium text-white/48">Мы автоматически уведомим вас сразу после завершения подготовки.</p>
        <Button onClick={onRefresh} className="h-11 px-5">
          Проверить статус
        </Button>
      </div>
    </div>
  );
}

const ACTIVATION_BANNER_TEXT: Record<AiStudioSection, string> = {
  chat: "Получите токены, чтобы писать AI-ассистенту",
  image: "Получите токены, чтобы создавать обложки и арт",
  video: "Получите токены, чтобы создавать видео",
  audio: "Получите токены, чтобы создавать биты и треки"
};

/** Compact strip: the workspace below must stay fully visible without scrolling. */
function AiStudioActivationBanner({
  section,
  onOpenSubscription,
  onOpenTokenPurchase
}: {
  section: AiStudioSection;
  onOpenSubscription: () => void;
  onOpenTokenPurchase: () => void;
}) {
  return (
    <section
      aria-label="Нет AI-токенов"
      className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl border border-[#8f7bff]/30 bg-[#151327] px-4 py-2.5"
    >
      <span className="inline-flex shrink-0 rounded-full bg-amber-300/[0.14] px-2.5 py-1 text-[12px] font-semibold text-amber-200">
        Нет токенов
      </span>
      <p className="min-w-0 flex-[1_1_260px] text-[13.5px] leading-5 text-white/75">
        <span className="font-semibold text-white">{ACTIVATION_BANNER_TEXT[section]}.</span>
      </p>
      <div className="flex shrink-0 gap-2">
        <button
          type="button"
          onClick={onOpenTokenPurchase}
          className="inline-flex h-9 items-center rounded-xl border border-white/[0.12] px-3.5 text-[13px] font-semibold text-white/85 transition hover:bg-white/[0.06] hover:text-white"
        >
          Купить токены
        </button>
        <button
          type="button"
          onClick={onOpenSubscription}
          className="inline-flex h-9 items-center rounded-full bg-[#7b61ff] px-3.5 text-[13px] font-semibold text-white transition hover:bg-[#7b61ff]"
        >
          Оформить подписку
        </button>
      </div>
    </section>
  );
}

function ActivationRequiredModal({
  onClose,
  onOpenSubscription,
  onOpenTokenPurchase
}: {
  onClose: () => void;
  onOpenSubscription: () => void;
  onOpenTokenPurchase: () => void;
}) {
  return (
    <div className="fixed inset-0 z-[60] bg-black/70 p-4 backdrop-blur-[2px]" onClick={onClose}>
      <div
        className="mx-auto mt-20 w-full max-w-2xl rounded-[24px] border border-white/[0.10] bg-[#10131a]/98 p-6 shadow-[0_18px_50px_-30px_rgba(0,0,0,0.84)]"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="text-[12px] font-semibold uppercase tracking-[0.16em] text-white/40">AI Studio</div>
            <h3 className="mt-1 text-[28px] font-semibold text-white">Начните создавать с AI Studio</h3>
            <p className="mt-3 max-w-xl text-[15px] leading-7 text-white/62">
              Для запуска генерации необходимо активировать доступ к AI Studio.
            </p>
            <p className="mt-2 max-w-xl text-[15px] leading-7 text-white/62">
              Вы можете оформить подписку или приобрести пакет AI-токенов. После активации будут доступны все
              AI-инструменты без дополнительных настроек.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full border border-white/[0.10] bg-white/[0.03] px-3 py-2 text-[13px] font-medium text-white/72 transition-[background-color,border-color,transform,color] duration-150 ease-out hover:-translate-y-0.5 hover:bg-white/[0.06] motion-reduce:transition-none"
          >
            Закрыть
          </button>
        </div>

        <div className="mt-6 grid gap-3 sm:grid-cols-2">
          <button
            type="button"
            onClick={onOpenSubscription}
            className="rounded-[24px] border border-white/[0.08] bg-white/[0.03] p-5 text-left transition-[background-color,border-color,transform] duration-150 ease-out hover:-translate-y-0.5 hover:border-white/[0.14] hover:bg-white/[0.05]"
          >
            <div className="text-[18px] font-semibold text-white">Оформить подписку</div>
            <div className="mt-2 text-[14px] leading-6 text-white/56">
              Перейти к тарифам и активировать доступ к AI Studio через подписку.
            </div>
          </button>
          <button
            type="button"
            onClick={onOpenTokenPurchase}
            className="rounded-[24px] border border-[#7b61ff]/28 bg-[#7b61ff]/10 p-5 text-left transition-[background-color,border-color,transform] duration-150 ease-out hover:-translate-y-0.5 hover:border-[#7b61ff]/42 hover:bg-[#7b61ff]/14"
          >
            <div className="text-[18px] font-semibold text-white">Купить AI-токены</div>
            <div className="mt-2 text-[14px] leading-6 text-white/60">
              Открыть покупку токенов и активировать генерацию изображений, видео, аудио и AI-чатов.
            </div>
          </button>
        </div>

        <div className="mt-5 text-[13px] font-medium text-white/44">
          После оформления заказа активация выполняется автоматически.
        </div>
      </div>
    </div>
  );
}

function AiStudioNotificationsSection({
  notifications
}: {
  notifications: NonNullable<AiStudioPageProps["notifications"]>;
}) {
  return (
    <section className="rounded-[24px] border border-white/[0.08] bg-[#10131a]/95 px-5 py-5">
      <div className="mb-4 flex items-center gap-2 text-[15px] font-semibold text-white">
        <Sparkles className="h-4 w-4 text-[#7b61ff]" />
        Обновления AI Studio
      </div>
      <div className="grid gap-3">
        {notifications.map((notification) => (
          <div key={notification.id} className="rounded-[24px] border border-white/[0.08] bg-white/[0.03] p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="text-[15px] font-semibold text-white">{notification.title}</div>
                <div className="mt-1 whitespace-pre-line text-[14px] leading-6 text-white/62">{notification.message}</div>
              </div>
              <div className="text-[12px] text-white/38">{formatDate(notification.createdAt)}</div>
            </div>
            {notification.ctaLabel && notification.ctaHref ? (
              <div className="mt-3">
                <Link
                  href={notification.ctaHref}
                  className="inline-flex items-center justify-center rounded-full border border-white/[0.10] bg-white/[0.03] px-4 py-2 text-[13px] font-medium text-white/80 transition-[background-color,border-color,transform] duration-150 ease-out hover:-translate-y-0.5 hover:border-white/[0.16] hover:bg-white/[0.05]"
                >
                  {notification.ctaLabel}
                </Link>
              </div>
            ) : null}
          </div>
        ))}
      </div>
    </section>
  );
}

function PaymentStatusBanner({
  status,
  paymentSummary,
  onClose
}: {
  status: NonNullable<AiStudioPageProps["paymentStatus"]>;
  paymentSummary?: AiStudioPageProps["paymentSummary"];
  onClose: () => void;
}) {
  const isSuccess = status === "success" || status === "succeeded" || status === "already_confirmed";
  const isPreparing = status === "preparing";
  const isPending = status === "pending" || status === "waiting_for_capture";
  const title = isSuccess
    ? "Оплата подтверждена"
    : isPreparing
      ? "Оплата успешно получена"
    : isPending
      ? "Платёж в обработке"
      : "Платёж не подтверждён";
  const description = isSuccess
    ? paymentSummary?.totalTokens
      ? `Пакет ${paymentSummary.packageName} оплачен. На баланс начислено ${formatAiTokenAmount(paymentSummary.totalTokens)} AI-токенов${paymentSummary.bonusTokens > 0 ? `, включая ${formatAiTokenAmount(paymentSummary.bonusTokens)} бонусных` : ""}.`
      : "AI-токены начислены на баланс. Можно продолжать работу в AI Студии."
    : isPreparing
      ? "Мы начали подготовку вашей AI-среды. После активации AI Studio токены будут начислены автоматически без дополнительных действий."
    : isPending
      ? "YooKassa ещё не прислала финальное подтверждение. Если деньги списались, обновите страницу через несколько секунд."
      : "YooKassa не подтвердила оплату. Попробуйте открыть покупку токенов ещё раз.";

  return (
    <div
      className={cn(
        "flex items-start justify-between gap-4 rounded-[24px] border px-5 py-4 shadow-[0_14px_36px_-26px_rgba(11,14,24,0.76)]",
        isSuccess
          ? "border-white/10 bg-white/[0.05]"
          : isPreparing
            ? "border-white/10 bg-white/[0.05]"
          : isPending
            ? "border-white/10 bg-white/[0.05]"
            : "border-white/10 bg-white/[0.05]"
      )}
    >
      <div className="flex min-w-0 items-start gap-3">
        <div
          className={cn(
            "mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border",
            isSuccess
              ? "border-white/10 bg-white/[0.05] text-emerald-200"
              : isPreparing
                ? "border-white/10 bg-white/[0.05] text-amber-200"
              : isPending
                ? "border-white/10 bg-white/[0.05] text-sky-200"
                : "border-white/10 bg-white/[0.05] text-rose-200"
          )}
        >
          {isSuccess ? <CheckCircle2 className="h-5 w-5" /> : isPreparing ? <Loader2 className="h-5 w-5 animate-spin" /> : isPending ? <Loader2 className="h-5 w-5 animate-spin" /> : <CircleAlert className="h-5 w-5" />}
        </div>
        <div className="min-w-0">
          <div className="text-[15px] font-semibold text-white">{title}</div>
          <p className="mt-1 max-w-3xl text-[14px] leading-6 text-white/68">{description}</p>
          {isPreparing ? (
            <div className="mt-3 grid gap-2 text-[13px] text-white/78">
              <div>✓ Оплата подтверждена</div>
              <div>⏳ Подготавливаем AI-инфраструктуру</div>
              <div>○ Начисление AI-токенов</div>
              <div>○ AI Studio готова к работе</div>
            </div>
          ) : null}
          {isSuccess && paymentSummary?.totalTokens ? (
            <div className="mt-3 flex flex-wrap items-center gap-2 text-[12px] font-medium text-white/80">
              <span className="rounded-full border border-white/[0.10] bg-white/[0.05] px-3 py-1.5">
                {paymentSummary.packageName}
              </span>
              <span className="rounded-full border border-emerald-300/20 bg-emerald-400/10 px-3 py-1.5 text-emerald-200">
                +{formatAiTokenAmount(paymentSummary.baseTokens)} токенов
              </span>
              {paymentSummary.bonusTokens > 0 ? (
                <span className="rounded-full border border-cyan-300/20 bg-cyan-400/10 px-3 py-1.5 text-cyan-200">
                  +{formatAiTokenAmount(paymentSummary.bonusTokens)} бонус
                </span>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
      <button
        type="button"
        onClick={onClose}
        className="shrink-0 rounded-full border border-white/[0.1] bg-white/[0.04] px-3 py-1.5 text-[13px] font-medium text-white/72 transition-[background-color,border-color,color] duration-150 ease-out hover:border-white/[0.16] hover:bg-white/[0.06] hover:text-white"
      >
        Скрыть
      </button>
    </div>
  );
}

function formatComposerParamChip(key: string, value: string): string {
  const label = getAiStudioParamOptionLabel(key, value);
  const hint = key === "Format" ? getAiStudioParamOptionHint(key, value) : null;
  return hint ? `${hint} ${value}` : label;
}

/** ChatGPT-style prompt box shared by the chat and the media tools. */
function GptComposer({
  value,
  onChange,
  placeholder,
  onSubmit,
  canSubmit,
  busy,
  chips,
  topChips,
  onAttach,
  attachBusy = false,
  referenceFiles = [],
  onRemoveReference,
  priceLabel,
  blockedAction,
  progress = 0,
  hint,
  submitOnEnter = false
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  onSubmit: () => void;
  canSubmit: boolean;
  busy: boolean;
  chips?: React.ReactNode;
  /** A row above the controls, e.g. the format buttons. */
  topChips?: React.ReactNode;
  onAttach?: (files: FileList | File[]) => void;
  attachBusy?: boolean;
  referenceFiles?: AiStudioReferenceFile[];
  onRemoveReference?: (id: string) => void;
  priceLabel?: string | null;
  blockedAction?: { label: string; onClick: () => void } | null;
  progress?: number;
  hint?: string | null;
  submitOnEnter?: boolean;
}) {
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);
  const rootRef = React.useRef<HTMLDivElement | null>(null);
  // Folds into one line (21st.dev «Ai chat input») and opens with the settings on focus or text.
  const [active, setActive] = React.useState(false);
  const expanded = active || value.trim().length > 0 || referenceFiles.length > 0 || busy;
  // «@» in the prompt opens the attached references: «@фото1» points the model at the first one.
  const mention = referenceFiles.length > 0 ? /(?:^|\s)@([\p{L}\d]*)$/u.exec(value) : null;
  const mentionOptions =
    mention && AI_STUDIO_REFERENCE_TAG.startsWith(mention[1].replace(/\d+$/u, "").toLowerCase())
      ? referenceFiles.map((file, index) => ({ file, tag: `@${AI_STUDIO_REFERENCE_TAG}${index + 1}` }))
      : [];
  const insertMention = (tag: string) => {
    onChange(value.replace(/@[\p{L}\d]*$/u, `${tag} `));
  };
  React.useEffect(() => {
    if (!active) return;
    const insideComposer = (target: EventTarget | null) =>
      target instanceof Node &&
      (rootRef.current?.contains(target) ||
        (target instanceof Element && target.closest("[data-composer-portal]") !== null) ||
        (target.parentElement?.closest("[data-composer-portal]") ?? null) !== null);
    const onPointer = (event: MouseEvent) => {
      if (!insideComposer(event.target)) setActive(false);
    };
    const onFocus = (event: FocusEvent) => {
      if (!insideComposer(event.target)) setActive(false);
    };
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("focusin", onFocus);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("focusin", onFocus);
    };
  }, [active]);

  const actionButton = blockedAction ? (
    <button
      type="button"
      onClick={blockedAction.onClick}
      aria-label={blockedAction.label}
      className={cn(
        "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-white text-[13.5px] font-semibold text-[#111218] transition hover:bg-white/85",
        expanded ? "px-4" : "px-2.5 sm:px-4"
      )}
    >
      <Zap className="h-4 w-4" aria-hidden="true" />
      <span className={expanded ? undefined : "hidden sm:inline"}>{blockedAction.label}</span>
    </button>
  ) : (
    <button
      type="button"
      onClick={onSubmit}
      disabled={!canSubmit || busy}
      aria-label="Отправить"
      className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#7b61ff] text-white transition hover:bg-[#8b55ff] disabled:cursor-not-allowed disabled:bg-white/15 disabled:text-white/45"
    >
      {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowUp className="h-[18px] w-[18px]" strokeWidth={2.6} />}
    </button>
  );

  return (
    <div className="w-full max-w-[820px]">
      <div
        ref={rootRef}
        onFocusCapture={() => setActive(true)}
        onMouseDown={() => setActive(true)}
        className={cn(
          "bg-[#1c1e28] px-2.5 shadow-[0_0_0_1px_rgba(255,255,255,0.07),0_12px_40px_-20px_rgba(0,0,0,0.8)] transition-[border-radius,padding,box-shadow] duration-200 ease-out motion-reduce:transition-none",
          expanded
            ? "rounded-[22px] pb-2.5 pt-2.5 shadow-[0_0_0_1px_rgba(255,255,255,0.14),0_12px_40px_-20px_rgba(0,0,0,0.8)]"
            : "rounded-[26px] py-1.5"
        )}
        onDragOver={onAttach ? (event) => event.preventDefault() : undefined}
        onDrop={
          onAttach
            ? (event) => {
                event.preventDefault();
                if (event.dataTransfer.files.length > 0) onAttach(event.dataTransfer.files);
              }
            : undefined
        }
      >
        {onAttach ? (
          <input
            ref={fileInputRef}
            type="file"
            hidden
            multiple
            accept="image/*,audio/*"
            onChange={(event) => {
              if (event.target.files && event.target.files.length > 0) onAttach(event.target.files);
              event.target.value = "";
            }}
          />
        ) : null}
        {referenceFiles.length > 0 ? (
          <div className="mb-1 flex flex-wrap gap-1.5 px-1">
            {referenceFiles.map((file, index) => (
              <span
                key={file.id}
                title={`Напишите @${AI_STUDIO_REFERENCE_TAG}${index + 1} в запросе, чтобы сослаться на это фото`}
                className="inline-flex h-8 items-center gap-1.5 rounded-full bg-white/[0.08] pl-1 pr-2.5 text-[12px] font-medium text-white/80"
              >
                {file.kind === "image" && file.url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={file.url} alt="" className="h-6 w-6 rounded-full object-cover" />
                ) : (
                  <span className="w-1" />
                )}
                <span className="font-semibold text-[#c9b8ff]">@{AI_STUDIO_REFERENCE_TAG}{index + 1}</span>
                <span className="max-w-[140px] truncate text-white/55">{file.name}</span>
                {onRemoveReference ? (
                  <button
                    type="button"
                    onClick={() => onRemoveReference(file.id)}
                    className="text-white/45 transition-colors hover:text-white"
                    aria-label={`Удалить ${file.name}`}
                  >
                    ×
                  </button>
                ) : null}
              </span>
            ))}
          </div>
        ) : null}
        {mentionOptions.length > 0 ? (
          <div
            role="listbox"
            aria-label="Референсы"
            className="mb-1.5 max-h-[220px] overflow-y-auto rounded-2xl border border-white/[0.1] bg-[#232532] p-1"
          >
            {mentionOptions.map(({ file, tag }) => (
              <button
                key={file.id}
                type="button"
                role="option"
                aria-selected={false}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => insertMention(tag)}
                className="flex w-full items-center gap-2.5 rounded-xl px-2 py-1.5 text-left transition hover:bg-white/[0.07]"
              >
                {file.kind === "image" && file.url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={file.url} alt="" className="h-9 w-9 rounded-lg object-cover" />
                ) : (
                  <span className="grid h-9 w-9 place-items-center rounded-lg bg-white/[0.06] text-[11px] text-white/50">
                    {file.kind === "audio" ? "аудио" : "фото"}
                  </span>
                )}
                <span className="min-w-0">
                  <span className="block text-[13.5px] font-semibold text-white">{tag}</span>
                  <span className="block truncate text-[12px] text-white/50">{file.name}</span>
                </span>
              </button>
            ))}
          </div>
        ) : null}
        <div className="flex items-end gap-2">
          <Textarea
            value={value}
            maxLength={CHAT_MAX_PROMPT_CHARS}
            rows={1}
            onChange={(event) => onChange(event.target.value)}
            onKeyDown={(event) => {
              if (!submitOnEnter) return;
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                if (canSubmit && !busy) onSubmit();
              }
            }}
            placeholder={placeholder}
            className={cn(
              "max-h-[220px] flex-1 resize-none border-0 bg-transparent px-2.5 text-[15.5px] leading-6 text-white shadow-none transition-[min-height] duration-200 ease-out placeholder:text-white/40 focus-visible:ring-0 motion-reduce:transition-none",
              expanded ? "min-h-[64px] py-1.5" : "min-h-[40px] py-2"
            )}
          />
          {expanded ? null : <div className="pb-0.5">{actionButton}</div>}
        </div>
        <div
          className={cn(
            "grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none",
            expanded ? "grid-rows-[1fr] opacity-100" : "pointer-events-none grid-rows-[0fr] opacity-0"
          )}
          aria-hidden={expanded ? undefined : true}
        >
          <div className="min-h-0 overflow-hidden">
            {topChips ? <div className="mt-1.5 px-1">{topChips}</div> : null}
            <div className="mt-1.5 flex flex-wrap items-center gap-1">
              {onAttach ? (
                <button
                  type="button"
                  tabIndex={expanded ? undefined : -1}
                  onClick={() => fileInputRef.current?.click()}
                  aria-label="Добавить референс"
                  title="Добавить референс"
                  className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-white/70 transition hover:bg-white/[0.08] hover:text-white"
                >
                  {attachBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-5 w-5" />}
                </button>
              ) : null}
              <div className="order-first flex w-full min-w-0 flex-wrap items-center gap-1 sm:order-none sm:w-auto sm:flex-[1_1_240px]">{chips}</div>
              <div className="ml-auto flex shrink-0 items-center gap-1">
                {priceLabel ? (
                  <span className="px-1 text-[12.5px] text-white/60">{priceLabel}</span>
                ) : null}
                {expanded ? actionButton : null}
              </div>
            </div>
          </div>
        </div>
        {busy || progress > 0 ? (
          <div className="mx-2 mt-2 h-0.5 overflow-hidden rounded-full bg-white/[0.08]">
            <div
              className="h-full rounded-full bg-white/70 transition-[width] duration-200 ease-out motion-reduce:transition-none"
              style={{ width: `${progress}%` }}
            />
          </div>
        ) : null}
      </div>
      {hint ? <p className="mt-2 text-center text-[12px] font-medium text-amber-200/80">{hint}</p> : null}
    </div>
  );
}

interface MediaResultRow {
  id: string;
  section: string;
  prompt: string;
  modelCode: string;
  createdAt: string;
  resultUrl: string | null;
  pending: boolean;
  song?: SongView;
}

/** «Generating» card from 21st.dev «Image Generation»: a dot grid with a soft glow and a size badge. */
function GeneratingCard({ section }: { section: string }) {
  const isVideo = section === "video";
  return (
    <div className="flex flex-col gap-2">
      <div
        className={cn(
          "relative w-full overflow-hidden rounded-[18px] border border-white/[0.06] bg-[#15171f]",
          isVideo ? "aspect-video max-w-[640px]" : "aspect-square max-w-[420px]"
        )}
        style={{
          backgroundImage: "radial-gradient(circle, rgba(255,255,255,0.16) 1px, transparent 1.6px)",
          backgroundSize: "16px 16px"
        }}
      >
        <div
          aria-hidden="true"
          className="absolute left-1/2 top-[45%] h-40 w-40 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#a78bfa]/35 blur-[50px] motion-safe:animate-pulse"
        />
        <span className="absolute right-3 top-3 rounded-lg bg-black/45 px-2 py-1 font-mono text-[12px] text-white/85">
          {getResultKindLabel(section)}
        </span>
      </div>
      <div role="status" className="text-[14px] font-semibold text-white/85">
        {isVideo ? "Создаём видео… обычно 1–5 минут" : "Создаём изображение…"}
      </div>
      {isVideo ? (
        <div className="text-[13px] text-white/50">Можно уйти со страницы: видео появится здесь и в «Моих работах».</div>
      ) : null}
    </div>
  );
}

/** Image / video as a chat: the request on the right, the result under it with «Скачать» and «Повторить». */
function MediaChatFeed({
  items,
  onRepeat,
  onEdit,
  onAnimate
}: {
  items: MediaResultRow[];
  onRepeat: (prompt: string) => void;
  onEdit?: (item: MediaResultRow) => void;
  /** «Оживить»: the picture as the first frame of a clip. */
  onAnimate?: (item: MediaResultRow) => void;
}) {
  const scrollRef = React.useRef<HTMLDivElement | null>(null);
  // Oldest at the top, newest right above the composer, like a chat.
  const ordered = React.useMemo(() => [...items].reverse(), [items]);
  const pendingCount = items.filter((item) => item.pending).length;
  React.useEffect(() => {
    const node = scrollRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [items.length, pendingCount]);

  return (
    <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto px-4 py-6 sm:px-6">
      <div className="mx-auto flex w-full max-w-[920px] flex-col gap-7">
        {ordered.map((item) => {
          const kind = getResultPreviewKind(item.resultUrl, item.section);
          return (
            <div key={item.id} className="flex flex-col gap-3">
              {item.prompt ? (
                <div className="flex justify-end">
                  <div className="max-w-[80%] whitespace-pre-wrap rounded-[20px] rounded-br-md bg-white/[0.08] px-4 py-2.5 text-[15px] leading-6 text-white">
                    {item.prompt}
                  </div>
                </div>
              ) : null}
              {item.pending ? (
                <GeneratingCard section={item.section} />
              ) : (
                <div className="flex flex-col gap-2.5">
                  {kind === "image" && item.resultUrl ? (
                    <a href={item.resultUrl} target="_blank" rel="noreferrer" className="block w-full max-w-[420px]">
                      <img
                        src={item.resultUrl}
                        alt={getResultKindLabel(item.section)}
                        loading="lazy"
                        className="w-full rounded-[18px] border border-white/[0.06] object-cover"
                      />
                    </a>
                  ) : kind === "video" && item.resultUrl ? (
                    <video
                      src={item.resultUrl}
                      controls
                      playsInline
                      preload="metadata"
                      className="aspect-video w-full max-w-[640px] rounded-[18px] bg-black object-contain"
                    />
                  ) : (
                    <div className="grid aspect-square w-full max-w-[260px] place-items-center rounded-[18px] bg-white/[0.04] text-[12px] text-white/45">
                      Нет предпросмотра
                    </div>
                  )}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="mr-1.5 text-[13px] text-white/55">
                      {getResultKindLabel(item.section)} · {formatResultTime(item.createdAt)}
                    </span>
                    {item.resultUrl ? (
                      <a
                        href={getResultDownloadHref(item.id, item.resultUrl)}
                        download={getResultDownloadName({ modelCode: item.modelCode, section: item.section }, item.resultUrl)}
                        className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/[0.12] bg-white/[0.04] px-3 text-[13px] font-medium text-white transition hover:bg-white/[0.08]"
                      >
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        Скачать
                      </a>
                    ) : null}
                    {item.prompt ? (
                      <button
                        type="button"
                        onClick={() => onRepeat(item.prompt)}
                        className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/[0.12] bg-white/[0.04] px-3 text-[13px] font-medium text-white transition hover:bg-white/[0.08]"
                      >
                        <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                        Повторить
                      </button>
                    ) : null}
                    {onEdit && kind === "image" && item.resultUrl && GENERATION_ID_PATTERN.test(item.id) ? (
                      <button
                        type="button"
                        onClick={() => onEdit(item)}
                        className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/[0.12] bg-white/[0.04] px-3 text-[13px] font-medium text-white transition hover:bg-white/[0.08]"
                      >
                        <Wand2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Изменить
                      </button>
                    ) : null}
                    {onAnimate && kind === "image" && item.resultUrl && GENERATION_ID_PATTERN.test(item.id) ? (
                      <button
                        type="button"
                        onClick={() => onAnimate(item)}
                        className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/[0.12] bg-white/[0.04] px-3 text-[13px] font-medium text-white transition hover:bg-white/[0.08]"
                      >
                        <Video className="h-3.5 w-3.5" aria-hidden="true" />
                        Оживить
                      </button>
                    ) : null}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

const MUSIC_PROMPT_LIMIT = 500;
const MUSIC_LYRICS_LIMIT = 3000;

const MUSIC_STYLE_SUGGESTIONS = [
  "поп",
  "хип-хоп",
  "трэп",
  "drill",
  "phonk",
  "r&b",
  "soul",
  "lo-fi",
  "house",
  "techno",
  "drum & bass",
  "рок",
  "инди",
  "акустика",
  "эмбиент",
  "synthwave",
  "hyperpop",
  "afrobeats",
  "reggaeton",
  "808",
  "мужской вокал",
  "женский вокал",
  "90 bpm",
  "120 bpm",
  "140 bpm",
  "мрачный",
  "летний",
  "меланхоличный",
  "энергичный",
  "гитара",
  "пианино",
  "синтезаторы"
];
const MUSIC_STYLE_PAGE = 8;

/** Music: the creation form on the left, Suno-style: description + free-text style with suggested tags. */
function MusicCreatePanel({
  prompt,
  onPromptChange,
  modelChip,
  styleValue,
  onStyleChange,
  instrumental,
  onInstrumentalChange,
  lyricsMode,
  onLyricsModeChange,
  voice,
  onVoiceChange,
  length,
  onLengthChange,
  lyricsSupported,
  onAttach,
  attachBusy,
  referenceFiles,
  onRemoveReference,
  price,
  canGenerate,
  generationBusy,
  generationProgress,
  onGenerate,
  blockedAction,
  hint
}: {
  prompt: string;
  onPromptChange: (value: string) => void;
  modelChip: React.ReactNode;
  styleValue: string;
  onStyleChange: (value: string) => void;
  instrumental: boolean;
  onInstrumentalChange: (value: boolean) => void;
  /** «Свой текст»: the main field holds the artist's lyrics, like Suno's Advanced mode. */
  lyricsMode: boolean;
  onLyricsModeChange: (value: boolean) => void;
  voice: string;
  onVoiceChange: (value: string) => void;
  length: string;
  onLengthChange: (value: string) => void;
  /** The chosen model sings the artist's own words. */
  lyricsSupported: boolean;
  onAttach: (files: FileList | File[]) => void;
  attachBusy: boolean;
  referenceFiles: AiStudioReferenceFile[];
  onRemoveReference: (id: string) => void;
  price: number;
  canGenerate: boolean;
  generationBusy: boolean;
  generationProgress: number;
  onGenerate: () => void;
  blockedAction: { label: string; onClick: () => void } | null;
  hint: string | null;
}) {
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);
  const [suggestionPage, setSuggestionPage] = React.useState(0);
  const usedTags = new Set(
    styleValue
      .split(",")
      .map((tag) => tag.trim().toLowerCase())
      .filter(Boolean)
  );
  const pageCount = Math.ceil(MUSIC_STYLE_SUGGESTIONS.length / MUSIC_STYLE_PAGE);
  const suggestions = MUSIC_STYLE_SUGGESTIONS.slice(
    (suggestionPage % pageCount) * MUSIC_STYLE_PAGE,
    (suggestionPage % pageCount) * MUSIC_STYLE_PAGE + MUSIC_STYLE_PAGE
  ).filter((tag) => !usedTags.has(tag));
  const addTag = (tag: string) => {
    const trimmed = styleValue.trim().replace(/,\s*$/u, "");
    onStyleChange(trimmed ? `${trimmed}, ${tag}` : tag);
  };

  return (
    <div className="flex min-h-0 flex-col gap-3 overflow-y-auto border-b border-white/[0.06] bg-[#0e0f14] p-3 lg:border-b-0 lg:border-r [&>*]:shrink-0">
      <input
        ref={fileInputRef}
        type="file"
        hidden
        multiple
        accept=".mp3,.wav,audio/mpeg,audio/wav"
        onChange={(event) => {
          if (event.target.files && event.target.files.length > 0) onAttach(event.target.files);
          event.target.value = "";
        }}
      />
      <div className="flex items-center justify-between gap-2 rounded-2xl bg-white/[0.04] px-2 py-1.5">
        <span className="px-2 text-[12px] font-semibold text-white/50">Модель</span>
        {modelChip}
      </div>

      <div role="tablist" aria-label="Как писать песню" className="grid grid-cols-2 gap-1 rounded-2xl bg-white/[0.04] p-1">
        {[
          { id: false, label: "Описание", hint: "AI сам напишет слова" },
          { id: true, label: "Свой текст", hint: "Споёт ваши слова" }
        ].map((option) => (
          <button
            key={option.label}
            type="button"
            role="tab"
            aria-selected={lyricsMode === option.id}
            onClick={() => onLyricsModeChange(option.id)}
            className={cn(
              "rounded-xl px-3 py-2 text-left transition",
              lyricsMode === option.id ? "bg-white/[0.12] text-white" : "text-white/60 hover:text-white"
            )}
          >
            <span className="block text-[13.5px] font-semibold">{option.label}</span>
            <span className="block text-[11.5px] text-white/45">{option.hint}</span>
          </button>
        ))}
      </div>

      <div className="flex min-h-[150px] flex-auto shrink-0 flex-col rounded-2xl bg-white/[0.04] p-3">
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="ai-studio-music-prompt" className="text-[14px] font-semibold text-white">
            {lyricsMode ? "Текст песни" : "Описание"}
          </label>
          {lyricsMode ? (
            <div className="flex gap-1">
              {["[Куплет]", "[Припев]", "[Бридж]"].map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => onPromptChange(`${prompt}${prompt && !prompt.endsWith("\n") ? "\n" : ""}${tag}\n`)}
                  className="h-7 rounded-full bg-white/[0.06] px-2.5 text-[11.5px] text-white/70 transition hover:bg-white/[0.12] hover:text-white"
                >
                  {tag}
                </button>
              ))}
            </div>
          ) : null}
        </div>
        <Textarea
          id="ai-studio-music-prompt"
          value={prompt}
          maxLength={lyricsMode ? MUSIC_LYRICS_LIMIT : MUSIC_PROMPT_LIMIT}
          onChange={(event) => onPromptChange(event.target.value)}
          placeholder={
            lyricsMode
              ? "[Куплет]\nПишите текст по строчке\nКаждую строку споёт вокал\n\n[Припев]\nПрипев, который повторится"
              : "О чём трек, настроение, история."
          }
          className={cn(
            "mt-2 flex-1 resize-none rounded-xl border-0 bg-black/25 px-3 py-2.5 text-[14.5px] leading-6 text-white shadow-none placeholder:text-white/35 focus-visible:ring-1 focus-visible:ring-white/15",
            lyricsMode ? "min-h-[200px]" : "min-h-[90px]"
          )}
        />
        <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-white/35">
          <span className={lyricsMode && !lyricsSupported ? "text-amber-200/85" : undefined}>
            {lyricsMode
              ? lyricsSupported
                ? instrumental
                  ? "Включено «Без слов»: текст не споётся"
                  : "Метки [Куплет], [Припев] — на отдельной строке"
                : "Эта модель не поёт свой текст: выберите Mureka, MiniMax или Lyria"
              : null}
          </span>
          <span className="tabular-nums">
            {prompt.length}/{lyricsMode ? MUSIC_LYRICS_LIMIT : MUSIC_PROMPT_LIMIT}
          </span>
        </div>
      </div>

      <div className="rounded-2xl bg-white/[0.04] p-3">
        <label htmlFor="ai-studio-music-style" className="text-[14px] font-semibold text-white">
          Стиль
        </label>
        <Textarea
          id="ai-studio-music-style"
          value={styleValue}
          maxLength={200}
          onChange={(event) => onStyleChange(event.target.value)}
          placeholder="phonk, мрачный, 808, мужской вокал, 140 bpm"
          className="mt-2 min-h-[56px] resize-none rounded-xl border-0 bg-black/25 px-3 py-2 text-[14px] leading-6 text-white shadow-none placeholder:text-white/30 focus-visible:ring-1 focus-visible:ring-white/15"
        />
        <div className="mt-2 flex items-center gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none]">
          <button
            type="button"
            onClick={() => setSuggestionPage((current) => current + 1)}
            aria-label="Другие подсказки"
            title="Другие подсказки"
            className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-white/[0.06] text-white/70 transition hover:bg-white/[0.1] hover:text-white"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
          {suggestions.map((tag) => (
            <button
              key={tag}
              type="button"
              onClick={() => addTag(tag)}
              className="h-8 shrink-0 whitespace-nowrap rounded-full bg-white/[0.06] px-3 text-[12.5px] text-white/80 transition hover:bg-white/[0.12] hover:text-white"
            >
              {tag}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-1.5 rounded-2xl bg-white/[0.04] p-2">
        {[
          {
            label: "Голос",
            value: voice,
            onChange: onVoiceChange,
            options: [
              { id: "auto", label: "Любой" },
              { id: "male", label: "Мужской" },
              { id: "female", label: "Женский" }
            ]
          },
          {
            label: "Длина",
            value: length,
            onChange: onLengthChange,
            options: [
              { id: "auto", label: "Авто" },
              { id: "60", label: "1 мин" },
              { id: "120", label: "2 мин" },
              { id: "180", label: "3 мин" }
            ]
          }
        ].map((row) => (
          <div key={row.label} className="flex items-center justify-between gap-2 px-1.5">
            <span className="text-[13px] text-white/70">{row.label}</span>
            <div role="radiogroup" aria-label={row.label} className="flex gap-0.5">
              {row.options.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  role="radio"
                  aria-checked={row.value === option.id}
                  onClick={() => row.onChange(option.id)}
                  className={cn(
                    "h-8 rounded-lg px-2.5 text-[12.5px] transition",
                    row.value === option.id ? "bg-white/[0.14] font-semibold text-white" : "text-white/50 hover:text-white"
                  )}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          role="switch"
          aria-checked={instrumental}
          onClick={() => onInstrumentalChange(!instrumental)}
          className={cn(
            "inline-flex h-9 items-center gap-2 rounded-full px-3.5 text-[13px] font-medium transition",
            instrumental ? "bg-white text-[#111218]" : "bg-white/[0.06] text-white/75 hover:bg-white/[0.1] hover:text-white"
          )}
        >
          Без слов
        </button>
        {/* Song models here take no reference: a file would be paid for and ignored. */}
        {MUSIC_REFERENCE_ENABLED ? (
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex h-9 items-center gap-1.5 rounded-full bg-white/[0.06] px-3.5 text-[13px] font-medium text-white/75 transition hover:bg-white/[0.1] hover:text-white"
          >
            {attachBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
            Свой трек как референс
          </button>
        ) : null}
      </div>
      {referenceFiles.length > 0 ? (
        <p className="text-[12px] leading-5 text-white/50">
          Звучание и подача — как в вашем треке, слова — из «Свой текст» (до {REFERENCE_SONG_MAX_LYRICS} символов).
        </p>
      ) : null}
      {referenceFiles.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {referenceFiles.map((file) => (
            <span key={file.id} className="inline-flex h-7 items-center gap-1.5 rounded-full bg-white/[0.08] px-2.5 text-[12px] text-white/80">
              <span className="max-w-[200px] truncate">{file.name}</span>
              <button
                type="button"
                onClick={() => onRemoveReference(file.id)}
                className="text-white/45 hover:text-white"
                aria-label={`Удалить ${file.name}`}
              >
                ×
              </button>
            </span>
          ))}
        </div>
      ) : null}

      <div className="mt-auto space-y-1.5">
        {blockedAction ? (
          <button
            type="button"
            onClick={blockedAction.onClick}
            className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-[#5b45e0] text-[15px] font-semibold text-white transition hover:bg-[#6b55f0]"
          >
            <Zap className="h-4 w-4" aria-hidden="true" />
            {blockedAction.label}
          </button>
        ) : (
          <button
            type="button"
            onClick={onGenerate}
            disabled={!canGenerate || generationBusy}
            className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-[#5b45e0] text-[15px] font-semibold text-white transition hover:bg-[#6b55f0] disabled:cursor-not-allowed disabled:bg-white/[0.06] disabled:text-white/45"
          >
            {generationBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Zap className="h-4 w-4" aria-hidden="true" />}
            {price > 0 ? (
              <span className="tabular-nums opacity-80">
                {formatAiTokenAmount(price)} ток. {formatTokenRub(price)}
              </span>
            ) : null}
            {generationBusy ? "Создаём…" : "Создать"}
          </button>
        )}
        {generationBusy || generationProgress > 0 ? (
          <div className="h-0.5 overflow-hidden rounded-full bg-white/[0.08]">
            <div className="h-full rounded-full bg-white/70 transition-[width] duration-200" style={{ width: `${generationProgress}%` }} />
          </div>
        ) : null}
        {hint ? <p className="text-center text-[12px] font-medium text-amber-200/80">{hint}</p> : null}
      </div>
    </div>
  );
}

function ToolbarDropdown({
  label,
  onClick,
  accent = false
}: {
  label: string;
  onClick: () => void;
  /** Model chip: tinted purple so it stands out from the parameter chips. */
  accent?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-[13px] font-medium transition-colors hover:bg-white/[0.08]",
        accent ? "text-white" : "text-white/65 hover:text-white"
      )}
    >
      <span>{label}</span>
      <ChevronDown className="h-3.5 w-3.5 text-white/44" />
    </button>
  );
}

function ToolbarToggle({
  label,
  checked,
  onToggle
}: {
  label: string;
  checked: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      className={cn(
        "inline-flex items-center gap-2 rounded-full border px-3 py-2 text-[13px] font-medium transition-[background-color,border-color,transform,color] duration-150 ease-out motion-reduce:transition-none",
        checked
          ? "border-[#7b61ff]/35 bg-[#7b61ff]/12 text-white"
          : "border-white/[0.10] bg-white/[0.03] text-white/72 hover:border-white/[0.16] hover:bg-white/[0.05]"
      )}
    >
      {label}
      <span className={cn("h-2.5 w-2.5 rounded-full", checked ? "bg-[#9fe9ff]" : "bg-white/25")} />
    </button>
  );
}

function SelectionPopover({
  section,
  field,
  label,
  models,
  currentModelId,
  currentParamValue,
  videoParams,
  onChooseValue,
  onClose
}: {
  section: AiStudioSection;
  field: "model" | "mode" | "priority" | "param" | null;
  label: string | null;
  models: AiStudioModelOptionResponse[];
  currentModelId: string;
  currentParamValue: string | null;
  videoParams: Record<string, string>;
  onChooseValue: (value: string) => void;
  onClose: () => void;
}) {
  type SelectionItem = {
    id: string;
    label: string;
    priceTokens?: number | null;
    provider?: string;
    supportsReference?: boolean;
    supportsAudio?: boolean;
    supportsVideo?: boolean;
    supportsImage?: boolean;
  };

  const content: SelectionItem[] =
    field === "model"
      ? models.map((model) => ({
          id: model.id,
          label: model.label,
          priceTokens: model.priceTokens ?? null,
          provider: model.provider,
          supportsReference: model.supportsReference,
          supportsAudio: model.supportsAudio,
          supportsVideo: model.supportsVideo,
          supportsImage: model.supportsImage
        }))
      : field === "mode"
        ? ([{ id: "Native", label: "Native" }, { id: "Priority", label: "Priority" }] satisfies SelectionItem[])
        : field === "priority"
          ? ([{ id: "Standard", label: "Standard" }, { id: "Priority", label: "Priority" }] satisfies SelectionItem[])
          : label
            ? ((MODEL_PARAM_PRESETS[section].find((item) => item.label === label)?.options ?? []).map(
                (item) => ({
                  id: item,
                  label: item,
                  priceTokens:
                    section === "video" && label === "Duration"
                      ? getAiStudioVideoDurationTokenCost(currentModelId, item, videoParams.Quality)
                      : section === "video" && label === "Quality"
                        ? getAiStudioVideoDurationTokenCost(currentModelId, videoParams.Duration ?? "5 sec", item)
                        : null
                })
              ) satisfies SelectionItem[])
            : [];

  const cheapestModelPrice = models.reduce<number | null>(
    (min, model) => (model.priceTokens != null && (min == null || model.priceTokens < min) ? model.priceTokens : min),
    null
  );

  return (
    <div className="fixed inset-0 z-50 bg-black/40 p-4 backdrop-blur-[1px]" onClick={onClose}>
      <div
        className="mx-auto mt-24 w-full max-w-2xl rounded-[24px] border border-white/[0.10] bg-[#131722] p-4 shadow-[0_18px_50px_-30px_rgba(0,0,0,0.84)]"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between">
          <div>
            <div className="text-[20px] font-bold text-white">
              {field === "model"
                ? "Выберите модель"
                : field === "param" && label
                  ? getAiStudioParamGroupLabel(section, label)
                  : "Настройки"}
            </div>
            {field === "model" ? (
              <p className="mt-1 text-[13px] text-white/55">
                Разные модели лучше справляются с разными задачами. Цена указана за одну генерацию.
              </p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full border border-white/[0.10] bg-white/[0.03] px-3 py-2 text-[13px] font-medium text-white/72"
          >
            Закрыть
          </button>
        </div>

        <div className={cn("grid gap-2", field === "model" || field === "param" ? "sm:grid-cols-2" : "sm:grid-cols-2")}>
          {field === "model"
              ? (content as SelectionItem[]).map((model) => (
                <button
                  key={model.id}
                  type="button"
                  onClick={() => onChooseValue(model.id)}
                  className={cn(
                    "rounded-2xl border p-4 text-left transition-[background-color,border-color,transform] duration-150 ease-out motion-reduce:transition-none",
                    currentModelId === model.id
                      ? "border-[#7b61ff]/45 bg-[#171b26]"
                      : "border-white/[0.08] bg-white/[0.03] hover:border-white/[0.14] hover:bg-white/[0.05]"
                  )}
                  >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[16px] font-bold text-white">{model.label}</span>
                    {currentModelId === model.id ? (
                      <span className="rounded-full bg-[#7b61ff] px-2 py-0.5 text-[11px] font-bold text-white">Выбрана</span>
                    ) : model.priceTokens != null && model.priceTokens === cheapestModelPrice && models.length > 1 ? (
                      <span className="rounded-full bg-white/[0.05] px-2 py-0.5 text-[11px] font-bold text-emerald-300">Самая дешёвая</span>
                    ) : null}
                  </div>
                  {getAiStudioModelHint(model.label) ? (
                    <div className="mt-1.5 text-[13px] leading-5 text-white/75">{getAiStudioModelHint(model.label)}</div>
                  ) : null}
                  <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-[12px] text-white/55">
                    <span>
                      <b className="font-bold text-white">{formatAiTokenAmount(model.priceTokens ?? 0)}</b> ток.{" "}
                      {formatTokenRub(model.priceTokens ?? 0)}
                    </span>
                    <span>{getModelInputs(model)}</span>
                  </div>
                </button>
              ))
            : field === "param"
              ? content.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onChooseValue(item.id)}
                    className={cn(
                      "rounded-2xl border p-4 text-left transition-[background-color,border-color,transform] duration-150 ease-out motion-reduce:transition-none",
                      currentParamValue === item.id
                        ? "border-[#7b61ff]/45 bg-[#171b26]"
                        : "border-white/[0.08] bg-white/[0.03] hover:border-white/[0.14] hover:bg-white/[0.05]"
                    )}
                  >
                    <div className="text-[16px] font-semibold text-white">
                      {label ? getAiStudioParamOptionLabel(label, item.id) : item.label}
                    </div>
                    {item.priceTokens != null || (label && getAiStudioParamOptionHint(label, item.id)) ? (
                      <div className="mt-1 text-[13px] font-medium text-white/55">
                        {item.priceTokens != null
                          ? formatTokenCost(item.priceTokens)
                          : label
                            ? getAiStudioParamOptionHint(label, item.id)
                            : null}
                      </div>
                    ) : null}
                  </button>
                ))
            : content.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onChooseValue(item.id)}
                  className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4 text-left text-[15px] font-medium text-white transition-[background-color,border-color,transform] duration-150 ease-out hover:-translate-y-0.5 hover:border-white/[0.14] hover:bg-white/[0.05] motion-reduce:transition-none"
                >
                  {item.label}
                </button>
              ))}
        </div>
      </div>
    </div>
  );
}

/** True after the first client render: portals must not render during SSR/hydration. */
function useMounted(): boolean {
  const [mounted, setMounted] = React.useState(false);
  React.useEffect(() => setMounted(true), []);
  return mounted;
}


/** What a sum buys, at the default models of each tab, so artists see value instead of numbers. */
const TOKEN_VALUE_EXAMPLES: Array<{ label: string; tokens: number }> = [
  { label: "обложек", tokens: 15 },
  { label: "песен", tokens: 50 },
  { label: "клипов по 5 сек", tokens: 160 }
];

function formatTokenPeriodEnd(value: string | null): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long" }).format(date);
}

/** Top-up of any sum from 500 ₽ (21st-style amount picker): presets, bonus and what it buys. */
function TokenPurchaseModal({
  balance,
  subscriptionTokens,
  onClose,
  onChoosePackage
}: {
  balance: number;
  subscriptionTokens: { allowance: number; remaining: number; periodEnd: string | null } | null;
  onClose: () => void;
  onChoosePackage: (tokenPackage: AiTokenPackageResponse) => void;
}) {
  const mounted = useMounted();
  const [amountText, setAmountText] = React.useState("1000");
  React.useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  const amount = Number(amountText.replace(/\D/gu, "") || "0");
  const topup = getAiTokenTopup(amount);
  const nextTier = [...AI_TOKEN_TOPUP_BONUS_TIERS].reverse().find((tier) => amount < tier.fromRub) ?? null;
  const periodEnd = formatTokenPeriodEnd(subscriptionTokens?.periodEnd ?? null);

  const choose = () => {
    if (!topup) return;
    onChoosePackage({
      id: `custom:${topup.rub}`,
      code: `custom:${topup.rub}`,
      name: formatRubCurrency(topup.rub),
      tokenAmount: topup.baseTokens,
      bonusTokens: topup.bonusTokens,
      priceRub: topup.rub,
      active: true
    });
  };

  // Rendered into <body> so the overlay also covers the dashboard top bar.
  if (!mounted) return null;
  return createPortal(
    <div
      className="fixed inset-0 z-[200] flex items-start justify-center overflow-y-auto bg-black/75 px-4 py-6 backdrop-blur-sm sm:items-center sm:py-10"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="token-purchase-title"
        className="relative w-full max-w-[440px] overflow-hidden rounded-[24px] border border-white/[0.09] bg-[#11131b] shadow-[0_40px_120px_-40px_rgba(0,0,0,0.95)]"
        onClick={(event) => event.stopPropagation()}
      >
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 top-0 h-40 bg-[radial-gradient(ellipse_at_top,rgba(123,97,255,0.28),transparent_70%)]"
        />
        <div className="relative px-5 pb-5 pt-5 sm:px-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 id="token-purchase-title" className="text-[21px] font-bold tracking-[-0.02em] text-white">
                Пополнить токены
              </h3>
              <p className="mt-1 text-[13px] text-white/55">
                Баланс: <span className="font-semibold tabular-nums text-white">{formatAiTokenAmount(balance)}</span> токенов
              </p>
              {subscriptionTokens && subscriptionTokens.allowance > 0 ? (
                <p className="mt-0.5 text-[12.5px] text-[#c9c2f5]">
                  Из них по подписке {formatAiTokenAmount(subscriptionTokens.remaining)} из{" "}
                  {formatAiTokenAmount(subscriptionTokens.allowance)}
                  {periodEnd ? `, обновятся ${periodEnd}` : ""}
                </p>
              ) : null}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Закрыть"
              className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-white/[0.08] bg-white/[0.04] text-white/70 transition hover:bg-white/[0.08] hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <label htmlFor="token-topup-amount" className="mt-5 block text-center text-[12.5px] font-medium text-white/50">
            Сумма пополнения
          </label>
          <div className="mt-1 flex items-baseline justify-center gap-2">
            <input
              id="token-topup-amount"
              inputMode="numeric"
              autoComplete="off"
              value={amountText}
              onChange={(event) => setAmountText(event.target.value.replace(/\D/gu, "").slice(0, 6))}
              className="w-[180px] border-b border-white/15 bg-transparent pb-1 text-center text-[44px] font-bold tabular-nums tracking-[-0.02em] text-white outline-none focus:border-[#8f7bff]"
            />
            <span className="text-[30px] font-bold text-white/40">₽</span>
          </div>

          <div className="mt-4 flex flex-wrap justify-center gap-1.5">
            {AI_TOKEN_TOPUP_PRESETS_RUB.map((preset) => {
              const selected = amount === preset;
              const bonus = getAiTokenTopup(preset)?.bonusPercent ?? 0;
              return (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setAmountText(String(preset))}
                  className={cn(
                    "inline-flex h-10 items-center gap-1.5 rounded-xl border px-3 text-[13.5px] font-semibold tabular-nums transition-colors",
                    selected
                      ? "border-[#8f7bff] bg-[#7b61ff]/20 text-white"
                      : "border-white/[0.1] bg-white/[0.03] text-white/75 hover:bg-white/[0.07] hover:text-white"
                  )}
                >
                  {new Intl.NumberFormat("ru-RU").format(preset)} ₽
                  {bonus > 0 ? <span className="text-[11.5px] font-bold text-emerald-300">+{bonus}%</span> : null}
                </button>
              );
            })}
          </div>

          <div className="mt-5 rounded-2xl border border-white/[0.08] bg-white/[0.03] px-4 py-3.5">
            {topup ? (
              <>
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-[13px] text-white/55">Вы получите</span>
                  <span className="text-[22px] font-bold tabular-nums text-white">
                    {formatAiTokenAmount(topup.totalTokens)} <span className="text-[13px] font-medium text-white/50">токенов</span>
                  </span>
                </div>
                {topup.bonusTokens > 0 ? (
                  <div className="mt-0.5 text-right text-[12.5px] font-semibold text-emerald-300">
                    включая бонус +{formatAiTokenAmount(topup.bonusTokens)} (+{topup.bonusPercent}%)
                  </div>
                ) : null}
                <div className="mt-2.5 border-t border-white/[0.07] pt-2.5 text-[12.5px] leading-5 text-white/60">
                  Хватит примерно на{" "}
                  {TOKEN_VALUE_EXAMPLES.map((example, index) => (
                    <React.Fragment key={example.label}>
                      {index > 0 ? (index === TOKEN_VALUE_EXAMPLES.length - 1 ? " или " : ", ") : null}
                      <span className="font-semibold text-white/85">
                        {formatAiTokenAmount(Math.floor(topup.totalTokens / example.tokens))} {example.label}
                      </span>
                    </React.Fragment>
                  ))}
                </div>
              </>
            ) : (
              <div className="text-[13px] text-amber-200/90">
                Пополнение — от {formatRubCurrency(AI_TOKEN_TOPUP_MIN_RUB)} до {formatRubCurrency(AI_TOKEN_TOPUP_MAX_RUB)}.
              </div>
            )}
          </div>

          {nextTier && topup ? (
            <p className="mt-2 text-center text-[12px] text-white/45">
              От {formatRubCurrency(nextTier.fromRub)} — бонус +{nextTier.percent}% токенов
            </p>
          ) : null}

          <button
            type="button"
            disabled={!topup}
            onClick={choose}
            className="mt-4 inline-flex h-12 w-full items-center justify-center rounded-full bg-[#7b61ff] text-[15px] font-semibold text-white transition hover:bg-[#7b61ff] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {topup ? `Пополнить на ${formatRubCurrency(topup.rub)}` : "Укажите сумму"}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

/** Before an expensive clip: the price in rubles and a cheap draft to try the idea first. */
function ExpensiveVideoModal({
  tokens,
  draftTokens,
  onCancel,
  onDraft,
  onConfirm
}: {
  tokens: number;
  draftTokens: number | null;
  onCancel: () => void;
  onDraft: () => void;
  onConfirm: () => void;
}) {
  const mounted = useMounted();
  if (!mounted) return null;
  return createPortal(
    <div className="fixed inset-0 z-[210] overflow-y-auto bg-black/72 p-4 pt-[max(env(safe-area-inset-top),1rem)] pb-[calc(env(safe-area-inset-bottom)+1rem)] backdrop-blur-[4px] sm:grid sm:place-items-center">
      <div className="flex min-h-full items-end sm:min-h-0 sm:items-center sm:justify-center">
        <div className="relative w-full max-w-md rounded-[24px] border border-white/[0.10] bg-[#10131a] p-5 shadow-[0_16px_42px_-28px_rgba(0,0,0,0.82)]">
          <h4 className="text-[18px] font-semibold text-white">Это видео стоит {formatTokenCost(tokens)}</h4>
          <p className="mt-3 text-[14px] leading-6 text-white/60">
            Сначала попробуйте идею черновиком
            {draftTokens ? ` за ${formatTokenCost(draftTokens)}` : ""}: 5 секунд в 480p. Понравится — сделаете в высоком
            качестве.
          </p>
          <div className="mt-5 flex flex-col gap-2">
            <button
              type="button"
              onClick={onDraft}
              className="w-full rounded-xl bg-white px-4 py-2.5 text-[14px] font-semibold text-[#111218] transition hover:bg-white/90"
            >
              Сначала черновик
            </button>
            <button
              type="button"
              onClick={onConfirm}
              className="w-full rounded-xl border border-white/[0.12] bg-white/[0.04] px-4 py-2.5 text-[14px] font-medium text-white transition hover:bg-white/[0.08]"
            >
              Создать за {formatTokenRub(tokens).replace(/^≈\s*/u, "")}
            </button>
            <button type="button" onClick={onCancel} className="mt-1 text-[13px] text-white/45 transition hover:text-white/75">
              Отмена
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}

function PurchaseConfirmModal({
  packageName,
  packageTokens,
  packageBonusTokens,
  packagePriceRub,
  busy,
  onCancel,
  onConfirm
}: {
  packageName: string;
  packageTokens: number;
  packageBonusTokens: number;
  packagePriceRub: number;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const mounted = useMounted();
  // Portal + higher layer: it opens on top of the token packages modal.
  if (!mounted) return null;
  return createPortal(
    <div className="fixed inset-0 z-[210] overflow-y-auto bg-black/72 p-4 pt-[max(env(safe-area-inset-top),1rem)] pb-[calc(env(safe-area-inset-bottom)+1rem)] backdrop-blur-[4px] sm:grid sm:place-items-center">
      <div className="flex min-h-full items-end sm:min-h-0 sm:items-center sm:justify-center">
        <div className="relative w-full max-w-md rounded-[24px] border border-white/[0.10] bg-[#10131a] p-5 shadow-[0_16px_42px_-28px_rgba(0,0,0,0.82)]">
        <div className="flex items-center gap-2 text-white">
          <CheckCircle2 className="h-5 w-5 text-emerald-300" />
          <h4 className="text-[18px] font-semibold">Подтвердить покупку?</h4>
        </div>
        <p className="mt-3 text-[14px] text-white/60">
          {packageName} · {formatAiTokenAmount(packageTokens + packageBonusTokens)} токенов ·{" "}
          {formatRubCurrency(packagePriceRub)}
        </p>
        {packageBonusTokens > 0 ? (
          <p className="mt-1 text-[13px] text-emerald-200/90">
            Бонус: +{formatAiTokenAmount(packageBonusTokens)} токенов
          </p>
        ) : null}
        <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={onCancel}
            className="w-full rounded-xl border border-white/[0.12] bg-white/[0.03] px-4 py-2 text-[14px] text-white/80 transition-[background-color,border-color,transform] duration-150 ease-out hover:-translate-y-0.5 hover:bg-white/[0.06] motion-reduce:transition-none sm:w-auto"
          >
            Отмена
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#7b61ff] px-4 py-2 text-[14px] font-semibold text-white transition-[background-color,transform] duration-150 ease-out hover:-translate-y-0.5 hover:bg-[#8b4ff7] disabled:opacity-50 motion-reduce:transition-none sm:w-auto"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            Подтвердить
          </button>
        </div>
      </div>
      </div>
    </div>,
    document.body
  );
}

function FloatingToast({ message }: { message: string }) {
  return (
    <div className="fixed bottom-5 right-5 z-[70] rounded-2xl border border-emerald-400/25 bg-emerald-500/10 px-4 py-3 text-[13px] font-medium text-emerald-50 shadow-[0_18px_36px_-24px_rgba(16,185,129,0.55)]">
      {message}
    </div>
  );
}

function isSameLocalDay(value: string, now: Date): boolean {
  const date = new Date(value);
  return (
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  );
}

function ChatHistoryPanel({
  chatThreads,
  loadingThreadId,
  activeChatThreadId,
  onNewChat,
  onSelectChatThread
}: {
  chatThreads: AiStudioChatThreadResponse[];
  loadingThreadId: string | null;
  activeChatThreadId: string | null;
  onNewChat: () => void;
  onSelectChatThread: (threadId: string) => void;
}) {
  const [query, setQuery] = React.useState("");
  const normalizedQuery = query.trim().toLowerCase();
  const filteredThreads = normalizedQuery
    ? chatThreads.filter((thread) => thread.title.toLowerCase().includes(normalizedQuery))
    : chatThreads;
  const now = new Date();
  const today = filteredThreads.filter((thread) => isSameLocalDay(thread.lastMessageAt ?? thread.createdAt, now));
  const earlier = filteredThreads.filter((thread) => !isSameLocalDay(thread.lastMessageAt ?? thread.createdAt, now));

  const renderThread = (thread: AiStudioChatThreadResponse) => (
    <button
      key={thread.id}
      type="button"
      onClick={() => onSelectChatThread(thread.id)}
      className={cn(
        "w-full rounded-xl px-3 py-2 text-left transition-colors",
        activeChatThreadId === thread.id ? "bg-white/[0.08]" : "hover:bg-white/[0.05]"
      )}
    >
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-white">{thread.title}</span>
        {loadingThreadId === thread.id ? <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-white/50" /> : null}
      </div>
      <div className="mt-0.5 truncate text-[11px] text-white/40">
        {formatDate(thread.lastMessageAt ?? thread.createdAt)}
      </div>
    </button>
  );

  return (
    <aside className="flex max-h-[300px] min-h-0 flex-col border-b border-white/[0.06] bg-[#0e0f14] p-2.5 lg:max-h-none lg:border-b-0 lg:border-r">
      <button
        type="button"
        onClick={onNewChat}
        className="flex h-11 shrink-0 items-center justify-center gap-2 rounded-2xl bg-[#5b45e0] text-[14px] font-semibold text-white transition hover:bg-[#6b55f0]"
      >
        <Plus className="h-4 w-4" />
        Новый чат
      </button>
      <label className="sr-only" htmlFor="ai-studio-chat-search">
        Поиск по чатам
      </label>
      <input
        id="ai-studio-chat-search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Поиск…"
        className="mb-2 mt-2 h-10 w-full shrink-0 rounded-xl bg-white/[0.04] px-3 text-[13.5px] text-white outline-none placeholder:text-white/35 focus:bg-white/[0.06]"
      />
      <div className="min-h-0 flex-1 overflow-y-auto">
        {filteredThreads.length === 0 ? (
          <p className="px-3 py-3 text-[12px] leading-5 text-white/45">Здесь появится история диалогов.</p>
        ) : (
          <>
            {today.length > 0 ? (
              <>
                <div className="px-3 pb-1 pt-2 text-[11px] font-semibold text-white/35">Сегодня</div>
                {today.map(renderThread)}
              </>
            ) : null}
            {earlier.length > 0 ? (
              <>
                <div className="px-3 pb-1 pt-2 text-[11px] font-semibold text-white/35">Ранее</div>
                {earlier.map(renderThread)}
              </>
            ) : null}
          </>
        )}
      </div>
    </aside>
  );
}

/** Prompt composer in the spirit of 21st.dev "Prompt Composer with Model Selector". */
function ChatComposer({
  prompt,
  onPromptChange,
  onSend,
  canSend,
  sending,
  modelLabel,
  modelPrice,
  onOpenModelSelector,
  disabledHint,
  modelMenu
}: {
  modelMenu?: React.ReactNode;
  prompt: string;
  onPromptChange: (value: string) => void;
  onSend: () => void;
  canSend: boolean;
  sending: boolean;
  modelLabel: string;
  modelPrice: number;
  onOpenModelSelector: () => void;
  disabledHint?: string | null;
}) {
  return (
    <GptComposer
      value={prompt}
      onChange={onPromptChange}
      placeholder="Спросите что-нибудь…"
      onSubmit={onSend}
      canSubmit={canSend}
      busy={sending}
      chips={modelMenu ?? <ToolbarDropdown label={modelLabel} onClick={onOpenModelSelector} accent />}
      priceLabel={formatTokenCost(modelPrice)}
      hint={disabledHint}
      submitOnEnter
    />
  );
}

function ChatWorkspace({
  userName,
  chatThreads,
  activeChatThreadId,
  onSelectChatThread,
  modelLabel,
  modelPrice,
  onOpenModelSelector,
  messages,
  prompt,
  onPromptChange,
  onSend,
  sending,
  canSend,
  onNewChat,
  disabledHint,
  loadingThreadId = null,
  modelMenu
}: {
  loadingThreadId?: string | null;
  modelMenu?: React.ReactNode;
  userName: string;
  chatThreads: AiStudioChatThreadResponse[];
  activeChatThreadId: string | null;
  onSelectChatThread: (threadId: string) => void;
  modelLabel: string;
  modelPrice: number;
  aiTokenBalance: number;
  onOpenModelSelector: () => void;
  messages: AiStudioChatMessageResponse[];
  prompt: string;
  onPromptChange: (value: string) => void;
  onSend: () => void;
  sending: boolean;
  canSend: boolean;
  progress: number;
  onNewChat: () => void;
  disabledHint?: string | null;
}) {
  const messagesRef = React.useRef<HTMLDivElement | null>(null);
  const [copiedId, setCopiedId] = React.useState<string | null>(null);
  // Keep the latest message in view without scrolling the whole page.
  React.useEffect(() => {
    const node = messagesRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [messages.length, sending]);

  const firstName = userName.trim().split(/\s+/u)[0] ?? "";
  const composer = (
    <ChatComposer
      modelMenu={modelMenu}
      prompt={prompt}
      onPromptChange={onPromptChange}
      onSend={onSend}
      canSend={canSend}
      sending={sending}
      modelLabel={modelLabel}
      modelPrice={modelPrice}
      onOpenModelSelector={onOpenModelSelector}
      disabledHint={disabledHint}
    />
  );

  return (
    <section className="grid min-h-[72vh] flex-1 overflow-hidden rounded-[24px] border border-white/[0.06] bg-[#15161d] lg:grid-cols-[240px_minmax(0,1fr)] xl:min-h-0">
      <ChatHistoryPanel
        chatThreads={chatThreads}
        loadingThreadId={loadingThreadId}
        activeChatThreadId={activeChatThreadId}
        onNewChat={onNewChat}
        onSelectChatThread={onSelectChatThread}
      />

      <div className="flex min-h-0 min-w-0 flex-col">
        {messages.length === 0 ? (
          // Empty chat: greeting, centered composer and suggestions (21st.dev "Prompt Input with Suggestions").
          <div className="flex flex-1 flex-col items-center justify-center px-4 pb-10 pt-[22vh]">
            <h2 className="text-center font-display text-[34px] font-extrabold uppercase tracking-[-0.02em] text-white/90 sm:text-[44px]">
              Чем помочь{firstName ? `, ${firstName}` : ""}?
            </h2>
            <div className="mt-6 flex w-full justify-center">{composer}</div>
            <div className="mt-4 flex max-w-[920px] flex-wrap justify-center gap-2">
              {CHAT_EXAMPLE_PROMPTS.map((example) => (
                <button
                  key={example}
                  type="button"
                  onClick={() => onPromptChange(example)}
                  className="rounded-full border border-white/[0.1] px-3.5 py-2 text-[13px] font-medium text-white/70 transition hover:bg-white/[0.06] hover:text-white"
                >
                  {example}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <>
            {/* Message thread (21st.dev "Message Thread"): assistant without bubbles, user in purple. */}
            <div ref={messagesRef} className="min-h-0 flex-1 overflow-y-auto px-4 py-6 sm:px-6">
              <div className="mx-auto flex max-w-[920px] flex-col gap-7">
                {messages.map((message) =>
                  message.role === "user" ? (
                    <div key={message.id} className="flex justify-end">
                      <div className="max-w-[80%] whitespace-pre-wrap rounded-[20px] rounded-br-md bg-[#2a2c38] px-4 py-3 text-[15.5px] leading-7 text-white">
                        {message.content}
                      </div>
                    </div>
                  ) : (
                    <div key={message.id} className="min-w-0">
                      <div className="min-w-0">
                        <div className="whitespace-pre-wrap text-[16px] leading-[1.75] text-white/90">{message.content}</div>
                        <button
                          type="button"
                          onClick={() => {
                            void navigator.clipboard?.writeText(message.content).then(() => {
                              setCopiedId(message.id);
                              window.setTimeout(() => setCopiedId((current) => (current === message.id ? null : current)), 1500);
                            });
                          }}
                          className="mt-2 inline-flex h-8 items-center rounded-lg border border-white/[0.1] px-2.5 text-[12.5px] font-medium text-white/60 transition hover:bg-white/[0.06] hover:text-white"
                        >
                          {copiedId === message.id ? "Скопировано" : "Копировать"}
                        </button>
                      </div>
                    </div>
                  )
                )}
                {sending ? (
                  <div className="flex items-center gap-3 text-[13px] text-white/50">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Думаю над ответом…
                  </div>
                ) : null}
              </div>
            </div>
            <div className="flex shrink-0 justify-center px-4 pb-4 pt-2 sm:px-6">{composer}</div>
          </>
        )}
      </div>
    </section>
  );
}

function getResultPreviewKind(
  resultUrl: string | null,
  section?: AiStudioSection | string | null
): "image" | "audio" | "video" | "html" | "text" | "unknown" {
  if (!resultUrl) return "unknown";
  if (resultUrl.startsWith("data:image/")) return "image";
  if (resultUrl.startsWith("data:audio/")) return "audio";
  if (resultUrl.startsWith("data:video/")) return "video";
  if (resultUrl.startsWith("data:text/html")) return "html";
  if (resultUrl.startsWith("data:text/plain")) return "text";
  const normalized = resultUrl.toLowerCase();
  if (/\.(png|jpe?g|webp|gif|avif|svg)(?:\?|#|$)/u.test(normalized)) return "image";
  if (/\.(mp3|wav|ogg|m4a|flac|aac)(?:\?|#|$)/u.test(normalized)) return "audio";
  if (/\.(mp4|webm|mov|m4v)(?:\?|#|$)/u.test(normalized)) return "video";
  if (section === "image") return "image";
  if (section === "audio") return "audio";
  if (section === "video") return "video";
  return "unknown";
}

function decodeDataTextUrl(resultUrl: string | null): string {
  if (!resultUrl || !resultUrl.startsWith("data:text/plain")) return "";
  const commaIndex = resultUrl.indexOf(",");
  if (commaIndex < 0) return "";
  return decodeURIComponent(resultUrl.slice(commaIndex + 1));
}

const GENERATION_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

/** Downloads go through our site (our stored copy, or fal's file passed through us for older results). */
function getResultDownloadHref(generationId: string, resultUrl: string | null): string | undefined {
  if (!resultUrl) return undefined;
  if (resultUrl.startsWith("/api/ai/generations/")) return `${resultUrl.split("?")[0]}?download=1`;
  if (/^https:\/\//iu.test(resultUrl) && GENERATION_ID_PATTERN.test(generationId)) {
    return `/api/ai/generations/${generationId}/file?download=1`;
  }
  return resultUrl;
}

function getResultDownloadName(generation: { modelCode: string; section: string }, resultUrl: string | null): string {
  const kind = getResultPreviewKind(resultUrl, generation.section);
  const extension =
    kind === "image"
      ? "png"
      : kind === "audio"
        ? "wav"
        : kind === "video"
          ? "mp4"
          : kind === "html"
            ? "html"
            : kind === "text"
              ? "txt"
              : "bin";
  return `icecreammusic-${generation.section === "audio" ? "audio" : generation.section === "video" ? "video" : "image"}.${extension}`;
}

function GenerationPreviewCard({
  generation,
  compact = false
}: {
  generation: AiStudioPreviewGeneration;
  compact?: boolean;
}) {
  const kind = getResultPreviewKind(generation.resultUrl, generation.section);

  if (compact) {
    return (
      <div className="space-y-3">
        <div className="overflow-hidden rounded-[24px] border border-white/[0.08] bg-black/20 shadow-[0_20px_50px_-38px_rgba(0,0,0,0.85)]">
          {kind === "image" ? (
            <img src={generation.resultUrl ?? undefined} alt={generation.prompt} className="h-full w-full object-cover" />
          ) : kind === "audio" ? (
            <div className="flex min-h-[180px] items-center justify-center p-6">
              <audio controls src={generation.resultUrl ?? undefined} className="w-full" />
            </div>
          ) : kind === "video" ? (
            <video
              controls
              playsInline
              src={generation.resultUrl ?? undefined}
              className="h-full max-h-[72vh] w-full bg-black object-contain"
            />
          ) : kind === "html" ? (
            <iframe
              src={generation.resultUrl ?? undefined}
              className="h-[420px] w-full border-0"
              title={generation.prompt}
            />
          ) : kind === "text" ? (
            <div className="p-4">
              <pre className="whitespace-pre-wrap rounded-[18px] border border-white/[0.08] bg-white/[0.03] p-4 text-[14px] leading-6 text-white/82">
                {decodeDataTextUrl(generation.resultUrl)}
              </pre>
            </div>
          ) : (
            <div className="flex min-h-[220px] items-center justify-center p-8 text-white/70">
              Предпросмотр недоступен
            </div>
          )}
        </div>

        {generation.resultUrl ? (
          <div className="flex flex-wrap gap-2">
            <a
              href={generation.resultUrl}
              target="_blank"
              rel="noreferrer"
              className="rounded-full border border-white/[0.10] bg-white/[0.03] px-4 py-2 text-[13px] font-medium text-white/80 transition-[background-color,border-color,transform] duration-150 ease-out hover:-translate-y-0.5 hover:border-white/[0.16] hover:bg-white/[0.05] motion-reduce:transition-none"
            >
              Открыть
            </a>
            <a
              href={getResultDownloadHref(generation.id, generation.resultUrl)}
              download={getResultDownloadName(generation, generation.resultUrl)}
              className="rounded-full border border-white/[0.10] bg-white/[0.03] px-4 py-2 text-[13px] font-medium text-white/80 transition-[background-color,border-color,transform] duration-150 ease-out hover:-translate-y-0.5 hover:border-white/[0.16] hover:bg-white/[0.05] motion-reduce:transition-none"
            >
              Скачать
            </a>
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,0.7fr)]">
      <div className="overflow-hidden rounded-[24px] border border-white/[0.08] bg-black/20">
        {kind === "image" ? (
          <img src={generation.resultUrl ?? undefined} alt={generation.prompt} className="h-full w-full object-cover" />
        ) : kind === "audio" ? (
          <div className="flex min-h-[420px] items-center justify-center p-8">
            <audio controls src={generation.resultUrl ?? undefined} className="w-full max-w-xl" />
          </div>
        ) : kind === "video" ? (
          <video
            controls
            playsInline
            src={generation.resultUrl ?? undefined}
            className="h-[520px] w-full bg-black object-contain"
          />
        ) : kind === "html" ? (
          <iframe
            src={generation.resultUrl ?? undefined}
            className="h-[520px] w-full border-0"
            title={`${generation.modelCode} preview`}
          />
        ) : kind === "text" ? (
          <div className="min-h-[420px] p-5">
            <pre className="whitespace-pre-wrap rounded-[24px] border border-white/[0.08] bg-white/[0.03] p-4 text-[14px] leading-6 text-white/82">
              {decodeDataTextUrl(generation.resultUrl)}
            </pre>
          </div>
        ) : (
          <div className="flex min-h-[420px] items-center justify-center p-8 text-white/70">
            Предпросмотр недоступен
          </div>
        )}
      </div>
      <div className="space-y-4 rounded-[24px] border border-white/[0.08] bg-white/[0.03] p-5">
        <div>
          <div className="text-[12px] font-semibold uppercase tracking-[0.16em] text-white/40">Результат</div>
          <div className="mt-2 text-[22px] font-semibold text-white">{generation.modelCode}</div>
          <p className="mt-2 text-[14px] leading-6 text-white/62">{generation.prompt}</p>
        </div>
        <div className="grid gap-2 text-[13px] text-white/56">
          <div>Статус: готово</div>
          <div>Дата: {formatDate(generation.createdAt)}</div>
        </div>
        <div className="flex flex-wrap gap-2">
          {generation.resultUrl ? (
            <>
              <a
                href={generation.resultUrl}
                target="_blank"
                rel="noreferrer"
                className="rounded-full border border-white/[0.10] bg-white/[0.03] px-4 py-2 text-[13px] font-medium text-white/80 transition-[background-color,border-color,transform] duration-150 ease-out hover:-translate-y-0.5 hover:border-white/[0.16] hover:bg-white/[0.05] motion-reduce:transition-none"
              >
                Открыть
              </a>
              <a
                href={getResultDownloadHref(generation.id, generation.resultUrl)}
                download={getResultDownloadName(generation, generation.resultUrl)}
                className="rounded-full border border-white/[0.10] bg-white/[0.03] px-4 py-2 text-[13px] font-medium text-white/80 transition-[background-color,border-color,transform] duration-150 ease-out hover:-translate-y-0.5 hover:border-white/[0.16] hover:bg-white/[0.05] motion-reduce:transition-none"
              >
                Скачать
              </a>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function UploadsSection({
  uploads,
  onDeleteUpload
}: {
  uploads: AiStudioUploadItem[];
  onDeleteUpload: (uploadId: string) => void;
}) {
  if (uploads.length === 0) {
    return (
      <DashboardEmptyState
        title="Загрузок пока нет"
        description="Изображения, аудио и видео-референсы появятся здесь после первой загрузки в AI Studio."
      />
    );
  }

  return (
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {uploads.map((upload) => (
        <Card key={upload.id} className="overflow-hidden p-0">
          <div className="flex aspect-[16/9] items-center justify-center bg-[linear-gradient(135deg,rgba(123,97,255,0.14),rgba(34,211,238,0.08))]">
            {upload.url && upload.mimeType.startsWith("image/") ? (
              <img src={upload.url} alt={upload.fileName} className="h-full w-full object-cover" />
            ) : upload.url && upload.mimeType.startsWith("audio/") ? (
              <div className="w-full px-5">
                <audio controls src={upload.url} className="w-full" />
              </div>
            ) : upload.url && upload.mimeType.startsWith("video/") ? (
              <video controls playsInline src={upload.url} className="h-full w-full bg-black object-contain" />
            ) : upload.section === "image" ? (
              <ImagePlus className="h-10 w-10 text-white/70" />
            ) : upload.section === "video" ? (
              <PlayCircle className="h-10 w-10 text-white/70" />
            ) : (
              <AudioLines className="h-10 w-10 text-white/70" />
            )}
          </div>
          <CardContent className="space-y-4 p-5">
            <div>
              <div className="text-[16px] font-semibold text-white">{upload.fileName}</div>
              <div className="mt-1 text-[13px] font-medium text-white/52">
                {upload.section} · {formatSize(upload.sizeBytes)}
              </div>
            </div>
            <div className="flex items-center justify-between text-[13px] font-medium text-white/50">
              <span>{formatDate(upload.createdAt)}</span>
              <button
                type="button"
                onClick={() => onDeleteUpload(upload.id)}
                className="rounded-full border border-white/[0.10] bg-white/[0.03] px-3 py-1.5 text-white/70 transition-[background-color,border-color,color,transform] duration-150 ease-out hover:-translate-y-0.5 hover:border-white/[0.16] hover:text-white motion-reduce:transition-none"
              >
                Удалить
              </button>
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

const ARCHIVE_KIND_TABS: Array<{ id: "all" | AiStudioSection; label: string }> = [
  { id: "all", label: "Все" },
  { id: "video", label: "Видео" },
  { id: "audio", label: "Аудио" },
  { id: "image", label: "Изображения" },
  { id: "chat", label: "Тексты" }
];

function ArchiveSection({ history: allHistory }: { history: AiStudioHistoryItem[] }) {
  const [kind, setKind] = React.useState<"all" | AiStudioSection>("all");
  const counts = React.useMemo(() => {
    const result: Record<string, number> = { all: allHistory.length };
    for (const item of allHistory) result[item.section] = (result[item.section] ?? 0) + 1;
    return result;
  }, [allHistory]);
  // Text works only get a tab when there are some; the three media tabs always show.
  const tabs = ARCHIVE_KIND_TABS.filter((tab) => tab.id !== "chat" || (counts.chat ?? 0) > 0);
  const history = kind === "all" ? allHistory : allHistory.filter((item) => item.section === kind);
  const kindTabs =
    allHistory.length > 0 ? (
      <div role="tablist" aria-label="Тип работ" className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
        {tabs.map((tab) => {
          const selected = kind === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => setKind(tab.id)}
              className={cn(
                "inline-flex h-10 shrink-0 items-center gap-2 rounded-full border px-4 text-[13.5px] font-semibold transition-colors",
                selected
                  ? "border-white bg-white text-[#111218]"
                  : "border-white/[0.1] bg-white/[0.03] text-white/75 hover:bg-white/[0.06] hover:text-white"
              )}
            >
              {tab.label}
              <span className={cn("text-[12px] tabular-nums", selected ? "text-[#111218]/60" : "text-white/40")}>
                {counts[tab.id] ?? 0}
              </span>
            </button>
          );
        })}
      </div>
    ) : null;

  if (allHistory.length > 0 && history.length === 0) {
    const label = ARCHIVE_KIND_TABS.find((tab) => tab.id === kind)?.label.toLowerCase() ?? "";
    return (
      <div className="flex flex-col gap-4">
        {kindTabs}
        <DashboardEmptyState
          title={`Здесь пока пусто: ${label}`}
          description="Созданные работы этого типа появятся здесь автоматически."
        />
      </div>
    );
  }

  if (history.length === 0) {
    return (
      <DashboardEmptyState
        title="Архив генераций пуст"
        description="Когда появятся первые изображения, видео, аудио или чаты, они автоматически будут сохранены в архиве."
      />
    );
  }

  return (
    <div className="flex flex-col gap-4">
    {kindTabs}
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {history.map((item) => (
        <Card key={item.id} className="p-0">
          <CardContent className="space-y-4 p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="text-[18px] font-semibold text-white">{getResultKindLabel(item.section)}</div>
              <Badge variant={item.status === "completed" ? "success" : "muted"}>
                {item.status === "completed"
                  ? "Успешно"
                  : isQueuedGenerationStatus(item.status)
                    ? "В работе"
                    : item.status === "failed"
                      ? "Не удалась"
                      : item.status}
              </Badge>
            </div>
            {item.resultUrl ? (
              <div className="overflow-hidden rounded-[24px] border border-white/[0.08] bg-black/20">
              {getResultPreviewKind(item.resultUrl, item.section) === "image" ? (
                  <img src={item.resultUrl} alt={item.prompt} className="aspect-[16/10] w-full object-cover" />
                ) : getResultPreviewKind(item.resultUrl, item.section) === "audio" ? (
                  <div className="p-4">
                    <audio controls preload="none" src={item.resultUrl} className="w-full" />
                  </div>
                ) : getResultPreviewKind(item.resultUrl, item.section) === "video" ? (
                  <video controls playsInline preload="metadata" src={item.resultUrl} className="aspect-[16/10] w-full bg-black object-contain" />
                ) : getResultPreviewKind(item.resultUrl, item.section) === "html" ? (
                  <iframe src={item.resultUrl} className="aspect-[16/10] w-full border-0" title={getResultKindLabel(item.section)} />
                ) : getResultPreviewKind(item.resultUrl, item.section) === "text" ? (
                  <div className="p-4">
                    <pre className="line-clamp-8 whitespace-pre-wrap rounded-[18px] border border-white/[0.08] bg-white/[0.03] p-4 text-[13px] leading-6 text-white/78">
                      {decodeDataTextUrl(item.resultUrl)}
                    </pre>
                  </div>
                ) : null}
              </div>
            ) : null}
            <div className="grid gap-2 text-[14px] font-medium text-white/66">
              <div>{item.costTokens} токенов</div>
              <div>{formatDate(item.createdAt)}</div>
            </div>
            <div className="flex flex-wrap gap-2">
              {item.resultUrl ? (
                <a
                  href={item.resultUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center justify-center rounded-full border border-white/[0.10] bg-white/[0.03] px-4 py-2 text-[13px] font-medium text-white/80 transition-[background-color,border-color,transform] duration-150 ease-out hover:-translate-y-0.5 hover:border-white/[0.16] hover:bg-white/[0.05]"
                >
                  Открыть
                </a>
              ) : null}
              {item.resultUrl ? (
                <a
                  href={getResultDownloadHref(item.id, item.resultUrl)}
                  download={getResultDownloadName({ modelCode: item.modelCode, section: item.section }, item.resultUrl)}
                  className="inline-flex items-center justify-center rounded-full border border-white/[0.10] bg-white/[0.03] px-4 py-2 text-[13px] font-medium text-white/80 transition-[background-color,border-color,transform] duration-150 ease-out hover:-translate-y-0.5 hover:border-white/[0.16] hover:bg-white/[0.05]"
                >
                  Скачать
                </a>
              ) : null}
              <Link
                href={`/dashboard/ai-studio/${item.section}?repeat=${item.id}`}
                className="inline-flex items-center justify-center rounded-full border border-white/[0.10] bg-white/[0.03] px-4 py-2 text-[13px] font-medium text-white/80 transition-[background-color,border-color,transform] duration-150 ease-out hover:-translate-y-0.5 hover:border-white/[0.16] hover:bg-white/[0.05]"
              >
                Повторить
              </Link>
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
    </div>
  );
}
