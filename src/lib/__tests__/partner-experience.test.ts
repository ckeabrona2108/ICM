import assert from "node:assert/strict";
import test from "node:test";
import {
  experienceDraft,
  setupPath,
  surveySchema,
} from "../partner-experience";
test("steps match studio, beatmaker and distribution independently", () => {
  assert.equal(setupPath(["Битмейкер"], {}).includes(8), false);
  assert.equal(setupPath(["Студия звукозаписи"], {}).includes(8), true);
  assert.equal(
    setupPath(["Битмейкер"], { releaseMode: "clients" }).includes(11),
    true,
  );
  assert.equal(setupPath(["Музыкальный лейбл"], {}).includes(11), true);
});
test("read-only screens are not part of the path", () => {
  for (const step of [7, 12, 13]) assert.equal(setupPath(["Студия звукозаписи"], {}).includes(step), false);
  assert.deepEqual(setupPath(["Битмейкер"], {}).slice(-3), [4, 6, 14]);
});
test("survey cannot hold secrets, entitlement or public settings", () => {
  for (const key of ["token", "threshold", "isAdmin", "logoUrl"])
    assert.equal(surveySchema.safeParse({ [key]: "x" }).success, false);
  assert.equal(
    experienceDraft.safeParse({ partnerId: "other" }).success,
    false,
  );
});
