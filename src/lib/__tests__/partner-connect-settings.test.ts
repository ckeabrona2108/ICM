import assert from "node:assert/strict";
import test from "node:test";

import { partnerConnectSettingsSchema as settings } from "@/lib/partner-connect-settings";

test("channel preferences keep credential fields out of bot settings", () => {
  for (const key of ["token", "confirmationCode", "secret"]) {
    assert.equal(settings.safeParse({ [key]: "test" }).success, false);
  }
  assert.deepEqual(settings.parse({}).quickReplies, []);
  assert.equal(settings.parse({ notifyStatus: false }).notifyStatus, false);
});

test("working hours are optional and limited to one valid Moscow day", () => {
  assert.equal(settings.parse({}).workingHours, "");
  assert.equal(settings.parse({ workingHours: " 09:00-20:30 " }).workingHours, "09:00-20:30");
  for (const workingHours of ["9:00-17:00", "12:00-12:00", "18:00-08:00", "10:60-12:00", "10:00-24:00"]) {
    assert.equal(settings.safeParse({ workingHours }).success, false);
  }
});

test("reply templates are trimmed and bounded", () => {
  assert.deepEqual(settings.parse({ quickReplies: [" Добрый день! "] }).quickReplies, ["Добрый день!"]);
  for (const quickReplies of [[" "], ["a".repeat(1001)], Array(21).fill("a")]) {
    assert.equal(settings.safeParse({ quickReplies }).success, false);
  }
});
