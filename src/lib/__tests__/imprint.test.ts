import { test } from "node:test";
import assert from "node:assert/strict";
import { approvedImprint, userImprintCommand, adminImprintCommand, transitionImprint, type ImprintRow } from "../imprint-policy";
import { canUseImprint } from "../imprint";

const userId = "aa313e03-11aa-449c-b2b1-ef5ac45e23b4";
const initial: ImprintRow = { name: null, active: true, revision: 1, status: "UNSET", reason: null, basis: "A121" };
const submit = { action: "submit", revision: 1, rights: true, name: "Northline Records" } as const;
const approve = { action: "approve", revision: 2, userId, reason: "OK" } as const;

test("Custom Imprint refuses foreign user fields, spoofed approvals, unconfirmed rights and prohibited names", () => {
  for (const extra of [{userId}, {status:"APPROVED"}, {rights:false}, {action:"grant"}]) {
    assert.equal(userImprintCommand.safeParse({...submit, ...extra}).success, false);
  }
  for (const name of ["<script>", "Sony Music", "S.O.N.Y.", "ＷＡＲＮＥＲ", "A\u202eB", "http://x.io", "ICECREAMMUSIC", "x".repeat(81)]) {
    assert.equal(userImprintCommand.safeParse({...submit, name}).success, false);
  }
  assert.equal(adminImprintCommand.safeParse({...approve,reason:" "}).success, false);
  assert.equal(adminImprintCommand.safeParse({action:"threshold",threshold:0}).success, false);
});

test("only exact approved active name can be used, resetting never circumvents suspension or revocation", async () => {
  assert.equal(await canUseImprint(userId,"ICECREAMMUSIC"),true);
  const pending = transitionImprint(initial,userImprintCommand.parse(submit));
  assert.equal(approvedImprint(pending),null);
  const approved = transitionImprint(pending,approve);
  assert.equal(approvedImprint(approved),submit.name);
  assert.throws(() => transitionImprint(approved,approve));
  const suspended = transitionImprint(approved,{...approve,action:"suspend",revision:3});
  const revoked = transitionImprint(approved,{...approve,action:"revoke",revision:3});
  for (const row of [suspended,revoked]) {
    assert.equal(approvedImprint(row),null);
    assert.throws(() => transitionImprint(row,{action:"reset",revision:4}));
    assert.throws(() => transitionImprint(row,{...submit,revision:4}));
  }
  const reset = transitionImprint(approved,{action:"reset",revision:3});
  assert.equal(reset.name,null);
  assert.equal(reset.active,true);
  assert.equal(approvedImprint(transitionImprint(approved,{...submit,revision:3,name:"New Label"})),null);
});
