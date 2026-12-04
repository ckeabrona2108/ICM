import type { subscribe_level } from "@prisma/client";
import { VIDEO_MODELS, imageBaseTokens, imageEditExtraTokens, songTokenCost, videoDurationTokens } from "@/lib/ai-studio-fal-models";

export type AiStudioPlan = "FREE" | "PRO" | "ENTERPRISE";
export type AiStudioSection = "chat" | "image" | "video" | "audio";

export interface AiStudioAccessInput {
  isSubscribed: boolean;
  subscribeLevel: subscribe_level | null;
  expiresAt: Date | null;
}

export interface AiStudioLimits {
  imagesPerDay: number | null;
  audioPerDay: number | null;
  videoPerDay: number | null;
  chatMessagesPerDay: number | null;
}

export interface AiStudioFileLimits {
  imageMb: number;
  audioMb: number;
  videoMb: number;
}

export interface AiStudioEntitlements {
  plan: AiStudioPlan;
  hasAccess: boolean;
  monthlyBonusTokens: number;
  dailyLimits: AiStudioLimits;
  fileLimits: AiStudioFileLimits;
  priorityQueue: boolean;
  earlyModelAccess: boolean;
}

export interface AiTokenPackage {
  code: string;
  name: string;
  tokens: number;
  bonusTokens: number;
  priceRub: number;
  active: boolean;
}

export const AI_TOKEN_USD_RATE = 0.001;

/** Tokens a subscription gives every month (yearly plans too). Unused ones burn at the month's end. */
export const AI_STUDIO_SUBSCRIPTION_BONUS_TOKENS = {
  standard: 0,
  // Halved with the prices on 2026-12-04: the month still buys the same covers, songs and clips.
  pro: 2000,
  enterprise: 4000
} as const;

export const AI_STUDIO_SECTIONS: Array<{
  id: AiStudioSection;
  label: string;
  description: string;
  accent: string;
}> = [
  {
    id: "chat",
    label: "Чаты",
    description: "Промо-посты, названия треков, bio артиста, lyrics и перевод.",
    accent: "from-cyan-400/30 via-sky-400/15 to-transparent"
  },
  {
    id: "image",
    label: "Изображения",
    description: "Обложки, аватары, баннеры и визуалы для соцсетей.",
    accent: "from-fuchsia-400/30 via-pink-400/15 to-transparent"
  },
  {
    id: "video",
    label: "Видео",
    description: "Reels, TikTok, тизеры релизов и анимация обложек.",
    accent: "from-amber-400/30 via-orange-400/15 to-transparent"
  },
  {
    id: "audio",
    label: "Аудио",
    description: "Скетчи, инструменталы, демо песен и идеи припевов.",
    accent: "from-emerald-400/30 via-green-400/15 to-transparent"
  }
];

export const AI_TOKEN_PACKAGES: AiTokenPackage[] = [
  { code: "starter", name: "Starter", tokens: 1000, bonusTokens: 0, priceRub: 500, active: true },
  { code: "creator", name: "Creator", tokens: 2500, bonusTokens: 100, priceRub: 1250, active: true },
  { code: "pro_creator", name: "Pro Creator", tokens: 5000, bonusTokens: 300, priceRub: 2500, active: true },
  { code: "studio", name: "Studio", tokens: 10000, bonusTokens: 1000, priceRub: 5000, active: true },
  { code: "mega_studio", name: "Mega Studio", tokens: 15000, bonusTokens: 2000, priceRub: 7500, active: true },
  { code: "ultra_studio", name: "Ultra Studio", tokens: 20000, bonusTokens: 3000, priceRub: 10000, active: true }
];

export const AI_CHAT_TEMPLATES = [
  "Написать текст песни",
  "Придумать название трека",
  "Сделать описание релиза",
  "Придумать промо-пост",
  "Создать bio артиста",
  "Перевести текст песни",
  "Улучшить lyrics"
];

const VIDEO_MODELS_BY_ID = new Map(VIDEO_MODELS.map((model) => [model.id, model]));

/** Tokens for a video of this duration at the chosen quality (resolution); null for unknown models. */
export function getAiStudioVideoDurationTokenCost(
  modelCode: string,
  duration: string | null | undefined,
  quality?: string | null
): number | null {
  if (!duration) return null;
  const model = VIDEO_MODELS_BY_ID.get(modelCode);
  return model ? videoDurationTokens(model, duration, quality ?? undefined) : null;
}

export function resolveAiStudioGenerationCostTokens(params: {
  section: AiStudioSection;
  modelCode: string;
  modelPriceTokens: number;
  parameters?: Record<string, string>;
  /** Photos attached to an image request; some models bill each one. */
  referenceImageCount?: number;
}): number {
  if (params.section === "image") {
    const base = imageBaseTokens(params.modelCode, params.parameters, params.modelPriceTokens);
    return Math.max(0, Math.trunc(base + imageEditExtraTokens(params.modelCode, params.referenceImageCount ?? 0)));
  }
  if (params.section === "video") {
    const duration = params.parameters?.Duration ?? "5 sec";
    const durationTokens = getAiStudioVideoDurationTokenCost(params.modelCode, duration, params.parameters?.Quality);
    if (durationTokens != null) {
      return Math.max(0, Math.trunc(durationTokens));
    }
  }

  if (params.section === "audio") {
    const songTokens = songTokenCost(params.modelCode, params.parameters);
    if (songTokens != null) return Math.max(0, Math.trunc(songTokens));
  }

  return Math.max(0, Math.trunc(params.modelPriceTokens));
}

function hasActiveSubscription(input: AiStudioAccessInput): boolean {
  if (!input.isSubscribed) return false;
  if (!input.expiresAt) return true;
  return input.expiresAt.getTime() > Date.now();
}

export function resolveAiStudioPlan(input: AiStudioAccessInput): AiStudioPlan {
  if (!hasActiveSubscription(input)) return "FREE";
  if (input.subscribeLevel === "enterprise" || input.subscribeLevel === "premium") {
    return "ENTERPRISE";
  }
  if (input.subscribeLevel === "professional") return "PRO";
  return "FREE";
}

export function hasAiStudioAccess(input: AiStudioAccessInput): boolean {
  const plan = resolveAiStudioPlan(input);
  return plan === "PRO" || plan === "ENTERPRISE";
}

export function getAiStudioSubscriptionBonusTokensByTariffId(
  tariffId: string | null | undefined,
  billingPeriod: "monthly" | "yearly" = "monthly"
): number {
  const normalized = typeof tariffId === "string" ? tariffId.trim().toLowerCase() : "standard";
  // Yearly plans get the same monthly allowance, refreshed every month.
  void billingPeriod;
  if (normalized === "enterprise") return AI_STUDIO_SUBSCRIPTION_BONUS_TOKENS.enterprise;
  if (normalized === "pro") return AI_STUDIO_SUBSCRIPTION_BONUS_TOKENS.pro;
  return AI_STUDIO_SUBSCRIPTION_BONUS_TOKENS.standard;
}

export function getAiStudioEntitlements(input: AiStudioAccessInput): AiStudioEntitlements {
  const plan = resolveAiStudioPlan(input);

  if (plan === "ENTERPRISE") {
    return {
      plan,
      hasAccess: true,
      monthlyBonusTokens: AI_STUDIO_SUBSCRIPTION_BONUS_TOKENS.enterprise,
      dailyLimits: {
        imagesPerDay: null,
        audioPerDay: null,
        videoPerDay: null,
        chatMessagesPerDay: null
      },
      fileLimits: {
        imageMb: 25,
        audioMb: 200,
        videoMb: 1024
      },
      priorityQueue: true,
      earlyModelAccess: true
    };
  }

  if (plan === "PRO") {
    return {
      plan,
      hasAccess: true,
      monthlyBonusTokens: AI_STUDIO_SUBSCRIPTION_BONUS_TOKENS.pro,
      dailyLimits: {
        imagesPerDay: 20,
        audioPerDay: 10,
        videoPerDay: 5,
        chatMessagesPerDay: 100
      },
      fileLimits: {
        imageMb: 10,
        audioMb: 50,
        videoMb: 200
      },
      priorityQueue: false,
      earlyModelAccess: false
    };
  }

  return {
    plan: "FREE",
    hasAccess: false,
    monthlyBonusTokens: 0,
    dailyLimits: {
      imagesPerDay: 0,
      audioPerDay: 0,
      videoPerDay: 0,
      chatMessagesPerDay: 0
    },
    fileLimits: {
      imageMb: 0,
      audioMb: 0,
      videoMb: 0
    },
    priorityQueue: false,
    earlyModelAccess: false
  };
}

/** What one token costs the artist in rubles (the base rate of a top-up without bonus). */
export const AI_TOKEN_RUB_PRICE = 0.5;
export const AI_TOKEN_TOPUP_MIN_RUB = 500;
export const AI_TOKEN_TOPUP_MAX_RUB = 100_000;
export const AI_TOKEN_TOPUP_PRESETS_RUB = [500, 1000, 2500, 5000, 10000] as const;
/** Bigger top-ups get extra tokens on top, by the first tier the sum reaches. */
export const AI_TOKEN_TOPUP_BONUS_TIERS = [
  { fromRub: 10_000, percent: 20 },
  { fromRub: 5_000, percent: 15 },
  { fromRub: 2_500, percent: 10 },
  { fromRub: 1_000, percent: 5 }
] as const;

export type AiTokenTopup = { rub: number; baseTokens: number; bonusPercent: number; bonusTokens: number; totalTokens: number };

/** Tokens for a top-up of any sum; null when the sum is outside the allowed range. */
export function getAiTokenTopup(rub: number): AiTokenTopup | null {
  if (!Number.isInteger(rub) || rub < AI_TOKEN_TOPUP_MIN_RUB || rub > AI_TOKEN_TOPUP_MAX_RUB) return null;
  const baseTokens = Math.round(rub / AI_TOKEN_RUB_PRICE);
  const bonusPercent = AI_TOKEN_TOPUP_BONUS_TIERS.find((tier) => rub >= tier.fromRub)?.percent ?? 0;
  const bonusTokens = Math.round((baseTokens * bonusPercent) / 100);
  return { rub, baseTokens, bonusPercent, bonusTokens, totalTokens: baseTokens + bonusTokens };
}

/** «≈ 15 ₽» for a token price, so artists see what an action costs in money. */
export function formatTokenRub(tokens: number): string {
  const rub = Math.max(0, tokens) * AI_TOKEN_RUB_PRICE;
  const rounded = rub >= 10 ? Math.round(rub) : Math.round(rub * 10) / 10;
  return `≈ ${new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 }).format(rounded)} ₽`;
}

export function formatAiTokenAmount(value: number): string {
  return new Intl.NumberFormat("ru-RU", {
    maximumFractionDigits: 0
  }).format(Math.max(0, Math.floor(value)));
}

export function formatTokenUsdValue(tokens: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(tokens * AI_TOKEN_USD_RATE);
}

export function getDailyLimitLabel(value: number | null): string {
  return value == null ? "Без лимита" : `${value}/день`;
}
