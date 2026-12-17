import assert from "node:assert/strict";
import test from "node:test";

import type { PartnerAccount } from "@/lib/partner-account";
import { cabinetDefaults, STUDIO_BACKGROUND } from "@/lib/partner-appearance";
import { appearanceSchema, readCabinetAppearance, saveCabinetAppearance } from "@/lib/partner-appearance-server";
import { showcasePhotoPath } from "@/lib/partner-showcase-photo";

const account = {
  id: "22222222-2222-4222-8222-222222222222", userId: "owner", theme: "dark",
  logoUrl: null, coverUrl: "https://example.test/admin.jpg", accentColor: "#7b3df5"
} as PartnerAccount;
const defaults = cabinetDefaults(account);
const own = showcasePhotoPath(account.id, "a".repeat(64) + ".webp");

test("cabinet appearance accepts only owned photos, defaults and bounded settings", () => {
  const schema = appearanceSchema(account);
  assert.ok(schema.safeParse(defaults).success);
  assert.ok(schema.safeParse({ ...defaults, coverUrl: STUDIO_BACKGROUND, logoUrl: own }).success);
  for (const patch of [
    { coverUrl: own.replace("22", "11") }, { logoUrl: "javascript:alert(1)" }, { coverUrl: "https://example.com/image.jpg" },
    { shade: 0 }, { glow: 101 }, { blur: 45 }, { position: "url(test)" }, { accentColor: "red" }, { tier: "label" }, { userId: "other" }
  ]) assert.equal(schema.safeParse({ ...defaults, ...patch }).success, false);
});

test("cabinet only stores private overrides, inherits admin changes and resets by partner key", async () => {
  let stored: unknown;
  const key = "partner_appearance:" + account.id;
  const db = { platform_settings: {
    upsert: async (args: { where: { key: string }; update: { value_json: unknown } }) => {
      assert.equal(args.where.key, key);
      stored = args.update.value_json;
    },
    findUnique: async () => stored ? { value_json: stored } : null,
    deleteMany: async (args: { where: { key: string } }) => { assert.equal(args.where.key, key); stored = undefined; }
  } } as unknown as Parameters<typeof readCabinetAppearance>[0];
  await saveCabinetAppearance(db, account, { ...defaults, coverUrl: null, logoUrl: own });
  assert.deepEqual(stored, { coverUrl: null, logoUrl: own });
  const result = await readCabinetAppearance(db, { ...account, theme: "light" });
  assert.equal(result.coverUrl, null);
  // Light was dropped: an admin "light" still shows the dark cabinet.
  assert.equal(result.theme, "dark");
  assert.equal(account.coverUrl, defaults.coverUrl);
  await saveCabinetAppearance(db, account, defaults);
  assert.equal(stored, undefined);
  assert.deepEqual(await readCabinetAppearance(db, account), defaults);
});
