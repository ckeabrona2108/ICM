import assert from "node:assert/strict";
import test from "node:test";

import {
  acceptLyricsLayout,
  applyLyricsFormatFixes,
  applyTypoFixes,
  findLyricsFormatIssues,
  parseLyricsAiAnswer
} from "../lyrics-check";

test("format rules catch section tags, x2, links, timestamps and double empty lines", () => {
  const issues = findLyricsFormatIssues(["[Припев]", "Я иду домой x2", "", "", "пиши мне на site.ru", "[01:23] ночь"].join("\n"));
  const lines = issues.map((issue) => issue.line);
  assert.deepEqual(lines, [1, 2, 4, 5, 6]);
});

test("clean lyrics have no format issues", () => {
  assert.equal(findLyricsFormatIssues("Ночь на районе\nГорят огни\n\nМы снова вместе").length, 0);
});

test("format fixes drop tags and x2 and squeeze empty lines", () => {
  const fixed = applyLyricsFormatFixes("Куплет 1:\nЯ иду домой (x2)\n\n\nДомой\n\n");
  assert.equal(fixed, "Я иду домой\n\nДомой");
});

test("AI answer is read leniently and junk is dropped", () => {
  const parsed = parseLyricsAiAnswer(
    'Вот: {"explicit": false, "drugs": false, "issues": [{"kind":"typo","line":2,"text":"сдесь","fix":"здесь"},{"kind":"bad","text":"x"},{"kind":"explicit","line":99,"text":"слово"}]}',
    "раз\nтут сдесь\nтри"
  );
  assert.ok(parsed);
  assert.equal(parsed.issues.length, 2);
  assert.equal(parsed.issues[1].line, null);
  assert.equal(parsed.explicit, true);
  assert.equal(parseLyricsAiAnswer("не json", "раз"), null);
});

test("typo fixes touch only the named line", () => {
  assert.equal(applyTypoFixes("сдесь\nсдесь", [{ line: 2, text: "сдесь", fix: "здесь" }]), "сдесь\nздесь");
});

test("layout is accepted only when the words stay the same", () => {
  const original = "Ночь на районе горят огни мы снова вместе";
  assert.equal(acceptLyricsLayout(original, "Ночь на районе\nГорят огни\n\n\nМы снова вместе"), "Ночь на районе\nГорят огни\n\nМы снова вместе");
  assert.equal(acceptLyricsLayout(original, "Ночь на районе\nГорят огни\nМы снова тут"), null);
});

test("a real line that starts like a tag is kept", () => {
  assert.equal(findLyricsFormatIssues("Хук справа, апперкот\nПрипев звучит в голове").length, 0);
  assert.equal(findLyricsFormatIssues("[Куплет 1: Feduk]\nПрипев (x2):\nКуплет 2").length, 3);
});

test("layout may drop inline captions and capitalises lines", () => {
  const original = "ночь горит Припев мы летим Второй куплет утро";
  assert.equal(acceptLyricsLayout(original, "ночь горит\n\nПрипев\nмы летим\n\nВторой куплет\nутро"), "Ночь горит\n\nМы летим\n\nУтро");
  assert.equal(acceptLyricsLayout(original, "Ночь горит\n\nМы летим\n\nУтро"), "Ночь горит\n\nМы летим\n\nУтро");
  assert.equal(acceptLyricsLayout("ночь горит мы летим", "Ночь горит"), null);
});

test("drug issue keeps the real line, what it is and a clean variant", () => {
  const lyrics = "Ночь на районе\nМы курим траву до утра";
  const parsed = parseLyricsAiAnswer('{"drugs":true,"issues":[{"kind":"drugs","line":1,"text":"курим траву","fix":"Мы смотрим в небо до утра","about":"трава (марихуана)"}]}', lyrics);
  assert.ok(parsed);
  const [issue] = parsed.issues;
  assert.equal(issue.line, 2);
  assert.equal(issue.lineText, "Мы курим траву до утра");
  assert.equal(issue.about, "трава");
  assert.match(issue.hint, /перезапишите/u);
  assert.equal(applyTypoFixes(lyrics, [issue]), "Ночь на районе\nМы смотрим в небо до утра");
});
