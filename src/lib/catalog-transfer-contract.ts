/**
 * The licence contract of one catalogue transfer request: the distributor's Word form filled in with
 * the artist's details and releases, with signatures at the end of every part and on every page.
 * The same filled-in text is shown on screen (HTML) before the artist signs it. Server only.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";

import * as XLSX from "xlsx";

import { TRANSFER_CONTRACT_TEMPLATES } from "@/lib/catalog-transfer-contract-template";
import type { CatalogTransferRelease } from "@/lib/catalog-transfer-shared";

export interface TransferContractParty {
  fullName: string;
  email: string;
  birthDate: string | null;
  passportNumber: string | null;
  passportIssuedBy: string | null;
  passportIssueDate: string | null;
  passportCode: string | null;
  address: string | null;
  ogrnip: string | null;
  inn: string | null;
}

export interface TransferContractInput {
  template: number;
  number: string;
  /** Signing day, YYYY-MM-DD (Moscow). */
  date: string;
  /** The artist's main contract with us: the money terms stay there. */
  mainNumber: number;
  mainDate: string;
  party: TransferContractParty;
  releases: CatalogTransferRelease[];
  /** PNG signatures; without one the document has a line to sign on. */
  artistSignature: Buffer | null;
  ourSignature: Buffer | null;
}

const escapeXml = (value: string) =>
  // eslint-disable-next-line no-control-regex
  value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/gu, "").replace(/&/gu, "&amp;").replace(/</gu, "&lt;").replace(/>/gu, "&gt;").replace(/"/gu, "&quot;");

const longDate = (day: string) => {
  const text = new Date(`${day}T12:00:00Z`).toLocaleDateString("ru-RU", { day: "2-digit", month: "long", timeZone: "UTC" });
  const [number, month] = text.split(" ");
  return `«${number}» ${month} ${day.slice(0, 4)} г.`;
};

/** «2002-12-17…» and «17.12.2002» → «17.12.2002». */
const shortDate = (value: string | null) => {
  const iso = /^(\d{4})-(\d{2})-(\d{2})/u.exec(value?.trim() ?? "");
  return iso ? `${iso[3]}.${iso[2]}.${iso[1]}` : value?.trim() ?? "";
};

/** «Иванов Иван Петрович» → «Иванов И.П.» */
export function shortName(fullName: string): string {
  const [last = "", ...rest] = fullName.trim().split(/\s+/u);
  return [last, rest.slice(0, 2).map((part) => `${part[0].toUpperCase()}.`).join("")].filter(Boolean).join(" ");
}

function whoSigns(party: TransferContractParty): string {
  if (party.ogrnip?.trim()) return `Индивидуальный предприниматель ${party.fullName} (ОГРНИП ${party.ogrnip.trim()})`;
  // The code «333-004» is only in a Russian passport.
  return `${/^\d{3}-?\d{3}$/u.test(party.passportCode?.trim() ?? "") ? "Гражданин Российской Федерации" : "Физическое лицо"} ${party.fullName}`;
}

function requisites(party: TransferContractParty): string[] {
  return (
    [
      ["Дата рождения", shortDate(party.birthDate)],
      ["Паспорт", party.passportNumber],
      ["Выдан", party.passportIssuedBy],
      ["Дата выдачи", shortDate(party.passportIssueDate)],
      ["Код подразделения", party.passportCode],
      ["Зарегистрирован по адресу", party.address],
      ["ОГРНИП", party.ogrnip],
      ["ИНН", party.inn]
    ] as const
  ).flatMap(([label, value]) => (value?.trim() ? [`${label}: ${value.trim()}`] : []));
}

function pngSize(png: Buffer): { width: number; height: number } {
  if (png.length < 24 || png.toString("latin1", 1, 4) !== "PNG") throw new Error("Signature is not a PNG");
  return { width: png.readUInt32BE(16) || 1, height: png.readUInt32BE(20) || 1 };
}

const A = "http://schemas.openxmlformats.org/drawingml/2006";
function drawing(relId: string, png: Buffer, maxWidth: number, maxHeight: number, id: number): string {
  const { width, height } = pngSize(png);
  const scale = Math.min(maxWidth / width, maxHeight / height);
  const size = `cx="${Math.round(width * scale)}" cy="${Math.round(height * scale)}"`;
  return `<w:drawing><wp:inline xmlns:wp="${A}/wordprocessingDrawing"><wp:extent ${size}/><wp:docPr id="${id}" name="Подпись ${id}"/><a:graphic xmlns:a="${A}/main"><a:graphicData uri="${A}/picture"><pic:pic xmlns:pic="${A}/picture"><pic:nvPicPr><pic:cNvPr id="${id}" name="signature.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:embed="${relId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext ${size}/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing>`;
}

const PARAGRAPH = /<w:p[ >](?:(?!<\/w:p>).)*<\/w:p>/gsu;
const ROW = /<w:tr[ >](?:(?!<\/w:tr>).)*<\/w:tr>/gsu;
const ARTIST_IMAGE = "rIdArtistSign";
const OUR_IMAGE = "rIdOurSign";

type Parts = Map<string, Buffer>;

function readTemplate(version: number): Parts {
  const body = TRANSFER_CONTRACT_TEMPLATES[version];
  if (!body) throw new Error(`No transfer contract template ${version}`);
  const zip = XLSX.CFB.read(Buffer.from(body, "base64"), { type: "buffer" });
  const parts: Parts = new Map();
  (zip.FullPaths as string[]).forEach((name, index) => {
    const entry = zip.FileIndex[index];
    if (!name.endsWith("/") && entry.content) parts.set(name.replace(/^Root Entry\//u, ""), Buffer.from(entry.content as Uint8Array));
  });
  return parts;
}

function fill(input: TransferContractInput): Parts {
  const parts = readTemplate(input.template);
  const { party } = input;
  const values: Record<string, string> = {
    NO: input.number,
    DATE: longDate(input.date),
    MAIN_NO: String(input.mainNumber),
    MAIN_DATE: shortDate(input.mainDate),
    WHO: whoSigns(party),
    NAME: party.fullName,
    SHORT: shortName(party.fullName),
    EMAIL: party.email
  };
  const put = (xml: string, map: Record<string, string>) => xml.replace(/\{\{([A-Z_]+)\}\}/gu, (mark, name: string) => (name in map ? escapeXml(map[name]) : mark));

  let picture = 100;
  const sign = (xml: string, width: number, height: number, line: string) =>
    xml
      .replace(/<w:t(?: [^>]*)?>\{\{SIGN\}\}<\/w:t>/gu, () => (input.artistSignature ? drawing(ARTIST_IMAGE, input.artistSignature, width, height, (picture += 1)) : `<w:t>${line}</w:t>`))
      .replace(/<w:t(?: [^>]*)?>\{\{SIGN_US\}\}<\/w:t>/gu, () => (input.ourSignature ? drawing(OUR_IMAGE, input.ourSignature, width, height, (picture += 1)) : `<w:t>${line}</w:t>`));

  const tracks = input.releases.flatMap((release) => release.tracks.map((track) => ({ release, track })));
  let xml = parts.get("word/document.xml")!.toString("utf8");
  xml = xml.replace(ROW, (row) =>
    row.includes("{{TITLE}}")
      ? tracks
          .map(({ release, track }, index) =>
            put(row, {
              N: `${index + 1}.`,
              TITLE: track.title,
              MUSIC: track.musicAuthors,
              LYRICS: track.lyricsAuthors,
              ARTIST: track.artist,
              PRODUCER: track.producer,
              COPY: String(track.copyrightShare),
              RELATED: String(track.relatedShare),
              YEAR: String(track.year ?? release.releaseDate.slice(0, 4))
            })
          )
          .join("")
      : row
  );
  xml = xml.replace(PARAGRAPH, (paragraph) => (paragraph.includes("{{REQ}}") ? requisites(party).map((line) => put(paragraph, { REQ: line })).join("") : paragraph));
  parts.set("word/document.xml", Buffer.from(sign(put(xml, values), 1_250_000, 460_000, "____________________"), "utf8"));
  parts.set("word/footer1.xml", Buffer.from(sign(parts.get("word/footer1.xml")!.toString("utf8"), 830_000, 306_000, "______________"), "utf8"));

  const pictures = [
    [ARTIST_IMAGE, "artist-signature.png", input.artistSignature],
    [OUR_IMAGE, "our-signature.png", input.ourSignature]
  ] as const;
  const relations = pictures.flatMap(([id, file, png]) => {
    if (!png) return [];
    parts.set(`word/media/${file}`, png);
    return [`<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${file}"/>`];
  });
  const documentRels = parts.get("word/_rels/document.xml.rels")!.toString("utf8");
  parts.set("word/_rels/document.xml.rels", Buffer.from(documentRels.replace("</Relationships>", `${relations.join("")}</Relationships>`), "utf8"));
  if (relations.length > 0) {
    parts.set(
      "word/_rels/footer1.xml.rels",
      Buffer.from(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${relations.join("")}</Relationships>`, "utf8")
    );
  }
  return parts;
}

export function buildTransferContractDocx(input: TransferContractInput): Buffer {
  const zip = XLSX.CFB.utils.cfb_new();
  for (const [name, content] of fill(input)) XLSX.CFB.utils.cfb_add(zip, name, content);
  return Buffer.from(XLSX.CFB.write(zip, { type: "buffer", fileType: "zip", compression: true }) as Buffer);
}

/** Word's automatic numbers («13.», «•») that are not in the text itself. */
function numbering(xml: string) {
  const abstracts = new Map([...xml.matchAll(/<w:abstractNum [^>]*w:abstractNumId="(\d+)".*?<\/w:abstractNum>/gsu)].map((m) => [m[1], m[0]]));
  const lists = new Map([...xml.matchAll(/<w:num [^>]*w:numId="(\d+)"[^>]*>.*?<w:abstractNumId w:val="(\d+)"/gsu)].map((m) => [m[1], m[2]]));
  const counters = new Map<string, number[]>();
  return (paragraph: string): string => {
    const at = /<w:numPr><w:ilvl w:val="(\d+)"\/><w:numId w:val="(\d+)"\/>/u.exec(paragraph);
    const abstractId = at ? lists.get(at[2]) : undefined;
    if (!at || abstractId === undefined) return "";
    const level = Number(at[1]);
    const levels = [...(abstracts.get(abstractId) ?? "").matchAll(/<w:lvl w:ilvl="(\d+)".*?<\/w:lvl>/gsu)].map((m) => m[0]);
    const read = (index: number, tag: string) => new RegExp(`<w:${tag} w:val="([^"]*)"`, "u").exec(levels[index] ?? "")?.[1];
    const counts = counters.get(at[2]) ?? [];
    counts[level] = (counts[level] ?? Number(read(level, "start") ?? 1) - 1) + 1;
    counts.length = level + 1;
    counters.set(at[2], counts);
    if (read(level, "numFmt") === "bullet") return "• ";
    return `${(read(level, "lvlText") ?? "%1.").replace(/%(\d)/gu, (_, n: string) => String(counts[Number(n) - 1] ?? 1))} `;
  };
}

/** The same document for the screen: its paragraphs, tables and signatures, without Word's page layout. */
export function buildTransferContractHtml(input: TransferContractInput): string {
  const parts = fill(input);
  const xml = parts.get("word/document.xml")!.toString("utf8");
  const number = numbering(parts.get("word/numbering.xml")!.toString("utf8"));
  const image = (file: string) => `data:image/png;base64,${parts.get(`word/media/${file}`)?.toString("base64") ?? ""}`;

  const paragraph = (source: string) => {
    const align = /<w:jc w:val="(center|right|end)"/u.exec(source)?.[1];
    const runs = [...source.matchAll(/<w:r[ >](?:(?!<\/w:r>).)*<\/w:r>/gsu)].map(([run]) => {
      const inner = [...run.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>|<w:(tab|br)\b[^>]*\/>|r:embed="(\w+)"/gu)]
        .map(([, text, mark, relId]) => (relId ? `<img src="${image(relId === ARTIST_IMAGE ? "artist-signature.png" : "our-signature.png")}" alt="Подпись">` : mark === "br" ? "<br>" : mark === "tab" ? " " : text))
        .join("");
      return /<w:b\/>|<w:b w:val="(?:1|true)"\/>/u.test(run) && inner ? `<b>${inner}</b>` : inner;
    });
    const text = runs.join("");
    return text.trim() ? `<p${align ? ` class="${align === "center" ? "c" : "r"}"` : ""}>${number(source)}${text}</p>` : "";
  };
  const paragraphs = (source: string) => [...source.matchAll(PARAGRAPH)].map(([item]) => paragraph(item)).join("");
  const table = (source: string) => {
    const rows = [...source.matchAll(ROW)].map(([row]) => `<tr>${[...row.matchAll(/<w:tc>(?:(?!<\/w:tc>).)*<\/w:tc>/gsu)].map(([cell]) => `<td>${paragraphs(cell)}</td>`).join("")}</tr>`);
    return `<div class="t"><table class="${/<td>(?:(?!<\/tr>).)*(?:<td>.*){3}/su.test(rows[0] ?? "") ? "list" : "sides"}">${rows.join("")}</table></div>`;
  };
  const body = [...xml.matchAll(/<w:tbl>.*?<\/w:tbl>|<w:p[ >](?:(?!<\/w:p>).)*<\/w:p>/gsu)].map(([block]) => (block.startsWith("<w:tbl>") ? table(block) : paragraph(block))).join("\n");

  return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Договор № ${escapeXml(input.number)}</title><style>
:root{color-scheme:light}body{margin:0;background:#fff;color:#1a1a1f;font:14px/1.55 "Times New Roman",Times,serif}main{max-width:820px;margin:0 auto;padding:32px 24px 56px}
p{margin:0 0 7px;overflow-wrap:anywhere}.c{text-align:center}.r{text-align:right}img{max-width:150px;max-height:54px;vertical-align:middle}
.t{overflow-x:auto;margin:14px 0}table{border-collapse:collapse;width:100%}td{vertical-align:top;padding:6px 8px}.sides td{width:50%}.list{min-width:720px;font-size:12px}.list td{border:1px solid #9a9aa3}.list p{margin:0;overflow-wrap:normal}
.note{font-family:Arial,sans-serif;font-size:12.5px;color:#62626c;border-top:1px solid #dcdce2;margin-top:28px;padding-top:14px}</style></head><body><main>${body}<p class="note">В файле Word подписи сторон стоят и внизу каждой страницы.</p></main></body></html>`;
}

export function transferContractResponse(file: { body: Buffer | string; fileName: string }, format: "docx" | "html"): Response {
  const headers: Record<string, string> = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
  if (format === "html") return new Response(file.body as string, { headers: { ...headers, "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": "default-src 'none'; img-src data:; style-src 'unsafe-inline'" } });
  return new Response(new Uint8Array(file.body as Buffer), {
    headers: {
      ...headers,
      "Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "Content-Disposition": `attachment; filename="dogovor-perenos.docx"; filename*=UTF-8''${encodeURIComponent(file.fileName)}`
    }
  });
}

export async function readOurSignature(): Promise<Buffer | null> {
  return readFile(path.join(process.cwd(), "public", "docs", "licensee-signature-act.png")).catch(() => null);
}

export function transferContractFileName(number: string, fullName: string): string {
  return `Договор на перенос № ${number.replace("/", "-")} ${shortName(fullName)}.docx`.replace(/[\\/:*?"<>|]+/gu, " ");
}
