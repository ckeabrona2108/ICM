/**
 * Error texts that reach artists from AI Studio. Our own Russian messages pass; anything technical
 * or naming the provider, a model vendor or a key is replaced, so artists never learn what we use.
 */
const INTERNAL_PATTERN =
  /fal\b|fal\.ai|fal_|openrouter|anthropic|claude|openai|gpt|gemini api|google api|api[_ ]?key|authorization|unauthorized|forbidden|timed? ?out|econn|fetch failed|prisma|database|\bsql\b|status \d{3}|\(\d{3}\)|undefined|null|exception|stack/iu;

export function toPublicAiError(error: unknown, fallback: string): string {
  const message = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  const text = message.trim();
  if (!text || text.length > 300) return fallback;
  if (!/[а-яё]/iu.test(text)) return fallback;
  if (INTERNAL_PATTERN.test(text)) return fallback;
  return text;
}

export const AI_GENERATION_FALLBACK_ERROR = "Не удалось выполнить генерацию. Попробуйте ещё раз чуть позже.";
export const AI_CHAT_FALLBACK_ERROR = "Не удалось получить ответ. Попробуйте ещё раз чуть позже.";
