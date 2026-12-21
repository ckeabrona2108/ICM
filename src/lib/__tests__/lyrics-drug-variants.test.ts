import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { cleanDrugVariants, isCleanDrugVariant, parseLyricsAiAnswer, parseLyricsRewriteAnswer } from "@/lib/lyrics-check";

const line = "Курил спайс и наркотики";

describe("drug line variants", () => {
  it("never offers the same line back", () => {
    assert.equal(isCleanDrugVariant("Курил спайс и наркотики", line, "спайс"), false);
    assert.equal(isCleanDrugVariant("курил спайс, и наркотики!", line, "спайс"), false);
  });

  it("drops variants that still mention drugs", () => {
    assert.equal(isCleanDrugVariant("Курил траву до утра", line, "спайс"), false);
    assert.equal(isCleanDrugVariant("Накурились до утра", line, "спайс"), false);
    assert.equal(isCleanDrugVariant("Пил чай и смотрел на закат", line, "спайс"), true);
    assert.equal(isCleanDrugVariant("Ел фасоль в Берлине", line, "спайс"), true);
  });

  it("keeps up to three distinct clean variants", () => {
    assert.deepEqual(cleanDrugVariants(["Курил спайс и наркотики", "Не спал всю ночь", "Не спал всю ночь!", "А", "Б", "В"], line, "спайс"), ["Не спал всю ночь", "А", "Б"]);
  });

  it("reads fixes from the check answer and from a rewrite", () => {
    const raw = JSON.stringify({ explicit: false, drugs: true, issues: [{ kind: "drugs", line: 1, text: "спайс", fix: "Курил спайс и наркотики", fixes: ["Курил спайс и наркотики", "Пил чай и смотрел на закат"], about: "спайс" }] });
    const parsed = parseLyricsAiAnswer(raw, line);
    assert.deepEqual(parsed?.issues[0].variants, ["Пил чай и смотрел на закат"]);
    assert.equal(parsed?.issues[0].fix, "Пил чай и смотрел на закат");
    assert.deepEqual(parseLyricsRewriteAnswer('{"variants":["Курил спайс","Не спал до утра"]}', line, "спайс"), ["Не спал до утра"]);
  });
});
