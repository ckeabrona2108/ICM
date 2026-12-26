import assert from "node:assert/strict";
import test from "node:test";

import {
  LUCKY_WHEEL_LADDER,
  luckyWheelEnded,
  luckyWheelGiftReminder,
  luckyWheelPending,
  luckyWheelPendingText,
  type LuckyWheelGift
} from "@/lib/lucky-wheel-shared";

const settings = { endsOn: "2026-12-25", prizesExpireOn: "2027-01-31" };

function gift(patch: Partial<LuckyWheelGift>): LuckyWheelGift {
  return {
    id: "1", source: "spin", kind: "month", prize: "pro_month", label: "PRO на месяц", tokens: 0,
    code: null, codeUsed: false, doneAt: null, createdAt: "2026-12-20T10:00:00.000Z", ...patch
  };
}

const locked = LUCKY_WHEEL_LADDER.map((step) => ({ ...step, state: "locked" as const }));

test("the campaign is over the day after its last day", () => {
  assert.equal(luckyWheelEnded({ today: "2026-12-25", endsOn: "2026-12-25" }), false);
  assert.equal(luckyWheelEnded({ today: "2026-12-26", endsOn: "2026-12-25" }), true);
});

test("only gifts that still need the artist are pending", () => {
  const gifts = [
    gift({ id: "month" }),
    gift({ id: "month-on", doneAt: "2026-12-21T10:00:00.000Z" }),
    gift({ id: "code", kind: "code", label: "Бесплатный релиз", code: "NY1" }),
    gift({ id: "code-used", kind: "code", label: "Бесплатный релиз", code: "NY2", codeUsed: true }),
    gift({ id: "tokens", kind: "tokens", label: "30 AI-токенов", tokens: 30 }),
    gift({ id: "cartoon", kind: "manual", label: "Мультик" }),
    gift({ id: "freeze", kind: "freeze", label: "Заморозка" })
  ];
  const ladder = locked.map((step) => (step.days === 5 ? { ...step, state: "ready" as const } : step));
  const pending = luckyWheelPending({ today: "2027-01-31", prizesExpireOn: settings.prizesExpireOn, gifts, ladder });
  assert.deepEqual(pending.map((item) => item.id), ["claim:5", "month", "code"]);
  assert.equal(luckyWheelPendingText(pending), "Бесплатный релиз ×2, PRO на месяц");
  assert.deepEqual(luckyWheelPending({ today: "2027-02-01", prizesExpireOn: settings.prizesExpireOn, gifts, ladder }), []);
});

test("two reminders: right after the campaign and a week before the gifts expire", () => {
  assert.equal(luckyWheelGiftReminder(settings, "2026-12-25"), null);
  assert.deepEqual(luckyWheelGiftReminder(settings, "2026-12-26"), { stage: "ended", since: "2026-12-26" });
  assert.deepEqual(luckyWheelGiftReminder(settings, "2027-01-23"), { stage: "ended", since: "2026-12-26" });
  assert.deepEqual(luckyWheelGiftReminder(settings, "2027-01-24"), { stage: "last_call", since: "2027-01-24" });
  assert.deepEqual(luckyWheelGiftReminder(settings, "2027-01-31"), { stage: "last_call", since: "2027-01-24" });
  assert.equal(luckyWheelGiftReminder(settings, "2027-02-01"), null);
});
