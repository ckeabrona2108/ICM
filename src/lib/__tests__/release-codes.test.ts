import assert from "node:assert/strict";
import test from "node:test";

import { fillCodesFromOriginal, readIsrc, readUpc, storedIsrcs, withStoredIsrcs } from "../release-codes";
import { diffReleaseSubmissions } from "../release-copy-changes";
import { pickOpenFinanceTrack, withoutReleaseCopies } from "../smart-catalog-sync-service";

const track = (title: string, isrc = "", storageKey?: string) => ({ audioUpload: storageKey ? { storageKey } : null, meta: { title, isrc } });

test("a broken stored code is not carried into the form, where it would block sending", () => {
  assert.equal(readUpc(" 5063945424237 "), "5063945424237");
  assert.equal(readUpc("нет"), "");
  assert.equal(readIsrc("ru-a1b-26-00001"), "RUA1B2600001");
  assert.equal(readIsrc("123"), "");
});

test("accepted ISRC find their tracks by title, then by place", () => {
  const stored = [{ title: "Б", isrc: "RUA1B2600002" }, { title: "А", isrc: "RUA1B2600001" }];
  assert.deepEqual(storedIsrcs([{ title: "а" }, { title: "Б" }], stored), ["RUA1B2600001", "RUA1B2600002"]);
  assert.deepEqual(storedIsrcs([{ title: "Х" }, { title: "Х" }], [{ title: "Х", isrc: "RUA1B2600001" }, { title: "Х", isrc: "RUA1B2600002" }]), ["RUA1B2600001", "RUA1B2600002"]);
  assert.deepEqual(storedIsrcs([{ title: "Новый" }], stored), [""]);
});

test("codes given at acceptance are not shown to the moderator as the artist's change", () => {
  const sent = { tracks: [{ title: "А", isrc: "" }] };
  const stored = [{ title: "А", isrc: "RUA1B2600001" }];
  const copy = { tracks: [{ title: "А", isrc: "RUA1B2600001" }] };
  assert.equal(diffReleaseSubmissions(withStoredIsrcs(sent, stored), copy).length, 0);
  assert.equal(diffReleaseSubmissions(sent, copy).length, 1);
});

test("an edit started earlier gets the original's codes, a new recording does not", () => {
  const original = { upc: "5063945424237", tracks: [track("А", "RUA1B2600001", "a.wav"), track("Б", "RUA1B2600002", "b.wav")] };
  const copy = { upc: "", tracks: [track("Переименован", "", "a.wav"), track("Совсем новый", "", "n.wav")] };
  const filled = fillCodesFromOriginal(copy, original);
  assert.equal(filled.upc, "5063945424237");
  assert.deepEqual(filled.tracks.map((item) => item.meta.isrc), ["RUA1B2600001", ""]);
});

test("a report row with an ISRC goes to the release, not to its edit under way", () => {
  const edit = { id: "edit", release: { roles: { copyOfReleaseId: "r1" } } };
  const closed = { id: "closed", release: { roles: { copyOfReleaseId: "r1", mergedIntoReleaseId: "r1" } } };
  const live = { id: "live", release: { roles: {} } };
  assert.equal(pickOpenFinanceTrack([closed, edit, live])?.id, "live");
  assert.equal(pickOpenFinanceTrack([closed, edit])?.id, "edit");
  assert.equal(pickOpenFinanceTrack([]), undefined);
  assert.deepEqual(withoutReleaseCopies([edit, live]).map((item) => item.id), ["live"]);
  assert.equal(withoutReleaseCopies([edit]).length, 1);
});
