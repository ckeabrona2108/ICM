import assert from "node:assert/strict";
import test from "node:test";

import { contactHref, normalizeContact } from "@/lib/partner-guest-applications-shared";
import { guestApplicationSchema } from "@/lib/partner-guest-applications";
import { buildPartnerApplicationTelegramText } from "@/lib/telegram-notifier";

test("contacts are normalised or rejected", () => {
  assert.equal(normalizeContact("telegram", "https://t.me/Some_Name"), "@Some_Name");
  assert.equal(normalizeContact("telegram", "@abc"), null);
  assert.equal(normalizeContact("vk", "https://vk.com/id123"), "vk.com/id123");
  assert.equal(normalizeContact("email", "Name@Mail.RU"), "name@mail.ru");
  assert.equal(normalizeContact("email", "nope"), null);
  assert.equal(normalizeContact("phone", "+7 (900) 000-00-00"), "+79000000000");
  assert.equal(normalizeContact("phone", "123"), null);
  assert.equal(contactHref("telegram", "@Some_Name"), "https://t.me/Some_Name");
  assert.equal(contactHref("vk", "vk.com/id123"), "https://vk.com/id123");
});

test("guest form needs consent, a contact and a real description", () => {
  const base = { brand: "Northline", specialty: "Сведение", description: "Сводим рэп и поп восемь лет", contactKind: "telegram", contact: "@northline", privacy: true };
  assert.ok(guestApplicationSchema.safeParse(base).success);
  assert.ok(guestApplicationSchema.safeParse({ ...base, link: "" }).success);
  assert.equal(guestApplicationSchema.safeParse({ ...base, privacy: false }).success, false);
  assert.equal(guestApplicationSchema.safeParse({ ...base, description: "коротко" }).success, false);
  assert.equal(guestApplicationSchema.safeParse({ ...base, link: "javascript:alert(1)" }).success, false);
  assert.equal(guestApplicationSchema.safeParse({ ...base, contactKind: "fax" }).success, false);
});

test("admin Telegram message has the contact and a link to the list", () => {
  const text = buildPartnerApplicationTelegramText({ brand: "Northline", specialty: "Сведение", contactLabel: "Telegram", contact: "@northline", link: null, description: "x".repeat(700) });
  assert.match(text, /Telegram: @northline/u);
  assert.match(text, /\/admin\/partners\/applications/u);
  assert.ok(text.includes("…"));
});
