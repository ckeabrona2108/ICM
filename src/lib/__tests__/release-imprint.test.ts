import assert from "node:assert/strict";
import test from "node:test";

import type { PrismaClient } from "@prisma/client";
import { approveReleaseByAdmin } from "@/lib/admin-release-service";
import type { LegacyDb } from "@/lib/legacy/db";
import { DEFAULT_IMPRINT, type ImprintRow } from "@/lib/imprint-policy";
import { IMPRINT_DENIED, resolveReleaseImprint } from "@/lib/release-imprint";

test("ordinary distribution never requires an entitlement lookup", async () => {
  for (const label of [undefined, null, "", "  ", DEFAULT_IMPRINT]) {
    assert.equal(await resolveReleaseImprint("artist", { label }, {} as LegacyDb), DEFAULT_IMPRINT);
  }
});

test("draft JSON cannot smuggle an imprint via other keys or non-string values", async () => {
  for (const payload of [
    { label: ["Northline"] }, { label: { name: "Northline" } },
    { label: DEFAULT_IMPRINT, imprint: "Northline" }, { labelName: "Northline" }, { label_name: "Northline" }
  ]) {
    assert.equal(await resolveReleaseImprint("artist", payload, {} as LegacyDb), null);
  }
});

test("the owner needs both a current grant and an approved exact name on every write", async () => {
  const row: ImprintRow = { name: "Northline Records", active: true, status: "PENDING", reason: null, revision: 1, basis: "test" };
  let reserved = false;
  const db = {
    $queryRaw: async (_sql: TemplateStringsArray, id: string) => id === "artist" ? [row] : [],
    label_commission_rates: { findFirst: async () => reserved ? { id: 1 } : null }
  } as unknown as LegacyDb;
  const draft = { label: " Northline Records ", active: true, status: "APPROVED" };
  assert.equal(await resolveReleaseImprint("artist", draft, db), null);
  row.status = "APPROVED";
  assert.equal(await resolveReleaseImprint("artist", draft, db), row.name);
  assert.equal(await resolveReleaseImprint("other", draft, db), null);
  assert.equal(await resolveReleaseImprint("artist", { label: "Northline" }, db), null);
  reserved = true;
  assert.equal(await resolveReleaseImprint("artist", draft, db), null);
  reserved = false;
  row.active = false;
  assert.equal(await resolveReleaseImprint("artist", draft, db), null);
  row.active = true;
  row.status = "SUSPENDED";
  assert.equal(await resolveReleaseImprint("artist", draft, db), null);
});

test("moderation rechecks the owner after suspension and before merging a copy", async () => {
  const prisma = {
    release: {
      findUnique: async () => ({
        userId: "artist",
        status: "moderating",
        confirmed: true,
        labelName: "Northline",
        roles: { lifecycleState: "moderation", submissionData: { label: "Northline" } }
      })
    },
    $queryRaw: async (_sql: TemplateStringsArray, id: string) => {
      assert.equal(id, "artist");
      return [{ active: true, status: "SUSPENDED", name: "Northline" }];
    }
  } as unknown as PrismaClient;
  assert.deepEqual(await approveReleaseByAdmin({ prisma, adminId: "admin", releaseId: "copy", upc: "123456789012" }), {
    releaseId: "copy", error: IMPRINT_DENIED
  });
});

test("an edit keeps the label of the published release unless the artist's own imprint was suspended", async () => {
  const row: ImprintRow = { name: "LORO22", active: true, status: "SUSPENDED", reason: null, revision: 1, basis: "test" };
  let rows: ImprintRow[] = [];
  const db = {
    $queryRaw: async () => rows,
    label_commission_rates: { findFirst: async () => ({ id: 1 }) }
  } as unknown as LegacyDb;
  // A label set by an admin (even a reserved one) stays on the edited copy.
  assert.equal(await resolveReleaseImprint("artist", { label: "LORO22" }, db, "LORO22"), "LORO22");
  // It does not open any other label, and is not a label for new releases.
  assert.equal(await resolveReleaseImprint("artist", { label: "Other" }, db, "LORO22"), null);
  assert.equal(await resolveReleaseImprint("artist", { label: "LORO22" }, db), null);
  // The artist's own imprint of that name, suspended since: the edit must pick another label.
  rows = [row];
  assert.equal(await resolveReleaseImprint("artist", { label: "LORO22" }, db, "LORO22"), null);
});
