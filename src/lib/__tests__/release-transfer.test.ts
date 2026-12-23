import assert from "node:assert/strict";
import test from "node:test";

import { validateReleaseTransfer } from "@/lib/release-policy";

const track = (isrc?: string) => ({ fileName: "a.wav", title: "A", metadataLanguage: "ru", trackPersons: [], isrc });
const now = new Date("2026-12-23T12:00:00Z");

test("a release without transfer is not checked", () => {
  assert.deepEqual(validateReleaseTransfer({ transfer: null, upc: "", tracks: [track()] }, now), []);
});

test("a transfer needs the old UPC, every ISRC, the distributor, a past date and the promise", () => {
  const issues = validateReleaseTransfer({ transfer: { fromDistributor: "", originalReleaseDate: "2027-01-10", keepUntilLive: false }, upc: "", tracks: [track("RUA1D2400001"), track()] }, now);
  assert.deepEqual(issues.map((issue) => issue.field).sort(), ["tracks.1.isrc", "transfer.fromDistributor", "transfer.keepUntilLive", "transfer.originalReleaseDate", "upc"].sort());
});

test("a complete transfer passes", () => {
  const issues = validateReleaseTransfer({ transfer: { fromDistributor: "Believe", originalReleaseDate: "2024-05-17", keepUntilLive: true }, upc: "4600009990999", tracks: [track("RUA1D2400001")] }, now);
  assert.deepEqual(issues, []);
});
