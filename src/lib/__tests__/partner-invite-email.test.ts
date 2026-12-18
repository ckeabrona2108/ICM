import assert from "node:assert/strict";
import test from "node:test";

import { buildPartnerInviteEmail } from "@/lib/partner-invite-email";

test("the partner invitation links to the cabinet on the partner's own address", () => {
  const letter = buildPartnerInviteEmail({ name: "Иван", brandName: "Studio <One>", slug: "studio-one" });
  assert.match(letter.cabinetUrl, /^https?:\/\/studio-one\..+\/dashboard\/partner$/);
  assert.match(letter.text, /Добрый день, Иван!/);
  assert.ok(letter.text.includes(letter.cabinetUrl));
  assert.ok(letter.html.includes(`href="${letter.cabinetUrl}"`));
  assert.ok(letter.html.includes("Studio &lt;One&gt;"), "the brand name is escaped in HTML");
  assert.ok(!letter.html.includes("<One>"));
  assert.match(letter.text, /модератор проверит/);
});

test("the invitation greets politely without a name", () => {
  assert.match(buildPartnerInviteEmail({ name: " ", brandName: "X", slug: "abc" }).text, /^Добрый день!/);
});
