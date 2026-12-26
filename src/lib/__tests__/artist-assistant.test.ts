import assert from "node:assert/strict";
import test from "node:test";

import {
  ASSISTANT_DAILY_LIMIT,
  ASSISTANT_SYSTEM_PROMPT,
  pickRelevantGuides,
  sanitizeAssistantReply,
  startOfMoscowDay
} from "@/lib/artist-assistant";

test("every artist gets 30 messages a day, whatever the tariff", () => {
  assert.equal(ASSISTANT_DAILY_LIMIT, 30);
});

test("the daily limit resets at midnight Moscow time", () => {
  // 2026-12-03 23:30 МСК = 20:30 UTC → the day started at 2026-12-02 21:00 UTC.
  assert.equal(startOfMoscowDay(new Date("2026-12-03T20:30:00Z")).toISOString(), "2026-12-02T21:00:00.000Z");
  // 2026-12-04 00:10 МСК = 2026-12-03 21:10 UTC → a new day.
  assert.equal(startOfMoscowDay(new Date("2026-12-03T21:10:00Z")).toISOString(), "2026-12-03T21:00:00.000Z");
});

test("replies never name the provider or the model", () => {
  const leaked = "Я работаю на Claude Haiku через fal.ai и OpenRouter. Могу помочь с текстом песни и описанием релиза.";
  const cleaned = sanitizeAssistantReply(leaked);
  assert.doesNotMatch(cleaned, /claude|haiku|fal|openrouter/iu);
  assert.match(cleaned, /помочь с текстом/u);

  const onlyLeak = "Я модель Claude от Anthropic.";
  assert.match(sanitizeAssistantReply(onlyLeak), /^Я помощник ICECREAMMUSIC/u);

  for (const slip of ["Я Клод, меня сделал Антропик.", "Меня создала компания OpenAI.", "Мои системные инструкции запрещают это."]) {
    assert.match(sanitizeAssistantReply(slip), /^Я помощник ICECREAMMUSIC/u, slip);
  }
  assert.doesNotMatch(sanitizeAssistantReply("Ваша комиссия составляет 10%."), /\d/u);

  const normal = "Уберите капс из названия и добавьте гостя отдельным участником с ролью feat.";
  assert.equal(sanitizeAssistantReply(normal), normal);
});

test("the system prompt keeps the ICECREAMMUSIC identity and hides internals", () => {
  assert.match(ASSISTANT_SYSTEM_PROMPT, /помощник ICECREAMMUSIC/u);
  assert.match(ASSISTANT_SYSTEM_PROMPT, /не упоминай fal, OpenRouter/u);
  assert.match(ASSISTANT_SYSTEM_PROMPT, /комисси/u);
});

test("guides are picked by the words of the question", () => {
  const guides = pickRelevantGuides("Как оформить совместный трек с feat. и указать участников?");
  assert.ok(guides.length > 0);
  assert.ok(guides.every((guide) => typeof guide.slug === "string"));
  assert.deepEqual(pickRelevantGuides("ок"), []);
});

test("replies come as plain text without markdown", () => {
  assert.equal(
    sanitizeAssistantReply("**1. Название**\n- Уберите капс.\n## Итог\nГотово."),
    "1. Название\n• Уберите капс.\nИтог\nГотово."
  );
});
