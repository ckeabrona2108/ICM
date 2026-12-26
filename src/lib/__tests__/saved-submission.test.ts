import assert from "node:assert/strict";
import test from "node:test";

import { normalizeWizardSeed } from "@/components/release-wizard/wizard-context";
import { buildReleaseSubmissionData } from "@/components/release-wizard/release-submission";
import type { CabinetRelease } from "@/lib/cabinet-types";
import { mapCabinetReleaseToWizardSeed, restoreStrippedCopySeed } from "@/lib/map-cabinet-to-wizard-seed";
import { authorNeedsLegalName, groupPersonRows, patchPersonGroup, setPersonGroupRoles, withPersonGroups } from "@/lib/person-groups";
import { releaseSubmissionDataSchema } from "@/lib/release-policy";
import { readSavedSubmission } from "@/lib/saved-submission";

const file = { url: "/api/uploads/object/release-masters/u/a.wav", storageKey: "release-masters/u/a.wav", fileName: "a.wav", contentType: "audio/wav", sizeBytes: 10 };
const submission = () => ({
  cover: null, language: "Русский", title: "SPACE LOVE", genre: "Pop", type: "single", label: "ICECREAMMUSIC",
  persons: [{ name: "Ckeabrona", role: "Исполнитель" }], preorderDate: "2026-01-01", startDate: "2026-01-01", releaseDate: "2026-01-01",
  territoryMode: "all", territoryCountries: [],
  tracks: [{ fileName: "a.wav", audioFile: file, title: "SPACE LOVE", metadataLanguage: "Русский", lyrics: "Текст",
    trackPersons: [{ name: "Ckeabrona", role: "Исполнитель" }, { name: "Иван Петров", role: "Автор музыки" }, { name: "Иван Петров", role: "Автор слов" }] }]
});
const release = (submissionData: unknown, status = "approved") => ({
  id: "r", status, title: "SPACE LOVE", artist: "Ckeabrona", genre: "Pop", label: "ICECREAMMUSIC", releaseDate: "2026-01-01", startDate: "2026-01-01", preorderDate: "2026-01-01",
  tracks: [{ num: 1, title: "SPACE LOVE", audioUrl: file.url, trackPersons: [] }], submissionData
}) as unknown as CabinetRelease;

test("null left by approval or an admin edit does not cost the release its data", () => {
  const saved = { ...submission(), subtitle: null, moderatorComment: null, rejectReason: null, startDate: null };
  Object.assign(saved.tracks[0], { subtitle: null, videoShotFile: null, ringtoneFile: { url: "x" } });
  assert.equal(releaseSubmissionDataSchema.safeParse(saved).success, false);
  const read = readSavedSubmission(saved);
  assert.equal(read?.tracks[0].trackPersons.length, 3);
  assert.equal(read?.tracks[0].audioFile?.storageKey, file.storageKey);
  assert.equal(read?.tracks[0].lyrics, "Текст");
  assert.equal(read?.startDate, "");
  assert.equal(read?.tracks[0].ringtoneFile, undefined);
  assert.equal(saved.moderatorComment, null, "what is stored is not changed");
  assert.equal(readSavedSubmission(null), null);
  assert.equal(readSavedSubmission({ roles: {} }), null);
});

test("editing an approved release opens with its authors and uploaded audio", () => {
  const seed = mapCabinetReleaseToWizardSeed(release({ ...submission(), moderatorComment: null }));
  assert.equal(seed.type, "single");
  assert.equal(seed.tracks?.[0].audioUpload?.storageKey, file.storageKey);
  assert.equal(seed.tracks?.[0].meta.trackPersons.length, 3);
});

test("a draft saved without its data gets it back and keeps what the artist added", () => {
  const original = mapCabinetReleaseToWizardSeed(release({ ...submission(), moderatorComment: null }));
  const stripped = submission();
  const shot = { url: "/api/uploads/object/uploads/u/shot.mp4", storageKey: "uploads/u/shot.mp4" };
  const copy = mapCabinetReleaseToWizardSeed(release({ ...stripped, type: null, changeRequest: { areas: ["tracks"], comment: "Добавляю видеошот" },
    tracks: [{ fileName: "SPACE LOVE", title: "SPACE LOVE", metadataLanguage: "Русский", trackPersons: [{ name: "Ckeabrona", role: "Исполнитель" }], videoShotFile: shot }] }, "draft"));
  const healed = restoreStrippedCopySeed(copy, original);
  assert.equal(healed.type, "single");
  assert.equal(healed.tracks?.[0].audioUpload?.storageKey, file.storageKey);
  assert.equal(healed.tracks?.[0].meta.trackPersons.length, 3);
  assert.equal(healed.tracks?.[0].meta.videoShotFile?.storageKey, shot.storageKey);
  assert.equal(healed.changeRequest?.comment, "Добавляю видеошот");
  const sound = { ...copy, type: "single" as const };
  assert.equal(restoreStrippedCopySeed(sound, original), sound, "a normal draft is left alone");
});

test("one person with several roles is one line in the form and a row per role in the release", () => {
  let n = 0;
  let rows = withPersonGroups([
    { id: "1", name: "Ckeabrona", role: "Исполнитель" }, { id: "2", name: "Иван Петров", role: "Автор музыки" },
    { id: "3", name: "Иван  петров", role: "Автор слов" }, { id: "4", name: "", role: "" }, { id: "5", name: "", role: "" }
  ]);
  assert.deepEqual(groupPersonRows(rows).map((group) => group.roles), [["Исполнитель"], ["Автор музыки", "Автор слов"], [], []]);
  rows = setPersonGroupRoles(rows, "2", ["Автор слов", "Продюсер"], () => `n${(n += 1)}`);
  assert.deepEqual(rows.map((row) => row.role), ["Исполнитель", "Автор слов", "Продюсер", "", ""]);
  rows = setPersonGroupRoles(patchPersonGroup(rows, "2", { name: "Олег" }), "2", [], () => "e");
  assert.deepEqual(groupPersonRows(rows)[1], { key: "2", name: "Олег", roles: [], lead: rows[1] });
  assert.equal(authorNeedsLegalName({ name: "Ckeabrona", roles: ["Автор слов"] }), true);
  assert.equal(authorNeedsLegalName({ name: "Иван Петров", roles: ["Автор слов"] }), false);

  const sent = buildReleaseSubmissionData(normalizeWizardSeed(mapCabinetReleaseToWizardSeed(release(submission()))));
  assert.deepEqual(sent.tracks[0].trackPersons, submission().tracks[0].trackPersons);
});
