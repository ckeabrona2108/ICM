import assert from "node:assert/strict";
import test from "node:test";

import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { ShowcaseRequestForm } from "@/components/partner-showcase/showcase-request-form";
import type { PartnerAccount } from "@/lib/partner-account";
import { updatePartnerRequest } from "@/lib/partner-requests";
import { prisma } from "@/lib/prisma";
import { publicPartnerRequestSchema } from "@/lib/partner-request-schema";

test("guest request stays email-only when there are no active channels", () => {
  const html = renderToStaticMarkup(React.createElement(ShowcaseRequestForm, { partnerSlug: "studio" }));
  assert.match(html, /name="email"/u);
  assert.match(html, /Получить код/u);
  assert.doesNotMatch(html, /name="channel"|Telegram|VK/u);
});

test("guest request shows only available channels alongside email, without a processing banner", () => {
  const html = renderToStaticMarkup(React.createElement(ShowcaseRequestForm, {
    partnerSlug: "studio", channels: ["telegram"]
  }));
  assert.match(html, /name="channel"/u);
  assert.match(html, />Email<\/option>/u);
  assert.match(html, />Telegram<\/option>/u);
  assert.doesNotMatch(html, />VK<\/option>/u);
  assert.doesNotMatch(html, /обрабатываются через ICECREAMMUSIC/u);
  assert.match(html, /Политика конфиденциальности/u);
});

test("guest confirmation accepts only supported channel names and never trusts a provided partner ID", () => {
  const input = { action: "confirm", requestId: "047fb996-86ec-4d3b-9037-6a98795617a1", code: "01234567" };
  assert.deepEqual(publicPartnerRequestSchema.parse(input), input);
  for (const channel of ["telegram", "vk"]) {
    assert.deepEqual(publicPartnerRequestSchema.parse({ ...input, channel, partnerId: "other" }), { ...input, channel });
    assert.equal(publicPartnerRequestSchema.safeParse({ ...input, channel, code: "" }).success, false);
  }
  assert.equal(publicPartnerRequestSchema.safeParse({ ...input, channel: "other" }).success, false);
});

test("linked requests keep notes and spam reports but status changes belong to the external order", async (t) => {
  const partner = { id: "partner-a", userId: "owner-a" } as PartnerAccount;
  let available = true;
  const writes: unknown[] = [];
  const db = {
    async $queryRaw(parts: TemplateStringsArray, ...params: unknown[]) {
      const sql = parts.join("?");
      if (sql.includes("FOR UPDATE")) return [{ status: "new", spam_reported_at: null }];
      if (sql.includes("to_regclass")) return [{ available }];
      assert.match(sql, /FROM icecream.connect_orders/u);
      assert.deepEqual(params, [partner.id, ["request-a"]]);
      return [{ request_id: "request-a", contact_id: "contact-a" }];
    },
    partner_requests: { update: async (input: unknown) => writes.push(input) }
  };
  const transaction = t.mock.method(prisma, "$transaction", async (callback: (tx: typeof db) => unknown) => callback(db));
  assert.equal(prisma.$transaction, transaction);
  const edit = { id: "request-a", action: "update", status: "reviewing", note: "notes" } as const;
  await assert.rejects(updatePartnerRequest(partner, edit), { status: 409 });
  assert.equal(writes.length, 0);
  await updatePartnerRequest(partner, { ...edit, status: "new" });
  await updatePartnerRequest(partner, { id: edit.id, action: "report_spam" });
  assert.equal(writes.length, 2);
  available = false;
  await updatePartnerRequest(partner, edit);
  assert.equal(writes.length, 3);
});
