import assert from "node:assert/strict";
import test from "node:test";

import { analyticsCountryKey, analyticsCountryVariants, mergeAnalyticsCountries } from "@/lib/analytics-country";

test("a country is found by its code and by the name from the report", () => {
  for (const value of ["RU", "ru", "Россия", "РОССИЯ"]) {
    const variants = analyticsCountryVariants(value) ?? [];
    assert.ok(variants.includes("RU") && variants.includes("РОССИЯ"), value);
  }
  assert.equal(analyticsCountryVariants(" "), null);
});

test("every country name of the platform export has a code", () => {
  const names = "Россия,Беларусь,Казахстан,Узбекистан,Украина,Киргизия,Германия,Республика Молдова,Армения,США,Чешская Республика,Туркмения,Объединенные Арабские Эмираты,Великобритания,Мексика,Турция";
  for (const name of names.split(",")) assert.match(analyticsCountryKey(name.toUpperCase()), /^[A-Z]{2}$/u, name);
});

test("one country under two names becomes one row", () => {
  const rows = mergeAnalyticsCountries([
    { country: "BY", streams: 9, pay_streams: 1 },
    { country: "РОССИЯ", streams: 5, pay_streams: 2 },
    { country: "RU", streams: 6, pay_streams: 3 }
  ]);
  assert.deepEqual(rows, [{ country: "RU", streams: 11, pay_streams: 5 }, { country: "BY", streams: 9, pay_streams: 1 }]);
});
