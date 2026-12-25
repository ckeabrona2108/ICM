import assert from "node:assert/strict";
import test from "node:test";

import { emptyTrackMeta, type TrackFile, type TrackMeta } from "@/components/release-wizard/wizard-context";
import { parseStoreTemplates, saveStoreTemplate } from "@/lib/store-templates";
import { copyToOtherTracks } from "@/lib/track-copy";

const person = (name: string, role: string) => ({ id: `${role}:${name}`, name, role });
const track = (id: string, meta: Partial<TrackMeta>): TrackFile => ({ id, name: `${id}.wav`, size: 1, hasAudio: true, meta: { ...emptyTrackMeta(), ...meta } });
const roles = (item: TrackFile) => item.meta.trackPersons.map((entry) => `${entry.role}:${entry.name}`);

test("one press copies one thing to all other tracks and leaves the rest alone", () => {
  const tracks = [
    track("a", { title: "A", isrc: "ISRC-A", focusTrack: true, versionExplicit: true, copyrightPct: "50", previewStart: "00:20", metadataLanguage: "Русский", trackPersons: [person("Аня", "Автор слов"), person("Борис", "Автор слов"), person("Маша", "Исполнитель")] }),
    track("b", { title: "B", isrc: "ISRC-B", versionLive: true, trackPersons: [person("Старый", "Автор слов"), person("Гость", "feat.")] }),
    track("c", { title: "C" })
  ];
  const [a, b, c] = copyToOtherTracks(tracks, "a", { role: "Автор слов" });
  assert.equal(a, tracks[0]);
  assert.deepEqual(roles(b), ["Автор слов:Аня", "Автор слов:Борис", "feat.:Гость"]);
  assert.deepEqual(roles(c), ["Автор слов:Аня", "Автор слов:Борис"]);
  assert.equal(new Set([a, b, c].flatMap((item) => item.meta.trackPersons.map((entry) => entry.id))).size, 8);
  assert.equal(b.meta.copyrightPct, tracks[1].meta.copyrightPct);
  // An empty role must not wipe the other tracks.
  assert.equal(copyToOtherTracks(tracks, "a", { role: "Продюсер" }), tracks);

  const all = (["copyright", "params", "version", "language"] as const).reduce((list, item) => copyToOtherTracks(list, "a", item), tracks);
  const { meta } = all[1];
  assert.deepEqual([meta.copyrightPct, meta.previewStart, meta.metadataLanguage, meta.versionExplicit, meta.versionLive], ["50", "00:20", "Русский", true, false]);
  assert.deepEqual([meta.title, meta.isrc, meta.focusTrack], ["B", "ISRC-B", false]);
});

test("store templates: same name updates, the limit and bad input are refused, extra fields are dropped", async () => {
  let stored: unknown = [{ id: "broken" }];
  const tx = {
    $executeRaw: async () => 0,
    platform_settings: { findUnique: async () => ({ value_json: stored }), upsert: async ({ update }: { update: { value_json: unknown } }) => { stored = update.value_json; } }
  };
  const prisma = { $transaction: async (run: (db: typeof tx) => unknown) => run(tx) } as never;
  const data = { platformMode: "selected", platforms: ["vk"], territoryMode: "all", territoryCountries: [], title: "нет" };
  const [first] = await saveStoreTemplate(prisma, "u", { name: " СНГ ", data });
  assert.ok(!("title" in first.data));
  const again = await saveStoreTemplate(prisma, "u", { name: "снг", data: { ...data, platforms: ["vk", "yandex"] } });
  assert.deepEqual([again.length, again[0].id, again[0].data.platforms.length], [1, first.id, 2]);
  await assert.rejects(saveStoreTemplate(prisma, "u", { name: "", data }), /название/u);
  await assert.rejects(saveStoreTemplate(prisma, "u", { name: "x", data: { ...data, platforms: [] } }), /Выберите/u);
  for (let i = 1; i < 20; i += 1) await saveStoreTemplate(prisma, "u", { name: `t${i}`, data });
  await assert.rejects(saveStoreTemplate(prisma, "u", { name: "лишний", data }), /до 20/u);
  assert.equal(parseStoreTemplates(stored).length, 20);
});
