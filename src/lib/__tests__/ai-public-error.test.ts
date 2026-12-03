import assert from "node:assert/strict";
import test from "node:test";

import { AI_GENERATION_FALLBACK_ERROR as FALLBACK, toPublicAiError } from "@/lib/ai-public-error";

test("provider and key errors never reach artists", () => {
  for (const message of [
    "fal.ai authorization failed.",
    "FAL_KEY is not configured",
    "fal.ai queue submit failed (502).",
    "fetch failed",
    "Ошибка fal: 401",
    "Invalid `prisma.ai_generations.create()` invocation"
  ]) {
    assert.equal(toPublicAiError(new Error(message), FALLBACK), FALLBACK, message);
  }
});

test("our own Russian messages pass as they are", () => {
  for (const message of [
    "Недостаточно токенов: нужно 400.",
    "Модель не вернула медиафайл. Попробуйте другой запрос или другую модель.",
    "Не удалось запустить генерацию видео. Токены вернули на баланс, попробуйте ещё раз."
  ]) {
    assert.equal(toPublicAiError(message, FALLBACK), message);
  }
  assert.equal(toPublicAiError(null, FALLBACK), FALLBACK);
});
