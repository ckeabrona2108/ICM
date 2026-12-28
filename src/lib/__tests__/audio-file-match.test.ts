import assert from "node:assert/strict";
import test from "node:test";

import { matchAudioFiles, type AudioTargetTrack } from "@/lib/audio-file-match";

const track = (id: string, over: Partial<AudioTargetTrack>): AudioTargetTrack => ({ id, releaseId: "ep", releaseTitle: "Ночь", artist: "Testy", upc: "5063827183566", index: 1, title: id, subtitle: null, isrc: null, hasAudio: false, ...over });
const TRACKS = [
  track("hope", { title: "HOPE", isrc: "RUA1H2565940" }),
  track("weird", { title: "Дождь", index: 2, isrc: "RUA1H2565941" }),
  track("fast", { title: "Дождь", subtitle: "Speed Up", index: 3, isrc: "RUA1H2565942" }),
  track("single", { releaseId: "s", releaseTitle: "HOPE", upc: "036000291452", title: "HOPE", isrc: "RUA1H2565940" }),
  track("intro-a", { title: "Интро", index: 4, isrc: "RUA1H2565943" }),
  track("intro-b", { releaseId: "s2", releaseTitle: "Утро", upc: "5063673430036", title: "Интро", isrc: "RUA1H2565999" })
];
const match = (...paths: string[]) => matchAudioFiles(paths.map((path) => ({ id: path, path })), TRACKS);

test("a file finds its track by ISRC, one recording serves the single and the album", () => {
  assert.deepEqual(match("RU-A1H-25-65940.wav").byTrack, { hope: "RU-A1H-25-65940.wav", single: "RU-A1H-25-65940.wav" });
  assert.deepEqual(match("36000291452/RUA1H2565940_HOPE.flac").byTrack, { single: "36000291452/RUA1H2565940_HOPE.flac" });
  // A code we do not have is another recording, whatever its title says.
  assert.deepEqual(match("RUA1H2500000 HOPE.wav"), { byTrack: {}, unmatched: ["RUA1H2500000 HOPE.wav"], notNeeded: [] });
});

test("a file finds its track by title, number and folder", () => {
  assert.deepEqual(match("02. Testy - Дождь.wav").byTrack, { weird: "02. Testy - Дождь.wav" });
  assert.deepEqual(match("Testy - Дождь (Speed Up).wav").byTrack, { fast: "Testy - Дождь (Speed Up).wav" });
  assert.deepEqual(match("Testy - Дождь.wav".normalize("NFD")).byTrack, { weird: "Testy - Дождь.wav".normalize("NFD") });
  assert.deepEqual(match("5063827183566/02.wav").byTrack, { weird: "5063827183566/02.wav" });
  assert.deepEqual(match("Утро/Интро.wav").byTrack, { "intro-b": "Утро/Интро.wav" });
});

test("anything doubtful is left for a person", () => {
  assert.deepEqual(match("Интро.wav", "02.wav", "master final.wav"), { byTrack: {}, unmatched: ["Интро.wav", "02.wav", "master final.wav"], notNeeded: [] });
  // Two files for one track: the first stands, the second is asked about.
  const twice = match("02 Дождь.wav", "copy/Дождь.flac");
  assert.deepEqual([twice.byTrack, twice.unmatched], [{ weird: "02 Дождь.wav" }, ["copy/Дождь.flac"]]);
});

test("a track that has audio is never overwritten by the pile", () => {
  const result = matchAudioFiles([{ id: "f", path: "Дождь.wav" }], TRACKS.map((item) => (item.id === "weird" ? { ...item, hasAudio: true } : item)));
  assert.deepEqual(result, { byTrack: {}, unmatched: [], notNeeded: ["f"] });
});
