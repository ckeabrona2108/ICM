import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { refuseOtherAccount } from "@/lib/account-guard";
import { ACCOUNT_HEADER, resolveAccountSwitch } from "@/lib/account-guard-shared";

const request = (account?: string) =>
  new Request("http://localhost/api/releases/draft", { method: "POST", headers: account ? { [ACCOUNT_HEADER]: account } : {} });

test("a form opened for another account is refused, its own and a header-less one are not", () => {
  assert.equal(refuseOtherAccount(request("artist-a"), "artist-b")?.status, 409);
  assert.equal(refuseOtherAccount(request("artist-a"), "artist-a"), null);
  assert.equal(refuseOtherAccount(request(), "artist-a"), null);
});

test("an open page leaves when somebody else is signed in or nobody is", () => {
  assert.equal(resolveAccountSwitch("a", "a"), null);
  assert.equal(resolveAccountSwitch("a", "b"), "/dashboard");
  assert.equal(resolveAccountSwitch("a", null), "/login");
});

test("answers with the same address for every account are not kept by the browser", () => {
  for (const name of ["releases/counts", "releases/covers", "admin/counts"]) {
    const source = readFileSync(`src/app/api/${name}/route.ts`, "utf8");
    assert.match(source, /private, no-store/u, name);
    assert.doesNotMatch(source, /max-age/u, name);
  }
});
