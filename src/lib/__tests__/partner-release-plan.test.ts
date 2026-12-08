import assert from "node:assert/strict";
import test from "node:test";

import { buildWeeklyDigestEmail, mondayOf, planReminderStage } from "../partner-digest";
import { monthDays, planDeadline, queueLine, rankModerationQueue } from "../partner-release-plan";

const msk = (iso: string) => new Date(`${iso}+03:00`);

test("the last day to send leaves two working days of moderation inside the month", () => {
  // December 2026: the 31st is a Thursday, so a release sent on Wednesday the 30th before 18:00 still makes it.
  const deadline = planDeadline("2026-12", msk("2026-12-08T12:00:00"));
  assert.equal(deadline.sendBy, "2026-12-30");
  assert.equal(deadline.workingDaysLeft, 17);
  assert.equal(deadline.passed, false);
  // Evening of the last day: nothing left.
  assert.equal(planDeadline("2026-12", msk("2026-12-30T19:00:00")).passed, true);
  // January 2027 ends on a Sunday: the last working day is Friday the 29th, send by Thursday the 28th.
  assert.equal(planDeadline("2027-01", msk("2027-01-10T12:00:00")).sendBy, "2027-01-28");
});

test("partners lead the moderation queue, then everyone by the time they came in", () => {
  const now = msk("2026-12-08T10:00:00");
  const places = rankModerationQueue(
    [
      { id: "a", queuedAt: msk("2026-12-07T09:00:00"), partner: false },
      { id: "b", queuedAt: msk("2026-12-07T15:00:00"), partner: true },
      { id: "c", queuedAt: msk("2026-12-04T11:00:00"), partner: true }
    ],
    now
  );
  assert.equal(places.get("c")?.position, 1);
  assert.equal(places.get("b")?.position, 2);
  assert.equal(places.get("a")?.position, 3);
  // Sent on Friday the 4th: the answer was due by Monday the 7th — it runs late now.
  assert.equal(places.get("c")?.late, true);
  assert.equal(places.get("b")?.expectedBy, "2026-12-08");
  assert.equal(queueLine(places.get("b")!, now), "2-й в очереди · ответ ожидается сегодня до 18:00");
});

test("calendar days say whether a new release still makes it", () => {
  const days = monthDays("2026-12", msk("2026-12-08T12:00:00"));
  assert.equal(days.length, 31);
  assert.equal(days[7].fit, null); // today
  assert.equal(days[8].fit, "tight"); // the 9th: only today is left for moderation
  assert.equal(days[9].fit, "ok"); // the 10th: today and the 9th
  assert.equal(days[12].dayOff, true); // Sunday the 13th
  assert.equal(days[19].fit, "ok");
});

test("plan reminders: mid-month, then the last working days", () => {
  assert.equal(planReminderStage({ dayOfMonth: 10, stillNeeded: 2, workingDaysLeft: 12, passed: false }), null);
  assert.equal(planReminderStage({ dayOfMonth: 16, stillNeeded: 2, workingDaysLeft: 9, passed: false }), "mid");
  assert.equal(planReminderStage({ dayOfMonth: 26, stillNeeded: 1, workingDaysLeft: 3, passed: false }), "last");
  assert.equal(planReminderStage({ dayOfMonth: 26, stillNeeded: 0, workingDaysLeft: 3, passed: false }), null);
  assert.equal(planReminderStage({ dayOfMonth: 31, stillNeeded: 2, workingDaysLeft: 0, passed: true }), null);
});

test("weekly digest: Monday of the week and a letter with the numbers", () => {
  assert.equal(mondayOf(msk("2026-12-13T23:00:00")), "2026-12-07");
  assert.equal(mondayOf(msk("2026-12-14T00:30:00")), "2026-12-14");
  const letter = buildWeeklyDigestEmail(
    {
      brandName: "Night Shift",
      accent: "#7b3df5",
      host: "nightshift.icecreammusic.net",
      weekStart: "2026-12-07",
      weekEnd: "2026-12-13",
      released: [{ title: "Лёд", artist: "MC Вася" }],
      accepted: [{ title: "Снег", artist: "Петя" }],
      returned: [],
      sent: 3,
      streams: 12500,
      streamsChangePercent: 18.4,
      drafts: 12,
      plan: { month: "2026-12", accepted: 2, minimum: 5, onModeration: 1, paused: false, sendBy: "2026-12-30", passed: false },
      upcoming: []
    },
    msk("2026-12-14T10:00:00")
  );
  assert.equal(letter.subject, "Night Shift: неделя 7 декабря — 13 декабря");
  assert.match(letter.text, /Прослушивания: 12\s500 \(\+18% к прошлой неделе\)/u);
  assert.match(letter.text, /План на декабрь: принято 2 из 5, на модерации 1/u);
  assert.match(letter.html, /MC Вася — Лёд/u);
  assert.match(letter.text, /В черновиках: 12/u);
  assert.match(letter.html, />12<\/div>.*релизов в черновиках/su);
  assert.doesNotMatch(letter.html, /начислено/iu);
});
