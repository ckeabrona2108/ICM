import assert from "node:assert/strict";
import test from "node:test";

import * as XLSX from "xlsx";

import { buildTransferContractDocx, buildTransferContractHtml, readOurSignature, shortName, transferContractFileName, type TransferContractInput } from "@/lib/catalog-transfer-contract";
import { nextTransferContractNumber, TRANSFER_CONTRACT_COUNTERSIGNED, type CatalogTransferRelease } from "@/lib/catalog-transfer-shared";

const track = (title: string, over = {}) => ({ title, artist: "Testy", producer: "Иванов Иван Иванович", musicAuthors: "Иванов Иван Иванович", lyricsAuthors: "Без слов", copyrightShare: 50, relatedShare: 80, isrc: "", ...over }) as unknown as CatalogTransferRelease["tracks"][number];
const release = (tracks: CatalogTransferRelease["tracks"]) => ({ title: "Ночь", artist: "Testy", releaseDate: "2024-10-03", upc: "", tracks }) as unknown as CatalogTransferRelease;

const input = async (over: Partial<TransferContractInput> = {}): Promise<TransferContractInput> => {
  const png = await readOurSignature();
  return {
    template: 1,
    number: "1600/2",
    date: "2026-12-07",
    mainNumber: 1600,
    mainDate: "2026-12-03T20:00:00.000Z",
    party: { fullName: "Иванов Иван Иванович", email: "a@example.test", birthDate: "2000-01-02T00:00:00.000Z", passportNumber: "0000 000000", passportIssuedBy: "УМВД & «Ко» <1>", passportIssueDate: "2020-02-03", passportCode: "111-222", address: "Город, улица 1", ogrnip: null, inn: null },
    releases: [release([track("A & B <$&>"), track("Второй", { year: 2021 })]), release([track("Третий")])],
    artistSignature: png,
    ourSignature: png,
    ...over
  };
};

const open = (docx: Buffer) => {
  const zip = XLSX.CFB.read(docx, { type: "buffer" });
  return (name: string) => {
    const entry = XLSX.CFB.find(zip, `/${name}`);
    return entry ? Buffer.from(entry.content as Uint8Array) : null;
  };
};

test("the contract is filled in and signed by both sides in every part and on every page", async () => {
  const read = open(buildTransferContractDocx(await input()));
  const xml = read("word/document.xml")!.toString("utf8");
  const footer = read("word/footer1.xml")!.toString("utf8");
  assert.doesNotMatch(xml + footer, /\{\{/u);
  const text = xml.replace(/<[^>]+>/gu, "");
  for (const part of ["№ 1600/2", "«07» декабря 2026 г.", "№ 1600 от 03.12.2026", "Гражданин Российской Федерации Иванов Иван Иванович", "Дата рождения: 02.01.2000", "УМВД &amp; «Ко» &lt;1&gt;", "a@example.test", "A &amp; B &lt;$&amp;&gt;", "/Иванов И.И./"]) assert.ok(text.includes(part), part);
  assert.ok(text.includes("с даты заключения настоящего Договора, а именно с «07» декабря 2026 г., на Срок"));
  assert.doesNotMatch(text, /50\s000|Пятьдесят тысяч|января\s2025/u);
  assert.doesNotMatch(text, /ИНН: (?:<|$)|ОГРНИП: |undefined|null/u);
  // A line of exact height cuts the signature off in Word.
  const signed = [...xml.matchAll(/<w:p[ >](?:(?!<\/w:p>).)*<w:drawing>/gsu)].map(([line]) => line);
  assert.equal(signed.length, 8);
  for (const line of signed) assert.doesNotMatch(line, /lineRule="exact"/u);
  const count = (source: string, id: string) => source.split(`r:embed="${id}"`).length - 1;
  assert.deepEqual([count(xml, "rIdArtistSign"), count(xml, "rIdOurSign"), count(footer, "rIdArtistSign"), count(footer, "rIdOurSign")], [4, 4, 1, 1]);
  for (const rels of ["word/_rels/document.xml.rels", "word/_rels/footer1.xml.rels"]) assert.match(read(rels)!.toString("utf8"), /rIdArtistSign.*rIdOurSign/su);
  assert.ok(read("word/media/artist-signature.png")?.length && read("word/media/our-signature.png")?.length);
});

test("one row per track, numbered through, the track's year before the release's", async () => {
  const xml = open(buildTransferContractDocx(await input()))("word/document.xml")!.toString("utf8");
  const rows = [...xml.matchAll(/<w:tr[ >].*?<\/w:tr>/gsu)].map(([row]) => [...row.matchAll(/<w:tc>.*?<\/w:tc>/gsu)].map(([cell]) => cell.replace(/<[^>]+>/gu, ""))).filter((cells) => cells.length === 9).slice(1);
  assert.deepEqual(rows.map((cells) => [cells[0], cells[1], cells[6], cells[7], cells[8]]), [
    ["1.", "A &amp; B &lt;$&amp;&gt;", "50", "80", "2024"],
    ["2.", "Второй", "50", "80", "2021"],
    ["3.", "Третий", "50", "80", "2024"]
  ]);
});

test("before signing the page shows the same text without signatures", async () => {
  const page = buildTransferContractHtml(await input({ artistSignature: null, ourSignature: null }));
  assert.doesNotMatch(page, /<img|\{\{|<\$&>/u);
  assert.match(page, /A &amp; B &lt;\$&amp;&gt;/u);
  assert.match(page, /____ .*\/Иванов И\.И\.\//u);
  assert.equal(buildTransferContractHtml(await input()).split("<img").length - 1, 8);
});

test("an entrepreneur and a foreign artist are named as they are", async () => {
  const base = await input();
  assert.match(buildTransferContractHtml({ ...base, party: { ...base.party, ogrnip: "300000000000001" } }), /Индивидуальный предприниматель Иванов Иван Иванович \(ОГРНИП 300000000000001\)/u);
  assert.match(buildTransferContractHtml({ ...base, party: { ...base.party, passportCode: null } }), /Физическое лицо Иванов/u);
  assert.equal(shortName("Ли Анна"), "Ли А.");
  assert.equal(transferContractFileName("1600/2", "Иванов Иван Иванович"), "Договор на перенос № 1600-2 Иванов И.И..docx");
});

test("our signature is on the artist’s copy only once the request is taken on", () => {
  assert.deepEqual([...TRANSFER_CONTRACT_COUNTERSIGNED], ["sent", "transferring", "done"]);
});

test("contract numbers never repeat", () => {
  const signed = (number: string) => ({ contract: { number } }) as never;
  assert.equal(nextTransferContractNumber(1600, []), "1600/1");
  assert.equal(nextTransferContractNumber(1600, [signed("1600/3"), {}, signed("1600/1")]), "1600/4");
});
