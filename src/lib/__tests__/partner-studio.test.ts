import assert from "node:assert/strict";
import test from "node:test";

import {
  moscowClock,
  moscowDateTime,
  normalizeBooking,
  normalizeStudioSettings,
  PartnerStudioError,
  planStudioSlots,
  planStudioSlotsForDates,
  repeatDates,
  studioContactLinks,
  studioSlotPrice,
  windowStartTimes
} from "../partner-studio";

const now = new Date("2026-12-08T10:00:00Z"); // 13:00 in Moscow

test("Moscow date and time become the right UTC moment", () => {
  assert.equal(moscowDateTime("2026-12-20", "15:30")?.toISOString(), "2026-12-20T12:30:00.000Z");
  assert.equal(moscowDateTime("2026-02-31", "10:00"), null);
  assert.equal(moscowDateTime("2026-12-20", "25:00"), null);
  assert.equal(moscowClock(new Date("2026-12-20T12:30:00Z")), "15:30");
});

test("several start times open several slots of one length", () => {
  const slots = planStudioSlots({ date: "2026-12-20", times: "18:00, 12:00 15:00", minutes: 120, now });
  assert.deepEqual(slots.map((slot) => moscowClock(slot.startsAt)), ["12:00", "15:00", "18:00"]);
  assert.equal(moscowClock(slots[0].endsAt), "14:00");
});

test("past, overlapping and malformed times are refused", () => {
  assert.throws(() => planStudioSlots({ date: "2026-12-08", times: "12:00", minutes: 60, now }), PartnerStudioError);
  assert.throws(() => planStudioSlots({ date: "2026-12-20", times: "12:00, 13:00", minutes: 120, now }), /пересекаются/u);
  assert.throws(() => planStudioSlots({ date: "2026-12-20", times: "полдень", minutes: 60, now }), PartnerStudioError);
  assert.throws(() => planStudioSlots({ date: "2026-12-20", times: "12:00", minutes: 10, now }), PartnerStudioError);
  assert.throws(() => planStudioSlots({ date: "2027-08-01", times: "12:00", minutes: 60, now }), PartnerStudioError);
});

test("a booking needs a slot, a name and a contact", () => {
  const slotId = "0b7f3f4e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";
  assert.deepEqual(normalizeBooking({ slotId, name: " Вася ", contact: "@vasya", comment: "" }), {
    slotId,
    artist: null,
    name: "Вася",
    contact: "@vasya",
    comment: null,
    services: []
  });
  const full = normalizeBooking(
    { slotId, artist: "MC Вася", name: "Вася", channel: "Telegram", contact: "@vasya", services: ["Сведение", "Чужая услуга"] },
    ["Сведение", "Мастеринг"]
  );
  assert.equal(full.contact, "Telegram: @vasya");
  assert.equal(full.artist, "MC Вася");
  assert.deepEqual(full.services, ["Сведение"]);
  assert.throws(() => normalizeBooking({ slotId: "x", name: "Вася", contact: "@vasya" }), PartnerStudioError);
  assert.throws(() => normalizeBooking({ slotId, name: "В", contact: "@vasya" }), PartnerStudioError);
  assert.throws(() => normalizeBooking({ slotId, name: "Вася", contact: "1" }), PartnerStudioError);
});

test("a booking keeps every contact the visitor left", () => {
  const slotId = "0b7f3f4e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";
  const booking = normalizeBooking({
    slotId,
    name: "Вася",
    contacts: { telegram: " @vasya ", vk: "vk.com/vasya", phone: "+7 (900) 000-00-00" }
  });
  assert.equal(booking.contact, "Telegram: @vasya · ВКонтакте: vk.com/vasya · Телефон: +7 (900) 000-00-00");
  assert.equal(normalizeBooking({ slotId, name: "Вася", contacts: { vk: "id123" } }).contact, "ВКонтакте: id123");
  assert.throws(() => normalizeBooking({ slotId, name: "Вася", contacts: {} }), PartnerStudioError);
  assert.throws(() => normalizeBooking({ slotId, name: "Вася", contacts: { phone: "123" } }), PartnerStudioError);
});

test("studio settings fall back to safe defaults", () => {
  const settings = normalizeStudioSettings({ enabled: true, title: "  Студия  ", slotMinutes: 5 });
  assert.equal(settings.enabled, true);
  assert.equal(settings.title, "Студия");
  assert.equal(settings.slotMinutes, 120);
  assert.equal(normalizeStudioSettings(null).enabled, false);
});

test("windows in a row with a break, cut at midnight", () => {
  assert.deepEqual(windowStartTimes({ start: "12:00", count: 3, minutes: 120, gapMinutes: 30 }), ["12:00", "14:30", "17:00"]);
  assert.deepEqual(windowStartTimes({ start: "22:00", count: 3, minutes: 60, gapMinutes: 0 }), ["22:00", "23:00"]);
  assert.deepEqual(windowStartTimes({ start: "ночь", count: 3, minutes: 60, gapMinutes: 0 }), []);
});

test("repeat by weekday picks the right days and opens them all", () => {
  // 2026-12-14 is a Monday.
  assert.deepEqual(repeatDates({ from: "2026-12-14", weekdays: [1, 3], weeks: 2 }), ["2026-12-14", "2026-12-16", "2026-12-21", "2026-12-23"]);
  const slots = planStudioSlotsForDates({ dates: ["2026-12-21", "2026-12-14", "2026-12-14"], times: "12:00, 15:00", minutes: 120, now });
  assert.equal(slots.length, 4);
  assert.throws(() => planStudioSlotsForDates({ dates: [], times: "12:00", minutes: 60, now }), PartnerStudioError);
});

test("window price uses the biggest discount the window reaches", () => {
  const settings = {
    pricePerHour: 1500,
    discounts: [
      { id: "a", title: "От 3 часов", percent: 10, minHours: 3 },
      { id: "b", title: "От 6 часов", percent: 20, minHours: 6 },
      { id: "c", title: "Первая запись", percent: 50, minHours: 0 }
    ]
  };
  assert.deepEqual(studioSlotPrice(settings, 120), { full: 3000, total: 3000, discount: null });
  assert.equal(studioSlotPrice(settings, 180)?.total, 4050);
  assert.equal(studioSlotPrice(settings, 360)?.discount?.id, "b");
  assert.equal(studioSlotPrice({ pricePerHour: 0, discounts: [] }, 120), null);
});

test("studio links: only http(s) pass, contacts become tappable links", () => {
  const settings = normalizeStudioSettings({
    mapUrl: "javascript:alert(1)",
    coverUrl: "yandex.ru/maps/1",
    contacts: { telegram: "@studio", whatsapp: "+7 (900) 000-00-00", phone: "12", email: "a@b.ru", website: "studio.ru" },
    discounts: [{ title: "Ок", percent: 15, minHours: 3 }, { title: "", percent: 10 }, { title: "Ноль", percent: 0 }]
  });
  assert.equal(settings.mapUrl, "");
  assert.equal(settings.coverUrl, "https://yandex.ru/maps/1");
  assert.equal(settings.discounts.length, 1);
  const links = studioContactLinks(settings.contacts);
  assert.deepEqual(
    links.map((link) => link.href),
    ["https://t.me/studio", "https://wa.me/79000000000", "mailto:a@b.ru", "https://studio.ru/"]
  );
  assert.equal(normalizeStudioSettings({ price: "1500 ₽ / час" }).priceNote, "1500 ₽ / час");
});
