import assert from "node:assert/strict";
import test from "node:test";

import { COUNTRIES, RELEASE_COUNTRIES } from "../countries";
import { TRANSFER_LANGUAGES } from "../catalog-transfer-shared";
import { languageIso, languageLabel, RELEASE_LANGUAGES } from "../languages";
import { formerGenre, GENRE_TREE, GENRES, needsSubgenre, subgenresOf, withSaved } from "../genres";
import { diffReleaseSubmissions } from "../release-copy-changes";
import { deliveryRows, itunesSummary, keepArtistChoice, plural, readReleaseDelivery } from "../release-delivery";
import { checkItunesSettings, DEFAULT_ITUNES_SETTINGS, ITUNES_NOT_SOLD, NO_TRACK_PRICE, maxReleasePrice, releasePriceChoices } from "../release-itunes";
import { allReleasePlatformCodes, RELEASE_PLATFORM_GROUPS } from "../release-platforms";

const without = (...codes: string[]) => allReleasePlatformCodes.filter((code) => !codes.includes(code));
const row = (data: unknown, label: string, tracks = 4) => deliveryRows(readReleaseDelivery(data), tracks).find((item) => item.label === label);

test("«all stores» is all 53, never 0", () => {
  for (const data of [{ platformMode: "all", platforms: [] }, {}, null, { platformMode: "selected", platforms: allReleasePlatformCodes }]) {
    const { platforms } = readReleaseDelivery(data);
    assert.equal(platforms.count, 53);
    assert.equal(platforms.all, true);
    assert.equal(platforms.label, "Все 53");
  }
});

test("«only some» names the stores that were taken off", () => {
  const data = { platformMode: "selected", platforms: without("tiktok", "likee") };
  const { platforms } = readReleaseDelivery(data);
  assert.equal(platforms.label, "51 из 53");
  assert.deepEqual([...platforms.excluded].sort(), ["Likee", "TikTok"]);
  assert.match(row(data, "Снять площадки")!.value, /TikTok/u);
  // A few stores only: the short list is the one to keep.
  const few = { platformMode: "selected", platforms: ["spotify", "vk_music"] };
  assert.equal(row(few, "Снять площадки"), undefined);
  assert.equal(row(few, "Оставить только")!.value, "Spotify, VK Музыка");
  assert.equal(readReleaseDelivery({ platformMode: "selected", platforms: [] }).platforms.count, 0);
});

test("«everywhere except» never reads as «only»", () => {
  const except = { territoryMode: "exclude", territoryCountries: ["US", "UA"] };
  assert.equal(readReleaseDelivery(except).territories.label, "Все, кроме: США, Украина");
  assert.equal(row(except, "Территории")!.value, "Во всех, кроме: США, Украина");
  assert.equal(readReleaseDelivery({ territoryMode: "selected", territoryCountries: ["US"] }).territories.label, "Только: США");
  assert.equal(readReleaseDelivery({ territoryMode: "cis", territoryCountries: [] }).territories.label, "Только СНГ");
  assert.equal(readReleaseDelivery({ territoryMode: "all", territoryCountries: ["US"] }).territories.label, "Все страны");
});

test("every store is in exactly one group", () => {
  const grouped = RELEASE_PLATFORM_GROUPS.flatMap((group) => group.codes);
  assert.equal(grouped.length, 53);
  assert.deepEqual([...grouped].sort(), [...allReleasePlatformCodes].sort());
  assert.equal(RELEASE_PLATFORM_GROUPS[0].codes.length, 32);
});

test("a release goes to the distributor's 247 countries", () => {
  assert.equal(RELEASE_COUNTRIES.length, 247);
  assert.equal(new Set(RELEASE_COUNTRIES.map((item) => item.code)).size, 247);
  // An older release may keep a code we no longer offer: its name must still be readable.
  const dropped = COUNTRIES.find((item) => item.code === "CW")!;
  assert.equal(readReleaseDelivery({ territoryMode: "exclude", territoryCountries: ["CW"] }).territories.countries[0], dropped.name);
});

test("languages: the full list, old values still readable", () => {
  assert.equal(RELEASE_LANGUAGES.length, 65);
  assert.equal(TRANSFER_LANGUAGES.length, 65);
  assert.equal(new Set(RELEASE_LANGUAGES.map((item) => item.value)).size, 65);
  assert.equal(new Set(RELEASE_LANGUAGES.map((item) => item.iso)).size, 65);
  const transfer = TRANSFER_LANGUAGES.map((item) => item.split(" ")[0]);
  assert.deepEqual(RELEASE_LANGUAGES.filter((item) => !transfer.includes(item.label)), []);
  for (const name of ["Чеченский", "Чувашский", "Татарский"]) assert.equal(languageLabel(name), name);
  assert.equal(languageLabel("English"), "Английский");
  assert.equal(languageLabel("Без слов"), "Без слов");
  assert.equal(languageIso("Чеченский"), "ce");
  assert.equal(languageIso("Українська"), "uk");
});

test("iTunes: a release costs no more than its tracks", () => {
  const settings = { ...DEFAULT_ITUNES_SETTINGS, trackPrice: "99", releasePrice: "2" };
  assert.equal(maxReleasePrice("99", 4), 72);
  assert.match(checkItunesSettings(settings, { type: "ep", trackCount: 4 })[0], /не выше 72 ₽/u);
  assert.deepEqual(checkItunesSettings({ ...settings, releasePrice: "5" }, { type: "ep", trackCount: 4 }), []);
  assert.deepEqual(checkItunesSettings(settings, { type: "single", trackCount: 1 }), []);
  assert.deepEqual(releasePriceChoices("single", 1), []);
  assert.ok(releasePriceChoices("single", 2).some((item) => item.id === "14"));
  assert.ok(!releasePriceChoices("ep", 2).some((item) => item.id === "14"));
  assert.equal(checkItunesSettings({ ...settings, releasePrice: "", adm: { studio: "", email: "x", country: "", city: "" } }, { type: "ep", trackCount: 4 }).length, 2);
  assert.deepEqual(checkItunesSettings(DEFAULT_ITUNES_SETTINGS, { type: "ep", trackCount: 4 }), [NO_TRACK_PRICE]);
  assert.deepEqual(checkItunesSettings(ITUNES_NOT_SOLD, { type: "ep", trackCount: 4 }), []);
  assert.deepEqual(checkItunesSettings({ ...settings, available: false }, { type: "ep", trackCount: 4 }), []);
});

test("iTunes for the moderator: untouched, off, taken off with Apple Music", () => {
  assert.match(row({}, "iTunes")!.value, /Как обычно/u);
  assert.match(row({ itunes: { ...DEFAULT_ITUNES_SETTINGS, available: false } }, "Доступен в iTunes")!.value, /снять галочку/u);
  assert.match(row({ platformMode: "selected", platforms: without("apple_music") }, "Доступен в iTunes")!.value, /Apple Music/u);
  const priced = { itunes: { ...DEFAULT_ITUNES_SETTINGS, trackPrice: "99", releasePrice: "5" } };
  assert.equal(row(priced, "Ценовая категория релиза")!.value, "EP, 49 ₽");
  assert.equal(row(priced, "Ценовая категория релиза", 1)!.value, "Не указана");
  assert.equal(itunesSummary(readReleaseDelivery(priced), 4), "Доступен, трек 18 ₽, релиз 49 ₽ (EP)");
  assert.equal(row({ coverAi: true }, "Использование ИИ (обложка)")!.attention, true);
});

test("an edited copy shows what changed in delivery", () => {
  const changes = diffReleaseSubmissions({}, { coverAi: true, territoryMode: "exclude", territoryCountries: ["US"], itunes: { ...DEFAULT_ITUNES_SETTINGS, available: false } });
  const text = JSON.stringify(changes);
  assert.match(text, /Обложка сделана с ИИ/u);
  assert.match(text, /Все, кроме: США/u);
  assert.match(text, /Недоступен/u);
});

test("plural", () => {
  assert.deepEqual([1, 3, 5, 11, 21, 53].map((n) => plural(n, "a", "b", "c")), ["a", "b", "c", "c", "a", "b"]);
});

test("genres: subgenres follow the genre, former genres are translated for the moderator", () => {
  assert.ok(subgenresOf("Pop")!.includes("Russian Pop"));
  assert.ok(needsSubgenre("Pop", ""));
  assert.ok(!needsSubgenre("Pop", "Russian Pop"));
  assert.ok(!needsSubgenre("Karaoke", ""));
  assert.ok(!needsSubgenre("Trap", ""));
  for (const name of ["Hip-Hop", "R&B", "EDM", "K-Pop", "Phonk", "Drum & Bass", "Lo-Fi", "Trap", "Indie", "Synthwave", "Metal", "Punk", "Soul", "Funk", "Ambient", "Dubstep", "Hyperpop", "House", "Techno", "Trance"]) {
    const to = formerGenre(name)!;
    assert.ok(GENRES.includes(to.genre), name);
    if (to.subgenre) assert.ok(GENRE_TREE[to.genre].includes(to.subgenre), name);
  }
  assert.deepEqual(withSaved(["Pop"], "Phonk"), ["Phonk", "Pop"]);
  assert.deepEqual(withSaved(["Pop"], ""), ["Pop"]);
  assert.equal(row({ genre: "Phonk" }, "Жанр")!.value, "Dance (у артиста: Phonk)");
  assert.equal(row({ genre: "Phonk" }, "Поджанр")!.value, "Phonk/Fonk");
  assert.equal(row({ genre: "Pop" }, "Поджанр")!.attention, true);
  assert.equal(row({ genre: "Karaoke" }, "Поджанр")!.value, "Нет");
});

test("the moderator sees who is a new artist and who already has a card", () => {
  const profile = { platform: "spotify", externalId: "1", name: "B", url: "https://open.spotify.com/artist/1" };
  const persons = [
    { name: "A", role: "Исполнитель", isNewArtist: true },
    { name: "a", role: "Remixer" },
    { name: "B", role: "feat.", platformProfiles: [profile] },
    { name: "C", role: "Соисполнитель" },
    { name: "Иван Петров", role: "Автор слов" }
  ];
  const cards = readReleaseDelivery({ persons }).artistCards;
  assert.deepEqual(cards.map((card) => [card.name, card.state]), [["A", "new"], ["B", "found"], ["C", "unknown"]]);
  assert.deepEqual(row({ persons }, "Карточка артиста: A"), { label: "Карточка артиста: A", value: "Новый артист, создать новую карточку", attention: true });
  assert.equal(row({ persons }, "Карточка артиста: B")!.links![0].url, profile.url);
  assert.deepEqual(readReleaseDelivery({ persons: [{ name: "B", role: "feat.", platformProfiles: [{ ...profile, url: "javascript:1" }] }] }).artistCards[0].links, []);
  // An admin's edit keeps the marks of those who stayed.
  assert.deepEqual(keepArtistChoice([{ name: "A", role: "feat." }, { name: "D", role: "feat." }], persons), [{ name: "A", role: "feat.", isNewArtist: true }, { name: "D", role: "feat." }]);
});

test("a guest marked only in a track reaches the moderator, an unmarked one does not make noise", () => {
  const data = {
    persons: [{ name: "A", role: "Исполнитель" }],
    tracks: [{ trackPersons: [{ name: "a", role: "Исполнитель", isNewArtist: true }, { name: "G", role: "feat.", isNewArtist: true }, { name: "H", role: "feat." }] }, null]
  };
  assert.deepEqual(readReleaseDelivery(data).artistCards.map((card) => [card.name, card.state]), [["a", "new"], ["G", "new"]]);
});
