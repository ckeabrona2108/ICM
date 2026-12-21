import type { AiStudioSection } from "@/lib/ai-studio";

/**
 * AI Studio model catalog (fal.ai endpoints) and how each model expects its input.
 *
 * Prices follow the studio rule: 1 token ≈ $0.001 of provider cost (see AI_TOKEN_USD_RATE).
 * Models whose fal.ai price is not a flat per-image/per-second figure are estimates and must be
 * checked with a real test generation before relying on the margin (marked `priceVerified: false`).
 * Catalog checked against the fal.ai pricing API on 2026-12-03 (unit prices and average cost per call).
 */

type ImageSizeMode = "aspect_ratio" | "image_size";

interface BaseModelSpec {
  id: string;
  label: string;
  priceTokens: number;
  priceVerified: boolean;
  supportsReference?: boolean;
}

export interface ImageModelSpec extends BaseModelSpec {
  section: "image";
  sizeMode: ImageSizeMode;
  /** Model accepts quality low/medium/high. */
  qualityParam?: boolean;
  /** Allowed aspect ratios when sizeMode is aspect_ratio. */
  aspectRatios?: string[];
  /** Endpoint used when the artist attaches photos: «Изменить» or a reference. */
  edit?: ImageEditSpec;
  /** Price per quality level where the provider bills quality differently (Fast / Pro / Ultra). */
  qualityTokens?: Record<string, number>;
}

export interface ImageEditSpec {
  id: string;
  /** image_urls: a list of photos; ideogram: one photo to change plus up to 4 style references. */
  input: "image_urls" | "ideogram";
  maxImages: number;
  /** Extra tokens for each attached photo, where the provider bills input images. */
  perImageTokens?: number;
}

export interface VideoModelSpec extends BaseModelSpec {
  section: "video";
  /**
   * USD per second of output for each resolution the model offers, from the fal.ai model page
   * (with audio where audio changes the price). The keys are the resolutions shown to the user.
   */
  usdPerSecondByResolution: Record<string, number>;
  aspectRatios: string[];
  durationAsString?: boolean;
  /** Endpoint used when the artist attaches a photo: it becomes the first frame of the clip. */
  imageToVideo?: VideoImageSpec;
}

export interface VideoImageSpec {
  id: string;
  /** Field that takes the photo link. */
  imageField: "image_url" | "start_image_url";
  /**
   * param: the model takes aspect_ratio from the list below; auto: the model accepts "auto" and
   * follows the photo; none: no aspect_ratio field, the clip follows the photo.
   */
  aspect: "param" | "auto" | "none";
}

export interface AudioModelSpec extends BaseModelSpec {
  section: "audio";
  kind: "mureka" | "elevenlabs" | "lyria" | "minimax" | "reference";
  /** Endpoint used when the user switches on «Без слов». */
  instrumentalId?: string;
}

export interface ChatModelSpec extends BaseModelSpec {
  section: "chat";
  /** Provider price, USD per 1M tokens (OpenRouter through fal, standard tier, checked 2026-12-04). */
  usdPerMInput: number;
  usdPerMOutput: number;
}

/**
 * The longest message we send: the prompt (≤ CHAT_MAX_PROMPT_CHARS), the folded history
 * (≤ 8 000 chars) and the system prompt, counted as 1 token per 2 characters (Cyrillic is dense),
 * plus a full answer of CHAT_MAX_OUTPUT_TOKENS. A message is priced at this worst case, so even the
 * longest one stays in profit.
 */
export const CHAT_MAX_OUTPUT_TOKENS = 2000;
export const CHAT_MAX_PROMPT_CHARS = 4000;
export const CHAT_HISTORY_CHAR_LIMIT = 8000;
const CHAT_WORST_INPUT_TOKENS = 6500;

/** Provider cost (1 = $0.001) of the longest possible message on this model. */
export function chatWorstCaseCost(spec: Pick<ChatModelSpec, "usdPerMInput" | "usdPerMOutput">): number {
  const usd = (spec.usdPerMInput * CHAT_WORST_INPUT_TOKENS + spec.usdPerMOutput * CHAT_MAX_OUTPUT_TOKENS) / 1_000_000;
  return usd * 1000;
}

export type StudioModelSpec = ImageModelSpec | VideoModelSpec | AudioModelSpec | ChatModelSpec;

/**
 * What the artist pays against what fal.ai bills us. Catalog figures below are provider cost
 * (1 = $0.001); the artist pays this share of them in tokens. At 0.5 ₽ a token and ≈95 ₽ a dollar,
 * 0.5 leaves ≈60% margin before the payment fee and tax (2026-12-04: «плюс 50–60% достаточно»).
 */
export const AI_PRICE_FACTOR = 0.5;
/**
 * Video is the scary price, so it runs leaner: ≈52% margin before fee and tax (2026-12-04, the user:
 * «главное, чтобы артист видел пока что дешевле, потом поднимем»). Draft clip ≈80 ₽, 10 s 1080p ≈580 ₽.
 */
export const AI_VIDEO_PRICE_FACTOR = 0.4;

/** Provider cost (1 = $0.001) → tokens the artist pays, at least 1. */
export function costToTokens(cost: number): number {
  return Math.max(1, Math.round(cost * AI_PRICE_FACTOR));
}

function priceImageModel(spec: ImageModelSpec): ImageModelSpec {
  return {
    ...spec,
    priceTokens: costToTokens(spec.priceTokens),
    ...(spec.qualityTokens
      ? { qualityTokens: Object.fromEntries(Object.entries(spec.qualityTokens).map(([key, value]) => [key, costToTokens(value)])) }
      : {}),
    ...(spec.edit?.perImageTokens ? { edit: { ...spec.edit, perImageTokens: costToTokens(spec.edit.perImageTokens) } } : {})
  };
}

const COMMON_ASPECTS = ["21:9", "16:9", "4:3", "3:2", "1:1", "2:3", "3:4", "4:5", "9:16"];

// Figures here are provider cost; priceImageModel turns them into what the artist pays.
export const IMAGE_MODELS: ImageModelSpec[] = ([
  { section: "image", id: "bytedance/seedream/v5.5/text-to-image", label: "Seedream 5.5", priceTokens: 30, priceVerified: true, sizeMode: "image_size", supportsReference: true, edit: { id: "bytedance/seedream/v5.5/edit", input: "image_urls", maxImages: 10, perImageTokens: 12 } },
  { section: "image", id: "google/nano-banana-2.1", label: "Nano Banana 2.1", priceTokens: 60, priceVerified: true, sizeMode: "aspect_ratio", aspectRatios: COMMON_ASPECTS, supportsReference: true, edit: { id: "google/nano-banana-2.1/edit", input: "image_urls", maxImages: 8 } },
  { section: "image", id: "openai/gpt-image-2.6/flare/text-to-image", label: "GPT Image 2.6", priceTokens: 150, priceVerified: true, sizeMode: "image_size", qualityParam: true, qualityTokens: { Fast: 80, Pro: 150, Ultra: 250 }, supportsReference: true, edit: { id: "openai/gpt-image-2.6/flare/edit", input: "image_urls", maxImages: 8, perImageTokens: 40 } },
  { section: "image", id: "ideogram/v4.5", label: "Ideogram 4.5", priceTokens: 100, priceVerified: true, sizeMode: "image_size", qualityParam: true, qualityTokens: { Fast: 100, Pro: 100, Ultra: 250 }, supportsReference: true, edit: { id: "ideogram/v4.5/edit", input: "ideogram", maxImages: 5 } },
  { section: "image", id: "minimax/h3-image/text-to-image", label: "MiniMax H3 Image", priceTokens: 60, priceVerified: true, sizeMode: "image_size" },
  { section: "image", id: "blackforestlabs/flux-3/text-to-image", label: "FLUX 3", priceTokens: 50, priceVerified: true, sizeMode: "aspect_ratio", aspectRatios: COMMON_ASPECTS },
  { section: "image", id: "blackforestlabs/flux-3/klein/text-to-image", label: "FLUX.3 Klein", priceTokens: 10, priceVerified: true, sizeMode: "image_size" },
  { section: "image", id: "krea/v3/text-to-image", label: "Krea 3", priceTokens: 30, priceVerified: true, sizeMode: "image_size" },
  { section: "image", id: "fal-ai/flux-pro/v1.1-ultra", label: "FLUX Ultra", priceTokens: 60, priceVerified: true, sizeMode: "aspect_ratio", aspectRatios: ["21:9", "16:9", "4:3", "3:2", "1:1", "2:3", "3:4", "9:16", "9:21"] }
] satisfies ImageModelSpec[]).map(priceImageModel);

type VideoModelInput = Omit<VideoModelSpec, "priceTokens">;

// Prices checked on the fal.ai model pages on 2026-12-03. The pricing API returns only the lowest
// resolution, so these per-resolution figures are the ones to trust. FLUX 3 Max uses its regular
// rates: the 35% discount ends on 2026-12-08. Seedance 2.5 is left out on purpose: one 10-second
// 1080p clip costs about $11.6, and Seedance took most of the June 2026 test spend.
// Image-to-video endpoints (the artist's photo as the first frame) checked against the fal.ai model
// and pricing API on 2026-12-18: same per-second price as text-to-video, so the clip price is shared.
const VIDEO_MODEL_INPUTS: VideoModelInput[] = [
  { section: "video", id: "google/gemini-omni-flash/v1.2/text-to-video", label: "Gemini Omni Flash 1.2", priceVerified: true, usdPerSecondByResolution: { "360p": 0.0273, "720p": 0.0819, "1080p": 0.1229 }, aspectRatios: ["16:9", "9:16"], imageToVideo: { id: "google/gemini-omni-flash/v1.2/image-to-video", imageField: "image_url", aspect: "param" } },
  { section: "video", id: "kling/v4/text-to-video", label: "Kling 4.0", priceVerified: true, usdPerSecondByResolution: { "720p": 0.157, "1080p": 0.235 }, aspectRatios: ["16:9", "9:16", "1:1", "21:9"], imageToVideo: { id: "kling/v4/image-to-video", imageField: "start_image_url", aspect: "none" } },
  { section: "video", id: "kling/v4/flash/text-to-video", label: "Kling 4.0 Flash", priceVerified: true, usdPerSecondByResolution: { "720p": 0.094 }, aspectRatios: ["16:9", "9:16", "1:1", "21:9"], imageToVideo: { id: "kling/v4/flash/image-to-video", imageField: "start_image_url", aspect: "none" } },
  { section: "video", id: "blackforestlabs/flux-3-max/text-to-video", label: "FLUX 3 Max Video", priceVerified: true, usdPerSecondByResolution: { "720p": 0.17, "1080p": 0.29 }, aspectRatios: ["21:9", "16:9", "4:3", "1:1", "3:4", "9:16"], imageToVideo: { id: "blackforestlabs/flux-3-max/image-to-video", imageField: "image_url", aspect: "auto" } },
  { section: "video", id: "xai/grok-imagine-video/v1.5/text-to-video", label: "Grok Imagine 1.5", priceVerified: true, usdPerSecondByResolution: { "480p": 0.08, "720p": 0.14, "1080p": 0.25 }, aspectRatios: ["16:9", "4:3", "3:2", "1:1", "2:3", "3:4", "9:16"], imageToVideo: { id: "xai/grok-imagine-video/v1.5/image-to-video", imageField: "image_url", aspect: "none" } },
  { section: "video", id: "pixverse/v6/max/text-to-video", label: "PixVerse V6 Max", priceVerified: true, usdPerSecondByResolution: { "360p": 0.081, "540p": 0.099, "720p": 0.135, "1080p": 0.252 }, aspectRatios: ["16:9", "4:3", "1:1", "3:4", "9:16", "2:3", "3:2", "21:9"], imageToVideo: { id: "pixverse/v6/max/image-to-video", imageField: "image_url", aspect: "none" } }
];

export const VIDEO_DEFAULT_QUALITY = "480p";

export function videoResolutions(spec: Pick<VideoModelSpec, "usdPerSecondByResolution">): string[] {
  return Object.keys(spec.usdPerSecondByResolution);
}

/**
 * The resolution actually sent to fal.ai for the user's choice. When the model does not offer it,
 * the cheapest one from 480p up (a draft that still looks fine), else the cheapest at all.
 */
export function resolveVideoResolution(
  spec: Pick<VideoModelSpec, "usdPerSecondByResolution">,
  quality: string | undefined
): string {
  const offered = videoResolutions(spec);
  if (quality && offered.includes(quality)) return quality;
  const byPrice = [...offered].sort(
    (a, b) => (spec.usdPerSecondByResolution[a] ?? 0) - (spec.usdPerSecondByResolution[b] ?? 0)
  );
  return byPrice.find((resolution) => Number.parseInt(resolution, 10) >= 480) ?? byPrice[0] ?? "720p";
}

/** Tokens for one video: cost per second at the resolution sent × seconds × 1000, rounded up to 10. */
export function videoDurationTokens(
  spec: Pick<VideoModelSpec, "usdPerSecondByResolution">,
  duration: string,
  quality?: string
): number {
  const seconds = durationSeconds(duration) ?? 5;
  const usdPerSecond = spec.usdPerSecondByResolution[resolveVideoResolution(spec, quality)] ?? 0;
  // Artist price, rounded up to 5; toFixed drops float noise (0.08 × 5 × 1000 = 400.00000000000006).
  const tokens = Number((usdPerSecond * seconds * 1000 * AI_VIDEO_PRICE_FACTOR).toFixed(6));
  return Math.max(5, Math.ceil(tokens / 5) * 5);
}

// Cheapest draft first: the first model is the default, so a new artist starts at ≈100 ₽, not 1 500 ₽.
export const VIDEO_MODELS: VideoModelSpec[] = VIDEO_MODEL_INPUTS.map((model) => ({
  ...model,
  supportsReference: Boolean(model.imageToVideo),
  // Shown in the model list: a 5-second clip at the default quality.
  priceTokens: videoDurationTokens(model, "5 sec", VIDEO_DEFAULT_QUALITY)
})).sort((a, b) => a.priceTokens - b.priceTokens);

/** The one song model that takes a reference track. */
export const REFERENCE_SONG_MODEL_ID = "fal-ai/minimax-music";
/** fal-ai/minimax-music sings at most this many characters of lyrics. */
export const REFERENCE_SONG_MAX_LYRICS = 600;

export function audioModelTakesReference(modelId: string): boolean {
  return modelId === REFERENCE_SONG_MODEL_ID;
}

/** Lyrics for the reference model: plain lines, section tags dropped (it does not read them). */
export function referenceSongLyrics(text: string): string {
  return text
    .replace(/\r\n?/gu, "\n")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => !/^\[[^\]]*\]$/u.test(line))
    .join("\n")
    .replace(/\n{3,}/gu, "\n\n")
    .trim();
}

export const AUDIO_MODELS: AudioModelSpec[] = ([
  // The first model is the default: the cheapest full song.
  { section: "audio", id: "google/lyria-3.5", label: "Lyria 3.5", priceTokens: 100, priceVerified: true, kind: "lyria" },
  { section: "audio", id: "mureka/v9.5/generate/song", label: "Mureka 9.5", priceTokens: 150, priceVerified: true, kind: "mureka", instrumentalId: "mureka/v9.5/generate/instrumental" },
  { section: "audio", id: "elevenlabs/music/v2.5", label: "ElevenLabs Music 2.5", priceTokens: 600, priceVerified: true, kind: "elevenlabs" },
  { section: "audio", id: "minimax/music-3", label: "MiniMax Music 3", priceTokens: 120, priceVerified: true, kind: "minimax" },
  // The artist's own track as a reference: sound and delivery follow it, the words are the artist's
  // (up to 600 characters). $0.035 a song (fal pricing API, 2026-12-21).
  { section: "audio", id: REFERENCE_SONG_MODEL_ID, label: "MiniMax по референсу", priceTokens: 35, priceVerified: true, kind: "reference" }
] satisfies AudioModelSpec[]).map((model) => ({ ...model, priceTokens: costToTokens(model.priceTokens) }));

/** Chat models are called through fal.ai's OpenRouter endpoint. Flat price per message (answer capped). */
export const CHAT_MODELS: ChatModelSpec[] = (
  [
    // The first model is the default: fast and cheap for everyday questions.
    { section: "chat", id: "anthropic/claude-haiku-5.5", label: "Claude Haiku 5.5", priceTokens: 0, priceVerified: true, usdPerMInput: 0.11, usdPerMOutput: 0.55 },
    { section: "chat", id: "anthropic/claude-sonnet-5.5", label: "Claude Sonnet 5.5", priceTokens: 0, priceVerified: true, usdPerMInput: 2.2, usdPerMOutput: 11 },
    { section: "chat", id: "anthropic/claude-opus-5.5", label: "Claude Opus 5.5", priceTokens: 0, priceVerified: true, usdPerMInput: 4.4, usdPerMOutput: 22 },
    { section: "chat", id: "anthropic/claude-fable-5.2", label: "Claude Fable 5.2", priceTokens: 0, priceVerified: true, usdPerMInput: 8, usdPerMOutput: 40 },
    { section: "chat", id: "openai/gpt-6.1-sol", label: "GPT-6.1 Sol", priceTokens: 0, priceVerified: true, usdPerMInput: 2.4, usdPerMOutput: 12 },
    { section: "chat", id: "openai/gpt-6.1-terra", label: "GPT-6.1 Terra", priceTokens: 0, priceVerified: true, usdPerMInput: 1.2, usdPerMOutput: 6 },
    { section: "chat", id: "openai/gpt-6-luna", label: "GPT-6 Luna", priceTokens: 0, priceVerified: true, usdPerMInput: 0.12, usdPerMOutput: 0.6 },
    { section: "chat", id: "google/gemini-4-carbon", label: "Gemini 4 Carbon", priceTokens: 0, priceVerified: true, usdPerMInput: 4.4, usdPerMOutput: 22 },
    { section: "chat", id: "google/gemini-4-hydrogen", label: "Gemini 4 Hydrogen", priceTokens: 0, priceVerified: true, usdPerMInput: 1.65, usdPerMOutput: 8.25 },
    { section: "chat", id: "x-ai/grok-4.7", label: "Grok 4.7", priceTokens: 0, priceVerified: true, usdPerMInput: 2.2, usdPerMOutput: 6.6 },
    { section: "chat", id: "deepseek/deepseek-v4.1-flash", label: "DeepSeek V4.1 Flash", priceTokens: 0, priceVerified: true, usdPerMInput: 0.3, usdPerMOutput: 1.2 },
    { section: "chat", id: "moonshotai/kimi-k3.1-pro", label: "Kimi K3.1 Pro", priceTokens: 0, priceVerified: true, usdPerMInput: 2, usdPerMOutput: 10 },
    { section: "chat", id: "qwen/qwen3.8-max-0902", label: "Qwen 3.8 Max", priceTokens: 0, priceVerified: true, usdPerMInput: 2, usdPerMOutput: 6 },
    { section: "chat", id: "z-ai/glm-5.3", label: "GLM 5.3", priceTokens: 0, priceVerified: true, usdPerMInput: 1.4, usdPerMOutput: 4.4 },
    { section: "chat", id: "mistralai/mistral-large-4-0", label: "Mistral Large 4", priceTokens: 0, priceVerified: true, usdPerMInput: 0.77, usdPerMOutput: 2.31 },
    { section: "chat", id: "minimax/minimax-m3", label: "MiniMax M3", priceTokens: 0, priceVerified: true, usdPerMInput: 0.45, usdPerMOutput: 1.8 }
  ] satisfies ChatModelSpec[]
).map((model) => ({ ...model, priceTokens: Math.max(1, Math.ceil(chatWorstCaseCost(model) * AI_PRICE_FACTOR)) }));

export const CHAT_ROUTER_ENDPOINT = "openrouter/router";

export const STUDIO_MODELS_BY_SECTION: Record<AiStudioSection, StudioModelSpec[]> = {
  chat: CHAT_MODELS,
  image: IMAGE_MODELS,
  video: VIDEO_MODELS,
  audio: AUDIO_MODELS
};

const ALL_MODELS = new Map<string, StudioModelSpec>(
  Object.values(STUDIO_MODELS_BY_SECTION)
    .flat()
    .map((model) => [model.id, model])
);

export function findStudioModelSpec(id: string): StudioModelSpec | null {
  return ALL_MODELS.get(id) ?? null;
}

export const VIDEO_DURATION_OPTIONS = ["5 sec", "8 sec", "10 sec"] as const;

function durationSeconds(value: string | undefined): number | null {
  const match = /(\d+)/u.exec(value ?? "");
  return match ? Number(match[1]) : null;
}


const IMAGE_SIZE_BY_FORMAT: Record<string, string> = {
  "1:1": "square_hd",
  "4:5": "portrait_4_3",
  "3:4": "portrait_4_3",
  "9:16": "portrait_16_9",
  "16:9": "landscape_16_9",
  "4:3": "landscape_4_3"
};

const QUALITY_LEVELS: Record<string, string> = { Fast: "low", Pro: "medium", Ultra: "high" };

const STYLE_HINTS: Record<string, string> = {
  Cover: "music album cover art",
  Promo: "promotional artwork for a music release",
  Poster: "concert poster design",
  Abstract: "abstract artwork"
};

function pick(value: string | undefined, allowed: string[], fallback: string): string {
  if (value && allowed.includes(value)) return value;
  return allowed.includes(fallback) ? fallback : allowed[0] ?? fallback;
}

/** fal.ai input for a catalog model, built only from fields that model accepts. Null for unknown models. */
export function buildStudioModelInput(params: {
  modelId: string;
  prompt: string;
  parameters?: Record<string, string>;
  /**
   * Photos the artist attached (links fal can download). Image models with `edit` take them all;
   * video models with `imageToVideo` take the first one as the first frame.
   */
  imageUrls?: string[];
}): { endpointId: string; input: Record<string, unknown> } | null {
  const spec = findStudioModelSpec(params.modelId);
  if (!spec || spec.section === "chat") return null;
  const parameters = params.parameters ?? {};
  const prompt = params.prompt.trim();

  if (spec.section === "image") {
    const styleHint = STYLE_HINTS[parameters.Style ?? ""];
    const input: Record<string, unknown> = {
      prompt: styleHint ? `${prompt}. ${styleHint}` : prompt,
      num_images: 1
    };
    const format = parameters.Format ?? "1:1";
    if (spec.sizeMode === "aspect_ratio") {
      input.aspect_ratio = pick(format, spec.aspectRatios ?? COMMON_ASPECTS, "1:1");
    } else {
      input.image_size = IMAGE_SIZE_BY_FORMAT[format] ?? "square_hd";
    }
    if (spec.qualityParam && parameters.Quality && QUALITY_LEVELS[parameters.Quality]) {
      input.quality = QUALITY_LEVELS[parameters.Quality];
    }
    const imageUrls = (params.imageUrls ?? []).filter(Boolean);
    if (imageUrls.length > 0 && spec.edit) {
      const urls = imageUrls.slice(0, spec.edit.maxImages);
      if (spec.edit.input === "ideogram") {
        input.image_url = urls[0];
        if (urls.length > 1) input.reference_image_urls = urls.slice(1);
      } else {
        input.image_urls = urls;
      }
      return { endpointId: spec.edit.id, input };
    }
    return { endpointId: spec.id, input };
  }

  if (spec.section === "video") {
    const seconds = durationSeconds(parameters.Duration) ?? 5;
    const format = parameters.Format ?? "16:9";
    const portrait = format === "9:16" || format === "3:4" || format === "2:3";
    const aspectRatio = spec.aspectRatios.includes(format) ? format : portrait ? "9:16" : "16:9";
    const input: Record<string, unknown> = {
      prompt,
      duration: spec.durationAsString ? String(seconds) : seconds,
      resolution: resolveVideoResolution(spec, parameters.Quality)
    };
    // A photo becomes the first frame: the image-to-video endpoint, whose frame follows the photo.
    const firstFrame = (params.imageUrls ?? []).find(Boolean);
    if (firstFrame && spec.imageToVideo) {
      input[spec.imageToVideo.imageField] = firstFrame;
      if (spec.imageToVideo.aspect === "param") input.aspect_ratio = aspectRatio;
      if (spec.imageToVideo.aspect === "auto") input.aspect_ratio = "auto";
      return { endpointId: spec.imageToVideo.id, input };
    }
    input.aspect_ratio = aspectRatio;
    return { endpointId: spec.id, input };
  }

  // Music, like Suno: «Описание» (the model writes the words) or «Свой текст» (the prompt is the
  // artist's lyrics), plus style tags, voice, length and the «Без слов» switch.
  const song = readSongParameters(parameters);
  const style = song.style;
  const instrumental = song.instrumental;
  const lyrics = song.lyricsMode ? normalizeSongLyrics(prompt) : "";
  const voiceText = song.voice === "male" ? "male vocals" : song.voice === "female" ? "female vocals" : "";
  const lengthText = song.lengthSeconds ? `about ${Math.round(song.lengthSeconds / 60)} minute${song.lengthSeconds > 60 ? "s" : ""} long` : "";
  const sound = [style, voiceText, instrumental ? "instrumental, no vocals" : ""].filter(Boolean).join(", ");

  switch (spec.kind) {
    case "reference":
      // imageUrls carries the reference track's link here (the same channel the photos use).
      return {
        endpointId: spec.id,
        input: {
          prompt: referenceSongLyrics(prompt).slice(0, REFERENCE_SONG_MAX_LYRICS),
          reference_audio_url: (params.imageUrls ?? []).find(Boolean) ?? ""
        }
      };
    case "mureka":
      if (instrumental && spec.instrumentalId) {
        return { endpointId: spec.instrumentalId, input: { prompt: [song.lyricsMode ? "" : prompt, style].filter(Boolean).join(". ") || "instrumental" } };
      }
      if (lyrics) {
        // With lyrics the prompt only steers the sound (max 1024 chars); $0.15 a song.
        return {
          endpointId: spec.id,
          input: {
            lyrics: lyrics.slice(0, 5000),
            ...(sound ? { prompt: sound.slice(0, 1024) } : {}),
            ...(song.voice ? { gender: song.voice } : {}),
            ...(song.lengthSeconds && song.lengthSeconds >= 120 ? { duration: song.lengthSeconds } : {})
          }
        };
      }
      // Without lyrics Mureka writes them itself ($0.50 a song, priced accordingly).
      return {
        endpointId: spec.id,
        input: {
          prompt: [prompt, sound].filter(Boolean).join(". ").slice(0, 2000),
          ...(song.voice ? { gender: song.voice } : {}),
          ...(song.lengthSeconds && song.lengthSeconds >= 120 ? { duration: song.lengthSeconds } : {})
        }
      };
    case "elevenlabs":
      return {
        endpointId: spec.id,
        input: {
          prompt: [song.lyricsMode ? "" : prompt, sound, lyrics ? `Lyrics:\n${lyrics}` : ""].filter(Boolean).join(". "),
          force_instrumental: instrumental,
          music_length_ms: (song.lengthSeconds ?? 60) * 1000
        }
      };
    case "minimax":
      return {
        endpointId: spec.id,
        input: {
          prompt: [song.lyricsMode ? "" : prompt, sound].filter(Boolean).join(". ") || "song with vocals",
          lyrics: instrumental ? "[instrumental]" : lyrics || prompt,
          duration: song.lengthSeconds ?? 60
        }
      };
    case "lyria":
    default:
      return {
        endpointId: spec.id,
        input: {
          prompt: [song.lyricsMode ? "" : prompt, sound, lengthText, lyrics ? `Lyrics:\n${lyrics}` : ""].filter(Boolean).join(". ")
        }
      };
  }
}

// ---------------------------------------------------------------------------
// Songs: parameters of the music tab and their price.
// ---------------------------------------------------------------------------

export const SONG_LENGTH_OPTIONS = ["auto", "60", "120", "180"] as const;

export type SongParameters = {
  /** The prompt holds the artist's own lyrics («Свой текст»). */
  lyricsMode: boolean;
  instrumental: boolean;
  style: string;
  voice: "male" | "female" | null;
  lengthSeconds: number | null;
};

export function readSongParameters(parameters: Record<string, string> = {}): SongParameters {
  const length = Number(parameters.Length);
  return {
    lyricsMode: parameters.Mode === "lyrics",
    instrumental: parameters.Type === "Инструментал",
    style: parameters.Style?.trim() ?? "",
    voice: parameters.Voice === "male" || parameters.Voice === "female" ? parameters.Voice : null,
    lengthSeconds: [60, 120, 180].includes(length) ? length : null
  };
}

const SONG_SECTION_TAGS: Array<[RegExp, string]> = [
  [/^(куплет|verse)/iu, "verse"],
  [/^(пред-?припев|pre-?chorus)/iu, "pre-chorus"],
  [/^(припев|хук|chorus|hook)/iu, "chorus"],
  [/^(бридж|переход|bridge)/iu, "bridge"],
  [/^(интро|вступление|intro)/iu, "intro"],
  [/^(аутро|концовка|outro)/iu, "outro"],
  [/^(проигрыш|instrumental)/iu, "instrumental"],
  [/^(соло|solo)/iu, "solo"]
];

/**
 * Lyrics as the models expect them: section tags in English on their own line
 * («[Куплет 1] текст» → «[verse]\nтекст»), no empty runs of lines.
 */
export function normalizeSongLyrics(text: string): string {
  const lines: string[] = [];
  for (const raw of text.replace(/\r\n?/gu, "\n").split("\n")) {
    const line = raw.trim();
    const tag = /^\[([^\]]+)\]\s*(.*)$/u.exec(line);
    if (tag) {
      const name = tag[1].trim();
      const mapped = SONG_SECTION_TAGS.find(([pattern]) => pattern.test(name))?.[1] ?? name.toLowerCase();
      lines.push(`[${mapped}]`);
      if (tag[2]) lines.push(tag[2]);
      continue;
    }
    if (!line && (lines.length === 0 || lines[lines.length - 1] === "")) continue;
    lines.push(line);
  }
  return lines.join("\n").trim();
}

/** Tokens for a song, following each model's real price (1 token ≈ $0.001). */
/** Every song gets its own cover (FLUX.3 Klein, $0.01); the artist pays it inside the song price. */
export const SONG_COVER_MODEL_ID = "blackforestlabs/flux-3/klein/text-to-image";
export const SONG_COVER_COST = 10;
/** Stems: Demucs splits a song into vocals, drums, bass, guitar, piano and the rest ($0.0007 a second). */
export const SONG_STEMS_MODEL_ID = "fal-ai/demucs";

/** Tokens for splitting a song of this many seconds into stems, rounded up to 5. */
export function stemsTokenCost(seconds: number): number {
  return Math.max(5, Math.ceil(costToTokens(0.7 * Math.max(1, seconds)) / 5) * 5);
}

export function songTokenCost(modelId: string, parameters: Record<string, string> = {}): number | null {
  const base = songModelTokenCost(modelId, parameters);
  return base == null ? null : base + costToTokens(SONG_COVER_COST);
}

function songModelTokenCost(modelId: string, parameters: Record<string, string> = {}): number | null {
  const spec = AUDIO_MODELS.find((model) => model.id === modelId);
  if (!spec) return null;
  const song = readSongParameters(parameters);
  switch (spec.kind) {
    case "mureka":
      // $0.15 with the artist's lyrics or instrumental, $0.50 when Mureka writes the words.
      return costToTokens(song.instrumental || song.lyricsMode ? 150 : 500);
    case "minimax":
      // $0.002 a second.
      return Math.max(5, Math.ceil(costToTokens(2 * (song.lengthSeconds ?? 60)) / 5) * 5);
    case "elevenlabs":
      // $0.60 a started minute.
      return costToTokens(600) * Math.ceil((song.lengthSeconds ?? 60) / 60);
    case "lyria":
    default:
      return spec.priceTokens;
  }
}

/** Image models that can take the artist's photos (edit or reference). */
export function imageModelCanEdit(modelId: string): boolean {
  const spec = findStudioModelSpec(modelId);
  return spec?.section === "image" && Boolean(spec.edit);
}

/** Video models that can start the clip from the artist's photo. */
export function videoModelTakesImage(modelId: string): boolean {
  const spec = findStudioModelSpec(modelId);
  return spec?.section === "video" && Boolean(spec.imageToVideo);
}

/** Extra tokens for attached photos on models whose provider bills each input image. */
export function imageEditExtraTokens(modelId: string, imageCount: number): number {
  const spec = findStudioModelSpec(modelId);
  if (spec?.section !== "image" || !spec.edit || imageCount <= 0) return 0;
  return Math.min(imageCount, spec.edit.maxImages) * (spec.edit.perImageTokens ?? 0);
}

/** Image price before attached photos: the quality level's price where the model has one. */
export function imageBaseTokens(modelId: string, parameters: Record<string, string> | undefined, fallback: number): number {
  const spec = findStudioModelSpec(modelId);
  if (spec?.section !== "image" || !spec.qualityTokens) return fallback;
  const quality = parameters?.Quality;
  return (quality && spec.qualityTokens[quality]) || fallback;
}
