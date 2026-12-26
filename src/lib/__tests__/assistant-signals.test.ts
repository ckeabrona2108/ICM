import assert from "node:assert/strict";
import test from "node:test";

import { buildAssistantSignals } from "@/lib/assistant-signals";

const now = new Date("2026-12-26T12:00:00Z");
const release = (id: string, status = "approved", startsAt: Date | null = new Date("2026-03-01")) => ({ id, title: id.toUpperCase(), status, startsAt, note: null });

test("a growing release is named with the real numbers", () => {
  const signals = buildAssistantSignals({ now, placements: [], releases: [release("a"), release("b")], streams: [{ releaseId: "a", current: 300, previous: 200 }, { releaseId: "b", current: 40, previous: 1 }] });
  assert.deepEqual(signals.map((item) => item.kind), ["growth"]);
  assert.match(signals[0].title, /«A» растёт: \+50%/u);
});

test("no growth is invented: a falling or a new release is only the leader", () => {
  const signals = buildAssistantSignals({ now, placements: [], releases: [release("a")], streams: [{ releaseId: "a", current: 300, previous: 0 }] });
  assert.deepEqual(signals.map((item) => item.kind), ["leader"]);
  assert.deepEqual(buildAssistantSignals({ now, placements: [], releases: [release("a")], streams: [{ releaseId: "a", current: 5, previous: 9 }] }), []);
});

test("changes come first, then playlists and charts, then what comes out soon", () => {
  const signals = buildAssistantSignals({
    now, streams: [],
    releases: [release("soon", "approved", new Date("2026-12-31T00:00:00Z")), release("late", "approved", new Date("2027-06-01")), release("fix", "changes_required")],
    placements: [{ id: "1", releaseId: "soon", trackTitle: "Трек", playlistName: "Чарт России", platform: "YANDEX", position: "12" }]
  });
  assert.deepEqual(signals.map((item) => item.kind), ["changes", "playlist", "upcoming"]);
  assert.match(signals[1].title, /в чарте/u);
  assert.match(signals[1].text, /Яндекс Музыке, 12 место/u);
  assert.match(signals[2].title, /через 5 дней/u);
});
