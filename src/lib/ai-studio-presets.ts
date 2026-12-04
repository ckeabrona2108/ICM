/**
 * Free prompt presets for covers and clips: a style (the look) and an effect (the finish).
 * They cost nothing extra: the chosen preset only adds words to the prompt sent to the model.
 * The artist sees the short label; the prompt words stay inside.
 */

export type AiStudioPreset = { id: string; label: string; prompt: string };

export const AI_STUDIO_STYLE_PRESETS: AiStudioPreset[] = [
  { id: "phonk", label: "Phonk", prompt: "phonk aesthetic, dark drift night, purple and red neon, gritty memphis vibe" },
  { id: "y2k", label: "Y2K", prompt: "Y2K aesthetic, glossy chrome, early 2000s pop, bubble shapes, iridescent colors" },
  { id: "glitchcore", label: "Glitchcore", prompt: "glitchcore, digital glitches, pixel sorting, oversaturated colors, chaotic internet art" },
  { id: "dark-trap", label: "Тёмный трэп", prompt: "dark trap album art, moody low key lighting, smoke, cold blue shadows, cinematic" },
  { id: "anime", label: "Аниме", prompt: "anime illustration, cel shading, expressive characters, vibrant colors, detailed background" },
  { id: "street", label: "Уличная съёмка", prompt: "street photography, urban night, wet asphalt reflections, candid, 35mm" },
  { id: "rnb", label: "R&B ночь", prompt: "late night R&B mood, warm soft light, intimate, velvet shadows, sensual color grading" },
  { id: "rave", label: "Рейв", prompt: "warehouse rave, strobe lights, laser beams, sweat and haze, energetic crowd" },
  { id: "drill", label: "Дрилл", prompt: "UK drill aesthetic, balaclava silhouettes, concrete estate, cold grey light, gritty" },
  { id: "dreamy", label: "Дрим-поп", prompt: "dream pop, pastel haze, soft focus, clouds and light leaks, nostalgic" },
  { id: "minimal", label: "Минимализм", prompt: "minimalist album cover, clean composition, lots of negative space, bold single subject" },
  { id: "retro-80s", label: "80-е", prompt: "1980s synthwave, sunset grid, palm trees, magenta and cyan, retro poster" },
  { id: "rock", label: "Рок", prompt: "rock album art, raw energy, film grain, high contrast, live stage atmosphere" },
  { id: "folk", label: "Фолк", prompt: "folk album cover, natural light, earthy tones, countryside, handmade textures" }
];

export const AI_STUDIO_EFFECT_PRESETS: AiStudioPreset[] = [
  { id: "redscale", label: "Redscale", prompt: "redscale film effect, orange and red tones" },
  { id: "film", label: "Плёнка 35 мм", prompt: "shot on 35mm film, natural grain, slight halation" },
  { id: "vhs", label: "VHS", prompt: "VHS tape look, scanlines, chromatic aberration, tracking noise" },
  { id: "fisheye", label: "Фишай", prompt: "fisheye lens, strong barrel distortion, close and wide" },
  { id: "bw", label: "Ч/Б", prompt: "black and white, deep contrast, silver tones" },
  { id: "chrome", label: "Хром", prompt: "liquid chrome reflections, metallic sheen" },
  { id: "neon", label: "Неон", prompt: "neon glow, light trails, glowing edges" },
  { id: "bokeh", label: "Боке", prompt: "shallow depth of field, creamy bokeh lights" },
  { id: "flash", label: "Вспышка", prompt: "direct on-camera flash, harsh shadows, paparazzi look" },
  { id: "motion", label: "Смаз в движении", prompt: "motion blur, long exposure, dynamic movement" },
  { id: "holo", label: "Голограмма", prompt: "holographic foil, rainbow iridescence" },
  { id: "dust", label: "Пыль и царапины", prompt: "dust and scratches, worn vintage print" }
];

export function findAiStudioPreset(list: AiStudioPreset[], id: string | null | undefined): AiStudioPreset | null {
  return id ? (list.find((preset) => preset.id === id) ?? null) : null;
}

/** A reference picked with @ in the prompt: «@фото1» is the first attached image. */
export const AI_STUDIO_REFERENCE_TAG = "фото";
const REFERENCE_MENTION_PATTERN = new RegExp(`@${AI_STUDIO_REFERENCE_TAG}(\\d{1,2})`, "gu");

/**
 * The prompt the model gets: @-mentions spelled out as reference images, then the style and
 * effect words. The artist's own text stays as typed in the feed.
 */
export function buildAiStudioPrompt(params: {
  prompt: string;
  styleId?: string | null;
  effectId?: string | null;
  referenceCount?: number;
}): string {
  const referenceCount = params.referenceCount ?? 0;
  let prompt = params.prompt.trim().replace(REFERENCE_MENTION_PATTERN, (match, index: string) => {
    const number = Number(index);
    return number >= 1 && number <= referenceCount ? `(reference image ${number})` : match;
  });
  const style = findAiStudioPreset(AI_STUDIO_STYLE_PRESETS, params.styleId);
  const effect = findAiStudioPreset(AI_STUDIO_EFFECT_PRESETS, params.effectId);
  const extras = [style?.prompt, effect?.prompt].filter(Boolean);
  if (extras.length > 0) prompt = `${prompt}${prompt ? ". " : ""}${extras.join(", ")}`;
  return prompt;
}
