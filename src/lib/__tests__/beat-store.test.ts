import assert from "node:assert/strict";
import test from "node:test";

import { beatLicenseDocument, renderBeatLicense } from "../beat-license-pdf";
import { beatPreviewPath, licenseFiles, licenseTerms } from "../beat-store-shared";
import { isAudioFile } from "../partner-embed";
import { licenseSchema, portfolioSchema, profileSchema } from "../partner-showcase-schema";

const base = { title: "Night Drive", kind: "audio", rightsConfirmed: true } as const;

test("a beat on sale may skip the link, other works may not", () => {
  assert.equal(portfolioSchema.safeParse({ ...base, url: "", forSale: true }).success, true);
  assert.equal(portfolioSchema.safeParse({ ...base, url: "" }).success, false);
  assert.equal(portfolioSchema.safeParse({ ...base, url: "https://soundcloud.com/a/b" }).success, true);
});

test("old licences without files and terms still parse; new fields are checked", () => {
  assert.equal(licenseSchema.safeParse({ title: "MP3", amount: 1000 }).success, true);
  assert.equal(licenseSchema.safeParse({ title: "MP3", amount: 1000, files: ["flac"] }).success, false);
  const parsed = licenseSchema.parse({ title: "WAV", amount: 1500, terms: { copies: 50000 } });
  assert.deepEqual(parsed.terms, { songs: 1, copies: 50000, years: 0, credit: false, sync: true, performance: true });
});

test("files of a licence: as set, else MP3 and WAV, with the trackout for full rights", () => {
  assert.deepEqual(licenseFiles({ files: ["wav", "wav"] }), ["wav"]);
  assert.deepEqual(licenseFiles({}), ["mp3", "wav"]);
  assert.deepEqual(licenseFiles({ exclusive: true }), ["mp3", "wav", "trackout"]);
  assert.equal(licenseTerms({}).songs, 1);
});

test("the stored preview plays in the page player; other paths of ours do not", () => {
  const id = "0f8e2c1a-1b2c-4d5e-8f90-123456789abc";
  assert.equal(isAudioFile(beatPreviewPath(id)), true);
  assert.equal(isAudioFile(`/api/beats/${id}/files.zip`), false);
  assert.equal(isAudioFile("http://example.com/a.mp3"), false);
});

test("the licence names the parties, the files and the terms", async () => {
  const input = {
    number: "ICM-261219-AB12", date: "2026-12-19T10:00:00.000Z", beatTitle: "Night Drive",
    license: licenseSchema.parse({ title: "WAV лицензия", amount: 1500, files: ["mp3", "wav"], terms: { copies: 50000, years: 2, credit: true, sync: false } }),
    licensor: "Северов Олег", partnerName: "Northline", licensee: "Иван Петров"
  };
  const text = JSON.stringify(beatLicenseDocument(input).content).replace(/[\u00a0\u202f]/gu, " ");
  for (const part of ["Северов Олег", "Иван Петров", "Night Drive", "MP3 без тега, WAV", "1 500 руб.", "50 000", "2 года, до 19.12.2028", "prod. by Northline", "Неисключительная"]) {
    assert.ok(text.includes(part), part);
  }
  assert.ok(text.includes("Не разрешено"));
  const exclusive = JSON.stringify(beatLicenseDocument({ ...input, license: { ...input.license, exclusive: true } }).content);
  assert.ok(exclusive.includes("Лицензия исключительная"));
  assert.ok(!exclusive.includes("Неисключительная"));
  const pdf = await renderBeatLicense(input);
  assert.equal(pdf.subarray(0, 4).toString(), "%PDF");
});

test("the licensor is kept on the profile and limited in length", () => {
  const shape = profileSchema.shape.licensor;
  assert.equal(shape.safeParse("ИП Северов О. И.").success, true);
  assert.equal(shape.safeParse("x".repeat(161)).success, false);
});
