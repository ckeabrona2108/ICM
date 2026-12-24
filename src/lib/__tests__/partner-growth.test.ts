import assert from "node:assert/strict";
import test from "node:test";

import { computeArtistGrowth } from "@/lib/partner-cabinet";

const artist = (name: string, week: number, prevWeek: number) => ({ name, coverUrl: null, week, prevWeek });

test("who is growing: ordered by streams won, tiny numbers and flat artists left out", () => {
  const { rising, falling } = computeArtistGrowth([
    artist("Хит", 12000, 8000), // +4000, +50%
    artist("Малыш", 30, 3), // +27, +900% — real but small
    artist("Новый", 500, 0), // new on the platforms
    artist("Ровный", 1000, 980), // +2% — not growth
    artist("Шум", 12, 2), // under the floor
    artist("Спад", 2000, 5000), // −3000, −60%
    artist("Чуть вниз", 900, 1000) // −10% — not a fall
  ]);
  assert.deepEqual(rising.map((row) => [row.name, row.changePercent]), [["Хит", 50], ["Новый", null], ["Малыш", 900]]);
  assert.deepEqual(falling.map((row) => [row.name, row.changePercent]), [["Спад", -60]]);
});
