import assert from "node:assert/strict";
import test from "node:test";

import { buildChatPrompt } from "../ai-chat-llm";
import { CHAT_HISTORY_CHAR_LIMIT, CHAT_MAX_PROMPT_CHARS, CHAT_MODELS, chatWorstCaseCost } from "../ai-studio-fal-models";

test("the longest chat message on any model costs us less than the artist pays", () => {
  const rubPerUsd = 110; // headroom over today's rate
  for (const model of CHAT_MODELS) {
    const ourCostRub = (chatWorstCaseCost(model) / 1000) * rubPerUsd;
    const artistPaysRub = model.priceTokens * 0.5;
    assert.ok(artistPaysRub > ourCostRub * 1.5, `${model.label}: ${artistPaysRub} ₽ vs ${ourCostRub.toFixed(2)} ₽`);
  }
});

test("chat never sends more than the priced limits", () => {
  const history = Array.from({ length: 30 }, (_, index) => ({
    role: index % 2 === 0 ? ("user" as const) : ("assistant" as const),
    content: "я".repeat(5000)
  }));
  const prompt = buildChatPrompt(history, "ы".repeat(20_000));
  assert.ok(prompt.length <= CHAT_HISTORY_CHAR_LIMIT + CHAT_MAX_PROMPT_CHARS + 100);
});
