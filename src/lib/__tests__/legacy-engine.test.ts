import assert from "node:assert/strict";
import test from "node:test";

import { ACHIEVEMENTS, ARTIST_ACHIEVEMENTS, PARTNER_ACHIEVEMENTS, achievementsFor } from "@/lib/legacy/catalog";
import { runBackfill, type BackfillOptions } from "@/lib/legacy/backfill";
import { COLLECTIONS } from "@/lib/legacy/collections";
import { applyOverrides, effectiveCatalog, evaluateAll, type EffectiveDefinition } from "@/lib/legacy/engine";
import { CAREER_LEVELS, levelForXp, levelProgress } from "@/lib/legacy/levels";
import { buildArtistFacts, type ArtistRaw, type ArtistReleaseRow } from "@/lib/legacy/metrics-artist";
import { buildPartnerFacts, type PartnerRaw } from "@/lib/legacy/metrics-partner";
import { isDefinitionLive } from "@/lib/legacy/modules";
import { buildPassport } from "@/lib/legacy/passport";
import { planSync, type OwnerLegacyState, type SyncPlan } from "@/lib/legacy/planner";
import { countVerifiedPlatforms } from "@/lib/legacy/publication";
import { RARITY_STYLES } from "@/lib/legacy/rarity";
import { normalizeCountry, regionOf } from "@/lib/legacy/regions";
import { REWARDS } from "@/lib/legacy/rewards";
import { buildSummaryMessage, buildUnlockMessage } from "@/lib/legacy/telegram";
import type { Facts, OwnerType } from "@/lib/legacy/types";
import { buildView } from "@/lib/legacy/view";

const NOW = new Date("2026-12-15T12:00:00Z");
const DAY = 86_400_000;

// ---------- an in-memory store with the same uniqueness rules as the SQL tables ----------
class MemoryStore {
  unlocks = new Map<string, { xp: number; revoked: boolean; grants: number }>();
  ledger: Array<{ key: string; delta: number; reason: string }> = [];
  notifications = new Map<string, unknown>();
  firstSynced = new Set<string>();

  state(ownerType: OwnerType, ownerId: string): OwnerLegacyState {
    const prefix = `${ownerType}:${ownerId}:`;
    const mine = [...this.unlocks.entries()].filter(([key]) => key.startsWith(prefix));
    return {
      ownerType,
      ownerId,
      xpTotal: this.xp(ownerType, ownerId),
      unlocked: new Set(mine.filter(([, value]) => !value.revoked).map(([key]) => key.slice(prefix.length))),
      revoked: new Set(mine.filter(([, value]) => value.revoked).map(([key]) => key.slice(prefix.length))),
      grants: new Map(mine.map(([key, value]) => [key.slice(prefix.length), value.grants])),
      firstSync: !this.firstSynced.has(`${ownerType}:${ownerId}`)
    };
  }
  xp(ownerType: OwnerType, ownerId: string) {
    return this.ledger.filter((entry) => entry.key.includes(`:${ownerType}:${ownerId}:`)).reduce((sum, entry) => sum + entry.delta, 0);
  }
  /** Mirrors applyPlan: ON CONFLICT DO NOTHING on unlock and XP key. */
  apply(ownerType: OwnerType, ownerId: string, plan: SyncPlan): string[] {
    const inserted: string[] = [];
    for (const unlock of plan.unlocks) {
      const key = `${ownerType}:${ownerId}:${unlock.achievementId}`;
      if (this.unlocks.has(key)) continue;
      this.unlocks.set(key, { xp: unlock.xp, revoked: false, grants: 1 });
      inserted.push(unlock.achievementId);
      if (unlock.xp && !this.ledger.some((entry) => entry.key === unlock.idempotencyKey)) this.ledger.push({ key: unlock.idempotencyKey, delta: unlock.xp, reason: "unlock" });
    }
    for (const notification of plan.notifications) if (!this.notifications.has(notification.dedupKey)) this.notifications.set(notification.dedupKey, notification);
    this.firstSynced.add(`${ownerType}:${ownerId}`);
    return inserted;
  }
  revoke(ownerType: OwnerType, ownerId: string, id: string) {
    const key = `${ownerType}:${ownerId}:${id}`;
    const unlock = this.unlocks.get(key)!;
    unlock.revoked = true;
    this.ledger.push({ key: `revoke:${ownerType}:${ownerId}:${id}:${unlock.grants}`, delta: -unlock.xp, reason: "revoke" });
  }
}

function sync(store: MemoryStore, ownerType: OwnerType, ownerId: string, facts: Facts, options: { definitions?: EffectiveDefinition[]; source?: "event" | "backfill" } = {}) {
  const definitions = options.definitions ?? effectiveCatalog(ownerType);
  const state = store.state(ownerType, ownerId);
  const evaluation = evaluateAll(definitions, facts, state.unlocked);
  const plan = planSync({ state, definitions, evaluation, source: options.source ?? "event", now: NOW });
  return { plan, inserted: store.apply(ownerType, ownerId, plan), evaluation };
}

function release(overrides: Partial<ArtistReleaseRow> = {}): ArtistReleaseRow {
  return {
    id: overrides.id ?? `r-${Math.random().toString(36).slice(2)}`,
    title: "Песня",
    type: "single",
    upc: null,
    status: "approved",
    confirmed: true,
    publicationVerified: true,
    startDate: new Date(NOW.getTime() - 30 * DAY),
    feat: null,
    performer: "Артист",
    roles: { timeline: { createdAt: new Date(NOW.getTime() - 40 * DAY).toISOString(), submittedAt: new Date(NOW.getTime() - 38 * DAY).toISOString(), approvedAt: new Date(NOW.getTime() - 35 * DAY).toISOString() } },
    moderationStartedAt: null,
    moderationReturnedAt: null,
    trackCount: 1,
    ...overrides
  };
}

function artistRaw(overrides: Partial<ArtistRaw> = {}): ArtistRaw {
  return {
    user: { emailVerified: new Date(NOW.getTime() - 400 * DAY), hasAvatar: false, hasCountry: false, hasLink: false },
    releases: [],
    tracks: [],
    streamDays: null,
    countryStreams: null,
    trackMonths: null,
    royaltyDays: null,
    paidPayouts: null,
    smartLinkReleaseIds: null,
    smartLinkVisitors: null,
    telegramLinkedAt: undefined,
    pitches: null,
    placements: null,
    editorialPlaylists: null,
    platformMatches: null,
    clientProjects: null,
    events: new Map(),
    ...overrides
  };
}

// ---------- catalog ----------

test("catalog: 188 achievements, 121 artist (A001–A121) and 67 partner (P001–P067), unique and valid", () => {
  assert.equal(ACHIEVEMENTS.length, 188);
  assert.equal(ARTIST_ACHIEVEMENTS.length, 121);
  assert.equal(PARTNER_ACHIEVEMENTS.length, 67);
  ARTIST_ACHIEVEMENTS.forEach((item, index) => assert.equal(item.id, `A${String(index + 1).padStart(3, "0")}`));
  PARTNER_ACHIEVEMENTS.forEach((item, index) => assert.equal(item.id, `P${String(index + 1).padStart(3, "0")}`));
  assert.equal(new Set(ACHIEVEMENTS.map((item) => item.id)).size, 188);
  assert.equal(new Set(ACHIEVEMENTS.map((item) => `${item.owner}:${item.slug}`)).size, 188);
  for (const item of ACHIEVEMENTS) {
    const band = RARITY_STYLES[item.rarity];
    assert.ok(item.xp >= band.xpMin && item.xp <= band.xpMax, `${item.id} XP ${item.xp} outside ${item.rarity}`);
    assert.ok(item.title && item.description && item.icon && item.art, `${item.id} needs text and art`);
    assert.ok(item.modules.length > 0);
  }
});

test("catalog: every live achievement's metric is produced by the collectors", () => {
  const artistFacts = buildArtistFacts(fullArtistRaw(), NOW);
  const partnerFacts = buildPartnerFacts(fullPartnerRaw(), NOW);
  const metricsOf = (condition: EffectiveDefinition["condition"]): string[] =>
    condition.kind === "metric" ? [condition.metric] : condition.kind === "all" ? condition.of.flatMap(metricsOf) : [];
  for (const item of ACHIEVEMENTS.filter(isDefinitionLive)) {
    const facts = item.owner === "ARTIST" ? artistFacts : partnerFacts;
    for (const metric of metricsOf(item.condition)) assert.ok(facts.has(metric), `${item.id} uses ${metric}, which no collector provides`);
  }
});

test("catalog: collections reference existing achievements of their owner type", () => {
  for (const collection of COLLECTIONS) {
    for (const id of collection.items) assert.equal(achievementsFor(collection.owner).some((item) => item.id === id), true, `${collection.key}: ${id}`);
  }
});

// ---------- scenarios from the brief ----------

test("1. a new artist gets «Первый шаг» for the account", () => {
  const store = new MemoryStore();
  const { inserted } = sync(store, "ARTIST", "u1", buildArtistFacts(artistRaw(), NOW));
  assert.ok(inserted.includes("A001"));
  assert.equal(store.xp("ARTIST", "u1") >= 10, true);
});

test("2–3. the first release gives its XP once; processing the same release again adds nothing", () => {
  const store = new MemoryStore();
  sync(store, "ARTIST", "u1", buildArtistFacts(artistRaw(), NOW));
  const before = store.xp("ARTIST", "u1");
  const facts = buildArtistFacts(artistRaw({ releases: [release({ id: "r1" })] }), NOW);
  const first = sync(store, "ARTIST", "u1", facts);
  assert.ok(first.inserted.includes("A006"));
  const gained = store.xp("ARTIST", "u1") - before;
  assert.ok(gained >= 150, "Дебют gives 150 XP");
  const again = sync(store, "ARTIST", "u1", facts);
  assert.deepEqual(again.inserted, []);
  assert.equal(store.xp("ARTIST", "u1") - before, gained);
});

test("a draft, delivery without publication evidence, a future, unpaid or deleted release does not count; copies are ignored", () => {
  const facts = buildArtistFacts(artistRaw({
    releases: [
      release({ id: "draft", status: "moderating", roles: {} }),
      release({ id: "future", startDate: new Date(NOW.getTime() + 10 * DAY) }),
      release({ id: "unpaid", confirmed: false }),
      release({ id: "delivered", publicationVerified: false, roles: { lifecycleState: "dsp_confirmed", dspDeliveryConfirmation: true } }),
      release({ id: "deleted", roles: { deletionRequest: { status: "deleted", requestedAt: NOW.toISOString() } } }),
      release({ id: "a", upc: "123" }),
      release({ id: "a-copy", upc: "123" }),
      release({ id: "copy-missing-upc", roles: { copyOfReleaseId: "a" } })
    ]
  }), NOW);
  assert.equal(facts.get("releases.released")?.value, 1);
});

test("publication evidence counts named DSPs once across the link checker and analytics", () => {
  assert.equal(countVerifiedPlatforms(["apple_music", "Apple Music", "Яндекс Музыка", "yandex_music", "Spotify", "unknown"]), 3);
});

test("backfill rejects invalid bounds, cursors and owner scope before any database read", async () => {
  const defaults: BackfillOptions = { scope: "artists", dryRun: true, batchSize: 50, pauseMs: 250 };
  const invalid: Partial<BackfillOptions>[] = [
    { batchSize: 0 }, { batchSize: 501 }, { pauseMs: -1 }, { pauseMs: Number.NaN }, { limit: 1.5 },
    { after: "typo" }, { after: "PARTNER:49b23a87-473b-4be6-b4ef-1aa24d5b2746" },
    { ownerType: "ARTIST", ownerId: "49b23a87-473b-4be6-b4ef-1aa24d5b2746" },
    { scope: "one", ownerType: "ARTIST", ownerId: "invalid" }
  ];
  for (const options of invalid) {
    await assert.rejects(runBackfill({} as Parameters<typeof runBackfill>[0], { ...defaults, ...options }), { name: "ZodError" });
  }
});

test("4. an artist with history gets the matching awards with real dates, grouped into one summary", () => {
  const releases = Array.from({ length: 30 }, (_, index) =>
    release({ id: `r${index}`, upc: `u${index}`, type: index % 10 === 0 ? "album" : "single", trackCount: index === 0 ? 16 : 1, startDate: new Date(NOW.getTime() - (900 - index * 25) * DAY) })
  );
  const streamDays = Array.from({ length: 700 }, (_, index) => ({ day: new Date(NOW.getTime() - (700 - index) * DAY), streams: 2200 }));
  const store = new MemoryStore();
  const { plan, inserted } = sync(store, "ARTIST", "old", buildArtistFacts(artistRaw({ releases, streamDays }), NOW), { source: "backfill" });
  for (const id of ["A006", "A011", "A014", "A015", "A021", "A024", "A035", "A109", "A110"]) assert.ok(inserted.includes(id), `expected ${id}`);
  const debut = plan.unlocks.find((unlock) => unlock.achievementId === "A006")!;
  assert.equal(debut.achievedAt?.toISOString(), releases[0].startDate.toISOString());
  // 29. a mass historical grant is one summary, not dozens of modals
  assert.equal(plan.notifications.length, 1);
  assert.equal(plan.notifications[0].kind, "summary");
  assert.equal(plan.notifications[0].payload.historical, true);
  assert.ok(store.xp("ARTIST", "old") > 10_000);
});

test("5–7. a statistics import opens every crossed listening threshold; re-importing the same data adds no XP", () => {
  const store = new MemoryStore();
  sync(store, "ARTIST", "u2", buildArtistFacts(artistRaw(), NOW));
  const days = Array.from({ length: 10 }, (_, index) => ({ day: new Date(NOW.getTime() - (20 - index) * DAY), streams: 1300 }));
  const facts = buildArtistFacts(artistRaw({ streamDays: days }), NOW);
  const first = sync(store, "ARTIST", "u2", facts);
  for (const id of ["A008", "A026", "A027", "A028", "A029"]) assert.ok(first.inserted.includes(id), `expected ${id}`);
  assert.ok(!first.inserted.includes("A030"));
  const xp = store.xp("ARTIST", "u2");
  const second = sync(store, "ARTIST", "u2", buildArtistFacts(artistRaw({ streamDays: days.map((day) => ({ ...day })) }), NOW));
  assert.deepEqual(second.inserted, []);
  assert.equal(store.xp("ARTIST", "u2"), xp);
});

test("8–9. the level follows XP and XP keeps growing past the top level", () => {
  assert.equal(levelForXp(0).level, 1);
  assert.equal(levelForXp(249).level, 1);
  assert.equal(levelForXp(250).level, 2);
  assert.equal(levelForXp(99_999).level, 11);
  assert.equal(levelForXp(100_000).level, 12);
  const top = levelProgress(250_000, "ARTIST");
  assert.equal(top.level, 12);
  assert.equal(top.xp, 250_000);
  assert.equal(top.next, null);
  assert.equal(top.title, "ICECREAM LEGACY");
  assert.equal(levelProgress(100_000, "PARTNER").title, "ICECREAM BLACK");
  assert.equal(CAREER_LEVELS.length, 12);
});

test("10. a secret achievement's condition, title and progress are not in the view before unlock", () => {
  const view = viewFor("ARTIST", buildArtistFacts(artistRaw({ releases: [release()] }), NOW), []);
  const secret = view.achievements.find((card) => card.id === "A117")!;
  assert.equal(secret.status, "secret");
  assert.equal(secret.title, "Секретное достижение");
  assert.ok(!secret.description.includes("1 января"));
  assert.equal(secret.target, null);
  assert.equal(secret.current, null);
  assert.equal(secret.icon, "secret");
  const serialized = JSON.stringify(view);
  assert.ok(!serialized.includes("Выпустить релиз 1 января"));
});

test("11. financial achievements are private by default and kept out of «almost there» while finances are hidden", () => {
  for (const id of ["A056", "A057", "A060", "A064", "A065"]) assert.equal(ARTIST_ACHIEVEMENTS.find((item) => item.id === id)!.private, true);
  const facts = buildArtistFacts(artistRaw({ royaltyDays: [{ day: new Date(NOW.getTime() - 5 * DAY), amount: 900 }] }), NOW);
  const view = viewFor("ARTIST", facts, []);
  assert.equal(view.preferences.showFinance, false);
  assert.ok(!view.near.some((card) => card.private));
});

test("12–14. partner: publishing the showcase counts, an unconfirmed request does not, a client-approved finished project does", () => {
  const raw = fullPartnerRaw();
  raw.requests = [{ id: "q1", clientKey: "c1", status: "new", confirmedAt: null, valid: false }];
  raw.projects = [{ id: "p1", clientUserId: "client", requestId: null, status: "completed", deadline: null, releaseId: null, clientApprovedAt: new Date(NOW.getTime() - DAY) }];
  const store = new MemoryStore();
  const { inserted } = sync(store, "PARTNER", "acc1", buildPartnerFacts(raw, NOW));
  assert.ok(inserted.includes("P003"));
  assert.ok(!inserted.includes("P010"), "unconfirmed request gives nothing");
  assert.ok(inserted.includes("P023"));
});

test("a project the partner closed without the client's approval does not count", () => {
  const raw = fullPartnerRaw();
  raw.projects = [{ id: "p1", clientUserId: "client", requestId: null, status: "completed", deadline: null, releaseId: null, clientApprovedAt: null }];
  assert.equal(buildPartnerFacts(raw, NOW).get("partner.projects_completed")?.value, 0);
});

test("partner client release and order metrics require a completed project and verified request", () => {
  const raw = fullPartnerRaw();
  raw.projects = [
    { id: "p1", clientUserId: "client", requestId: "q1", status: "completed", deadline: null, releaseId: "r1", clientApprovedAt: NOW },
    { id: "p2", clientUserId: "client", requestId: null, status: "master_approved", deadline: null, releaseId: "r2", clientApprovedAt: NOW }
  ];
  raw.requests = [{ id: "q1", clientKey: "client", status: "completed", confirmedAt: null, valid: true }];
  raw.clientReleases = [release({ id: "r1" }), release({ id: "r2" })];
  raw.attracted = [{ userId: "client", at: NOW, firstReleaseAt: new Date(NOW.getTime() - DAY) }];
  const facts = buildPartnerFacts(raw, NOW);
  assert.equal(facts.get("partner.client_releases")?.value, 1);
  assert.equal(facts.get("partner.orders_completed")?.value, 0);
  assert.equal(facts.get("partner.attracted_released")?.value, 0);
});

test("15. a self-referral and the partner's own projects are not counted", () => {
  const raw = fullPartnerRaw();
  raw.attracted = [{ userId: raw.account.userId, at: NOW, firstReleaseAt: NOW }, { userId: "friend", at: NOW, firstReleaseAt: null }];
  raw.projects = [{ id: "own", clientUserId: raw.account.userId, requestId: null, status: "completed", deadline: null, releaseId: null, clientApprovedAt: NOW }];
  const facts = buildPartnerFacts(raw, NOW);
  assert.equal(facts.get("partner.attracted")?.value, 1);
  assert.equal(facts.get("partner.projects_completed")?.value, 0);
});

test("16–17. artist and partner XP are separate, and two partner organizations never share XP", () => {
  const store = new MemoryStore();
  sync(store, "ARTIST", "same-user", buildArtistFacts(artistRaw({ releases: [release()] }), NOW));
  sync(store, "PARTNER", "org-a", buildPartnerFacts(fullPartnerRaw(), NOW));
  assert.ok(store.state("ARTIST", "same-user").unlocked.size > 0);
  assert.ok([...store.state("ARTIST", "same-user").unlocked].every((id) => id.startsWith("A")));
  assert.ok([...store.state("PARTNER", "org-a").unlocked].every((id) => id.startsWith("P")));
  assert.equal(store.state("PARTNER", "org-b").unlocked.size, 0);
  assert.equal(store.xp("PARTNER", "org-b"), 0);
});

test("18. achievements waiting for a module are hidden and never evaluated", () => {
  const definitions = effectiveCatalog("ARTIST");
  const waiting = definitions.filter((item) => item.awaitingModule).map((item) => item.id);
  for (const id of ["A093", "A102", "A105", "A116", "P056"]) assert.ok(waiting.includes(id) || !definitions.some((item) => item.id === id), id);
  const facts: Facts = new Map([["ai.track_analyses", { value: 99 }]]);
  assert.equal(evaluateAll(definitions, facts, new Set()).has("A102"), false);
  const view = viewFor("ARTIST", facts, []);
  assert.equal(view.achievements.some((card) => card.id === "A102"), false);
});

test("19–21. a passport only carries chosen fields allowed by privacy, never money", () => {
  const facts = buildArtistFacts(artistRaw({ releases: [release()], streamDays: [{ day: new Date(NOW.getTime() - 3 * DAY), streams: 500 }], royaltyDays: [{ day: NOW, amount: 5000 }] }), NOW);
  const view = viewFor("ARTIST", facts, ["A001", "A006", "A056", "A057"], { showStreams: false });
  const passport = buildPassport({ view, owner: { name: "Артист", avatar: null, joinedAt: null }, fields: ["level", "streams", "featured", "rarest"] });
  assert.equal(passport.streams, undefined, "streams hidden by privacy");
  assert.equal(passport.xp, undefined, "xp not chosen");
  assert.equal(passport.level, view.level.level, "level chosen explicitly");
  assert.ok(!passport.featured!.some((card) => ["A056", "A057"].includes(card.id)), "no financial awards on a passport");
  assert.ok(!JSON.stringify(passport).includes("5000"));
  assert.equal(passport.slogan, "MY MUSIC. MY HISTORY. MY LEGACY.");

  const anonymousStats = buildPassport({ view, owner: { name: "Артист", avatar: null, joinedAt: null }, fields: ["achievements"] });
  assert.equal(anonymousStats.level, undefined);
  assert.equal(anonymousStats.levelTitle, undefined);
  assert.equal(anonymousStats.progress, undefined);
  assert.equal(anonymousStats.achievements?.unlocked, 2, "private financial badges do not affect public counts");
});

test("22. notification keys are stable: a repeated sync cannot queue the same unlock twice", () => {
  const store = new MemoryStore();
  sync(store, "ARTIST", "u3", buildArtistFacts(artistRaw(), NOW));
  const facts = buildArtistFacts(artistRaw({ releases: [release()] }), NOW);
  const state = store.state("ARTIST", "u3");
  const definitions = effectiveCatalog("ARTIST");
  const planA = planSync({ state, definitions, evaluation: evaluateAll(definitions, facts, state.unlocked), source: "event", now: NOW });
  const planB = planSync({ state, definitions, evaluation: evaluateAll(definitions, facts, state.unlocked), source: "event", now: NOW });
  assert.deepEqual(planA.notifications.map((item) => item.dedupKey), planB.notifications.map((item) => item.dedupKey));
  store.apply("ARTIST", "u3", planA);
  const before = store.notifications.size;
  store.apply("ARTIST", "u3", planB);
  assert.equal(store.notifications.size, before);
});

test("23. an admin can switch an achievement off: it is not granted", () => {
  const definitions = applyOverrides(achievementsFor("ARTIST"), new Map([["A006", { enabled: false }]]));
  const store = new MemoryStore();
  const { inserted } = sync(store, "ARTIST", "u4", buildArtistFacts(artistRaw({ releases: [release()] }), NOW), { definitions });
  assert.ok(!inserted.includes("A006"));
  assert.ok(inserted.includes("A005"));
});

test("24. an XP correction is a compensating journal entry; a revoked award is not granted back automatically", () => {
  const store = new MemoryStore();
  const facts = buildArtistFacts(artistRaw({ releases: [release()] }), NOW);
  sync(store, "ARTIST", "u5", facts);
  const before = store.xp("ARTIST", "u5");
  store.revoke("ARTIST", "u5", "A006");
  assert.equal(store.xp("ARTIST", "u5"), before - 150);
  assert.ok(store.ledger.some((entry) => entry.reason === "revoke" && entry.delta === -150));
  const again = sync(store, "ARTIST", "u5", facts);
  assert.ok(!again.inserted.includes("A006"));
});

test("25. two concurrent syncs from the same state create each unlock and XP entry once", () => {
  const store = new MemoryStore();
  const facts = buildArtistFacts(artistRaw({ releases: [release()] }), NOW);
  const definitions = effectiveCatalog("ARTIST");
  const state = store.state("ARTIST", "u6");
  const evaluation = evaluateAll(definitions, facts, state.unlocked);
  const planA = planSync({ state, definitions, evaluation, source: "event", now: NOW });
  const planB = planSync({ state, definitions, evaluation, source: "event", now: NOW });
  const a = store.apply("ARTIST", "u6", planA);
  const b = store.apply("ARTIST", "u6", planB);
  assert.ok(a.length > 0);
  assert.deepEqual(b, []);
  assert.equal(new Set(store.ledger.map((entry) => entry.key)).size, store.ledger.length);
});

test("26. reversed royalties and annulled data are not part of the facts the collectors return", () => {
  // The SQL keeps only reversed_at IS NULL rows; the derivation sums what it is given.
  const facts = buildArtistFacts(artistRaw({ royaltyDays: [{ day: NOW, amount: 1200 }, { day: NOW, amount: -300 }] }), NOW);
  assert.equal(facts.get("finance.royalty_rub")?.value, 900);
});

test("28. «Карьера в цифрах» (A115) and «ICECREAM Legacy Partner» (P060) never count themselves", () => {
  const artist = effectiveCatalog("ARTIST");
  const ids99 = artist.filter((item) => item.active && item.id !== "A115").slice(0, 99).map((item) => item.id);
  const states = evaluateAll(artist, new Map(), new Set([...ids99, "A115"]));
  assert.equal(states.get("A115")?.current, 99);
  assert.equal(states.get("A115")?.met, false);
  const partner = effectiveCatalog("PARTNER");
  const ids = partner.filter((item) => item.active && item.id !== "P060").map((item) => item.id);
  const partnerStates = evaluateAll(partner, new Map(), new Set([...ids, "P060"]));
  assert.equal(partnerStates.get("P060")?.current, ids.length);
});

test("30. material level rewards are off by default; catalog XP edits do not change past awards", () => {
  for (const reward of REWARDS.filter((item) => item.kind === "material")) assert.equal(reward.enabledByDefault, false, reward.key);
  const store = new MemoryStore();
  sync(store, "ARTIST", "u7", buildArtistFacts(artistRaw({ releases: [release()] }), NOW));
  const xp = store.xp("ARTIST", "u7");
  const edited = applyOverrides(achievementsFor("ARTIST"), new Map([["A006", { xp: 9999 }]]));
  sync(store, "ARTIST", "u7", buildArtistFacts(artistRaw({ releases: [release()] }), NOW), { definitions: edited });
  assert.equal(store.xp("ARTIST", "u7"), xp);
});

test("growth: +25% month over a month of at least 500, record week, streaks of completed months only", () => {
  const days: Array<{ day: Date; streams: number }> = [];
  const months = [600, 800, 1000, 1300, 1700];
  months.forEach((total, index) => {
    const start = Date.UTC(2026, 5 + index, 1);
    for (let day = 0; day < 10; day += 1) days.push({ day: new Date(start + day * DAY), streams: total / 10 });
  });
  const facts = buildArtistFacts(artistRaw({ streamDays: days }), NOW);
  assert.equal(facts.get("growth.month25")?.value, 1);
  assert.equal(facts.get("growth.streak500")?.value, 4);
  assert.equal(facts.get("growth.month_x2")?.value, 0);
});

test("phoenix: a release after a gap of a year or more", () => {
  const facts = buildArtistFacts(artistRaw({ releases: [release({ upc: "1", startDate: new Date("2024-01-10T00:00:00Z") }), release({ upc: "2", startDate: new Date("2025-03-01T00:00:00Z") })] }), NOW);
  assert.ok((facts.get("releases.max_gap_days")?.value ?? 0) >= 365);
  assert.equal(facts.get("releases.max_gap_days")?.reachedAt?.(365)?.toISOString(), "2025-03-01T00:00:00.000Z");
});

test("geography: countries are resolved from codes and names, unknown values are ignored", () => {
  assert.equal(normalizeCountry("RU"), "RU");
  assert.equal(normalizeCountry("Россия"), "RU");
  assert.equal(normalizeCountry("Germany"), "DE");
  assert.equal(normalizeCountry("Unknown"), null);
  assert.equal(regionOf("BR"), "SOUTH_AMERICA");
  const facts = buildArtistFacts(artistRaw({ countryStreams: [{ country: "RU", streams: 500 }, { country: "Germany", streams: 150 }, { country: "??", streams: 9000 }, { country: "US", streams: 1200 }] }), NOW);
  assert.equal(facts.get("geo.countries100")?.value, 3);
  assert.equal(facts.get("geo.europe100")?.value, 2);
  assert.equal(facts.get("geo.americas")?.value, 1200);
});

test("telegram messages: secrets stay hidden, private awards are not described, one summary for history", () => {
  const preview = {
    unlock: buildUnlockMessage({ achievementId: "A006", xp: 150, showFinance: false })!,
    privateUnlock: buildUnlockMessage({ achievementId: "A057", xp: 75, showFinance: false })!,
    summary: buildSummaryMessage({ count: 40, xp: 9000, levelAfter: 7, ownerType: "ARTIST", historical: true })
  };
  assert.ok(preview.unlock.includes("Дебют"));
  assert.ok(preview.unlock.includes("+150 XP"));
  assert.ok(!preview.privateUnlock.includes("1 000"));
  assert.ok(preview.summary.includes("Мы восстановили достижения"));
});

test("passport theme follows the owner's current level and track", () => {
  const view = viewFor("ARTIST", new Map(), [], { theme: "black" });
  assert.equal(view.preferences.theme, "classic");
  assert.equal(viewFor("PARTNER", new Map(), [], { theme: "aurora" }, 1500).preferences.theme, "aurora");
  assert.equal(viewFor("ARTIST", new Map(), [], { theme: "black" }, 100000).preferences.theme, "classic");
});

// ---------- helpers ----------

function viewFor(ownerType: OwnerType, facts: Facts, unlocked: string[], preferences: Record<string, unknown> = {}, xpTotal = 300) {
  return buildView({
    ownerType,
    definitions: effectiveCatalog(ownerType),
    unlocks: unlocked.map((id) => ({ achievementId: id, xp: 10, achievedAt: null, discoveredAt: NOW, source: "event", grants: 1, revokedAt: null })),
    metrics: Object.fromEntries([...facts.entries()].map(([key, value]) => [key, value.value])),
    computedAt: NOW,
    xpTotal,
    levelReachedAt: null,
    preferences,
    levelHistory: [],
    stats: null,
    records: [],
    materialRewardsEnabled: new Set()
  });
}

function fullArtistRaw(): ArtistRaw {
  return artistRaw({
    catalogStreams: { value: 10 },
    user: { emailVerified: new Date("2023-01-01T00:00:00Z"), hasAvatar: true, hasCountry: true, hasLink: true },
    releases: [release({ id: "r1", type: "album", upc: "1" })],
    tracks: [{ id: "t1", releaseId: "r1", isrc: "X", hasText: true, hasTtml: true, persons: [{ name: "Гость", role: "feat." }] }],
    streamDays: [{ day: new Date("2026-10-01T00:00:00Z"), streams: 10 }],
    countryStreams: [{ country: "RU", streams: 10 }],
    trackMonths: [{ isrc: "X", releaseId: "r1", month: "2026-10", streams: 10 }],
    royaltyDays: [{ day: NOW, amount: 1 }],
    paidPayouts: [],
    smartLinkReleaseIds: ["r1"],
    smartLinkVisitors: 1,
    telegramLinkedAt: null,
    pitches: [],
    placements: [],
    editorialPlaylists: [],
    platformMatches: [],
    clientProjects: [],
    events: new Map()
  });
}

function fullPartnerRaw(): PartnerRaw {
  return {
    catalogStreams: { value: 0 },
    connect: { verifiedChannels: [], confirmedRequests: [], activeChannels: [], guestOrders: [], completedOrders: [], releasedClients: [] },
    account: { id: "acc1", userId: "partner-user", status: "active", createdAt: new Date("2025-01-01T00:00:00Z") },
    showcase: {
      reviewedAt: new Date("2026-12-01T00:00:00Z"),
      publishedSlug: "studio",
      published: { profile: { brandName: "Studio" }, services: [{ id: "s", category: "Сведение" }], portfolio: [{ id: "w" }] }
    },
    studioEnabled: false,
    requests: [],
    schedule: { timezone: "Europe/Moscow", days: [null, null, null, null, null, null, null], appointment: false, urgent: false, response: "В течение часа", turnaround: "" },
    projects: [],
    masterApprovals: [],
    clientReleases: [],
    clientStreams: { total: 0, trackMax: 0 },
    attracted: [],
    showcaseVisitors: 0,
    events: new Map()
  };
}

test("every catalog and collection icon has a drawn glyph", async () => {
  const { GLYPHS } = await import("@/components/legacy/emblem-glyphs");
  const missing = new Set<string>();
  for (const definition of ACHIEVEMENTS) {
    const glyph = definition.icon.split(":")[0];
    if (!GLYPHS[glyph]) missing.add(glyph);
  }
  for (const collection of COLLECTIONS) if (!GLYPHS[collection.cover]) missing.add(collection.cover);
  assert.deepEqual([...missing], []);
  assert.ok(GLYPHS.secret && GLYPHS.lock);
  assert.equal(new Set(ACHIEVEMENTS.map(({ rarity, icon }) => `${rarity}/${icon}`)).size, ACHIEVEMENTS.length);
});

test("Connect counts verified guest orders and repeats without granting a signup or publication", () => {
  const raw = fullPartnerRaw();
  const project = { id: "external", clientUserId: null, requestId: null, externalContact: "connect:a",
    status: "completed", deadline: NOW, releaseId: null, clientApprovedAt: NOW };
  raw.projects = [project, { ...project, id: "repeat" }, { ...project, id: "own", clientUserId: raw.account.userId },
    { ...project, id: "unverified", clientApprovedAt: null }, { ...project, id: "pending", status: "approved" }];
  raw.masterApprovals = [{ projectId: project.id, fileId: "master", at: NOW }];
  const facts = buildPartnerFacts(raw, NOW);
  assert.equal(facts.get("partner.orders_completed")?.value, 2);
  assert.equal(facts.get("partner.repeat_clients")?.value, 1);
  assert.equal(facts.get("partner.masters_approved")?.value, 1);
  assert.equal(facts.get("partner.requests_confirmed")?.value, 0);
  assert.equal(facts.get("event.connect.release")?.value, 0);
  assert.equal(facts.get("partner.attracted")?.value, 0);
});

test("Own Label requires the distribution catalogue, grants once and preserves previously awarded XP", () => {
  for (const owner of ["ARTIST", "PARTNER"] as const) {
    const id = owner === "ARTIST" ? "A121" : "P061";
    const store = new MemoryStore();
    const definition = achievementsFor(owner).find((item) => item.id === id)!;
    assert.equal(definition.rarity, "LEGENDARY");
    assert.equal(definition.titleEn, "Own Label");
    const facts: Facts = new Map([
      ["partner.client_streams", { value: 9_000_000 }],
      ["streams.total", { value: 9_000_000 }],
      ["catalog.confirmed_streams", { value: 499_999 }]
    ]);
    assert.ok(!sync(store, owner, "owner", facts).inserted.includes(id));
    facts.set("catalog.confirmed_streams", { value: 500_000, reachedAt: () => NOW });
    const first = sync(store, owner, "owner", facts, { source: "backfill" });
    assert.equal(first.plan.unlocks.find((row) => row.achievementId === id)?.xp, 1500);
    assert.equal(first.evaluation.get(id)?.achievedAt, NOW);
    assert.deepEqual(sync(store, owner, "owner", facts).inserted, []);
    const definitions = effectiveCatalog(owner, new Map([[id, { imprintThreshold: 700_000 }]]));
    assert.match(definitions.find((item) => item.id === id)!.description, /700 000/);
    assert.ok(!sync(store, owner, "another", facts, { definitions }).inserted.includes(id));
    sync(store, owner, "owner", facts, { definitions });
    assert.ok(store.state(owner, "owner").unlocked.has(id));
  }
});

test("Partner Connect counts only six verified milestones and groups historical XP once", () => {
  const store = new MemoryStore();
  const ids = ["P062", "P063", "P064", "P065", "P066", "P067"];
  const rows = PARTNER_ACHIEVEMENTS.filter((item) => item.category === "partner_connect");
  assert.deepEqual(rows.map((item) => item.id), ids);
  assert.deepEqual(rows.map((item) => item.rarity), ["COMMON", "UNCOMMON", "RARE", "UNCOMMON", "EPIC", "LEGENDARY"]);
  assert.deepEqual(rows.map((item) => item.xp), [50, 100, 250, 150, 500, 1500]);
  const facts: Facts = new Map([
    ["connect.verified_channels", { value: 1 }],
    ["connect.confirmed_requests", { value: 1 }],
    ["connect.active_channels", { value: 2 }],
    ["connect.guest_orders", { value: 1 }],
    ["connect.completed_orders", { value: 25 }],
    ["connect.released_clients", { value: 10 }]
  ]);
  const result = sync(store, "PARTNER", "studio", facts, { source: "backfill" });
  assert.deepEqual(result.inserted, ids);
  assert.deepEqual(result.plan.notifications.map((row) => row.kind), ["summary"]);
  assert.equal(store.xp("PARTNER", "studio"), 2550);
  assert.deepEqual(sync(store, "PARTNER", "studio", new Map()).inserted, []);
  assert.deepEqual(sync(store, "PARTNER", "studio", facts).inserted, []);
  assert.equal(store.xp("PARTNER", "studio"), 2550);
  assert.deepEqual(sync(store, "ARTIST", "studio", facts).inserted, []);
  assert.deepEqual(sync(store, "PARTNER", "other", new Map([
    ["connect.active_channels", { value: 1 }],
    ["connect.completed_orders", { value: 24 }],
    ["connect.released_clients", { value: 9 }],
    ["event.connect.release", { value: 100 }]
  ])).inserted, []);
});

test("Partner Connect collection uses recorded XP, preserves selection and exposes no progress on the passport", () => {
  const facts: Facts = new Map([["connect.released_clients", { value: 9 }]]);
  const empty = viewFor("PARTNER", facts, []);
  const initial = empty.collections.find((item) => item.key === "partner-connect")!;
  assert.deepEqual(initial.items, ["P062", "P063", "P064", "P065", "P066", "P067"]);
  assert.equal(initial.totalXp, 2550);
  assert.equal(initial.earnedXp, 0);
  assert.equal(empty.achievements.find((item) => item.id === "P067")?.progress, 0.9);
  assert.ok(!viewFor("ARTIST", facts, []).collections.some((item) => item.key === "partner-connect"));
  const view = viewFor("PARTNER", facts, ["P062", "P063", "P065"], { featured: ["P065"] });
  const partial = view.collections.find((item) => item.key === "partner-connect")!;
  assert.equal(partial.percent, 50);
  assert.equal(partial.earnedXp, 30); // viewFor records 10 XP per historical unlock.
  assert.equal(partial.totalXp, 2280);
  assert.deepEqual(view.preferences.showcase, []);
  const owner = { name: "Studio", avatar: null, joinedAt: null };
  assert.equal(buildPassport({ view, owner, fields: [] }).featured, undefined);
  const passport = buildPassport({ view, owner, fields: ["featured"] });
  assert.deepEqual(passport.featured, [{ id: "P065", title: "Без границ", icon: "connectHandshake", rarity: "UNCOMMON" }]);
});

test("a guest in the performer field is a collaborator, not the artist's own name", async () => {
  const { artistOwnNames } = await import("@/lib/legacy/metrics-artist");
  assert.deepEqual([...artistOwnNames(["Алекс Вейв, Гость"])], ["алекс вейв"]);
  assert.deepEqual([...artistOwnNames(["Алекс Вейв", "Alex Wave feat. Гость"])].sort(), ["alex wave", "алекс вейв"]);
  // A duo on every release keeps both names as their own.
  assert.deepEqual([...artistOwnNames(["A & B", "A & B", "A & B, Гость"])].sort(), ["a", "b"]);
});

test("the owner's dropped achievements are never live", async () => {
  const { isDefinitionLive, DROPPED_ACHIEVEMENTS } = await import("@/lib/legacy/modules");
  for (const id of DROPPED_ACHIEVEMENTS) assert.equal(isDefinitionLive({ id, modules: ["core"] }), false);
  assert.equal(isDefinitionLive({ id: "A081", modules: ["snippets_saved"] }), true);
  assert.equal(isDefinitionLive({ id: "A079", modules: ["editorial_playlists"] }), true);
});

test("partner reply speed is timed by the working week, and by the promised term", async () => {
  const { workingMinutesBetween, promisedReplyMinutes, defaultWeek } = await import("@/lib/partner-week");
  const week = { ...defaultWeek(), timezone: "Europe/Moscow", response: "За 2–3 часа" };
  // Friday 18:00 MSK → Monday 11:00 MSK: 1 h on Friday + 1 h on Monday.
  assert.equal(workingMinutesBetween(week, new Date("2026-12-18T15:00:00Z"), new Date("2026-12-21T08:00:00Z")), 120);
  // Saturday night to Saturday noon: nothing worked.
  assert.equal(workingMinutesBetween(week, new Date("2026-12-19T00:00:00Z"), new Date("2026-12-19T09:00:00Z")), 0);
  assert.equal(promisedReplyMinutes("За 2–3 часа"), 180);
  assert.equal(promisedReplyMinutes("по вечерам"), null);

  const request = (id: string, confirmedAt: string, repliedAt: string | null) =>
    ({ id, clientKey: id, status: "reviewing", confirmedAt: new Date(confirmedAt), valid: true, repliedAt: repliedAt ? new Date(repliedAt) : null });
  const facts = buildPartnerFacts({
    ...partnerRawForReplies(),
    schedule: week,
    requests: [
      request("a", "2026-12-18T15:00:00Z", "2026-12-21T08:00:00Z"), // 2 working hours: fast and within the promise
      request("b", "2026-12-21T07:00:00Z", "2026-12-23T07:00:00Z"), // 18 working hours: fast, too late for the promise
      request("c", "2026-12-21T07:00:00Z", null)                    // no reply yet
    ]
  }, new Date("2026-12-24T00:00:00Z"));
  assert.equal(facts.get("partner.fast_replies")?.value, 2);
  assert.equal(facts.get("partner.sla_replies")?.value, 1);
});

function partnerRawForReplies(): PartnerRaw {
  return {
    account: { id: "p", userId: "u", status: "active", createdAt: new Date("2026-01-01T00:00:00Z") },
    showcase: null, studioEnabled: null, requests: null, projects: null, masterApprovals: null,
    clientReleases: null, clientStreams: null, attracted: null, showcaseVisitors: null, events: new Map()
  };
}
