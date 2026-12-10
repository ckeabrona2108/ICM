import assert from "node:assert/strict";
import test from "node:test";

import { primaryArtistName } from "../partner-artist-name";
import { artistKey, normalizeArtistSettings, resolveArtistKey } from "../partner-artists";

test("artist name: stage name kept, real name dropped", () => {
  assert.equal(primaryArtistName("Malika (Щербакова Малика)"), "Malika");
  assert.equal(primaryArtistName("FATAL' (Лебедева Татьяна Эдуардовна, Руфанова Анна Валерьевна)"), "FATAL'");
  assert.equal(primaryArtistName("Шведов Андрей Александрович(YUNG$HVED) Ульянов Иван Иванович(Evianway)"), "YUNG$HVED");
  assert.equal(primaryArtistName("TigerGid,FLESH (Почекуев Александр Руфинович, Павел Андреевич Дылдин) "), "TigerGid");
  assert.equal(primaryArtistName("Ася Войнова"), "Ася Войнова");
  assert.equal(primaryArtistName("Вася feat. Маша"), "Вася");
  assert.equal(primaryArtistName(null), "Без артиста");
  assert.equal(primaryArtistName("null"), "Без артиста");
});

test("artist merges: chains resolve, loops stop, junk is dropped", () => {
  const settings = normalizeArtistSettings({
    merges: { a: "b", b: "c", x: "x", loop1: "loop2", loop2: "loop1", bad: 5 },
    profiles: { c: { name: "  Cee  ", photoUrl: "javascript:alert(1)" }, d: { name: "" } },
    shares: { c: "abcdefghij0123456789", d: "short" }
  });
  assert.equal(resolveArtistKey(settings, "a"), "c");
  assert.equal(resolveArtistKey(settings, "z"), "z");
  assert.ok(["loop1", "loop2"].includes(resolveArtistKey(settings, "loop1")));
  assert.equal(settings.merges.x, undefined);
  assert.equal(settings.merges.bad, undefined);
  assert.deepEqual(settings.profiles, { c: { name: "Cee" } });
  assert.deepEqual(settings.shares, { c: "abcdefghij0123456789" });
  assert.equal(artistKey("  YUNG$HVED  "), "yung$hved");
});
