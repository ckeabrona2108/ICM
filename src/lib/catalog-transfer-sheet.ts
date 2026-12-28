/**
 * The transfer sheet, one format for everybody («Перенос 2.xlsx»): nine header rows, then one row
 * per track in 28 columns, plus the «Список» sheet for the drop-downs. The artist downloads it
 * blank, the admin downloads it filled in for Zvonko. SheetJS can't write styles, so the file is
 * put together from the original's own XML (catalog-transfer-template.ts).
 */
import * as XLSX from "xlsx";

import {
  TRANSFER_CODE_COLUMN,
  SHEET_ORDER,
  TRANSFER_HINTS,
  TRANSFER_IMPRINT,
  TRANSFER_LANGUAGES,
  TRANSFER_MAX_ARTIST_LINKS,
  TRANSFER_NO_CLIP,
  TRANSFER_SHEET_COLUMNS,
  TRANSFER_TERRITORIES,
  isTransferPending,
  transferSheetRow,
  type CatalogTransferRelease,
  type CatalogTransferRequest,
  type CatalogTransferTrack,
  type TransferArtistLinks
} from "@/lib/catalog-transfer-shared";
import {
  TEMPLATE_COLS,
  TEMPLATE_HEAD_ROWS,
  TEMPLATE_LIST_COLS,
  TEMPLATE_LIST_ROWS,
  TEMPLATE_MERGES,
  TEMPLATE_STYLES,
  TEMPLATE_THEME
} from "@/lib/catalog-transfer-template";

/** Header lines naming the distributors: only in the admin's file, the artist doesn't see them. */
const DISTRIBUTOR_LINES = { C2: "Zvonko: Локальные витрины, локальные витрины (Весь мир)", C3: "Gosilk: Нет" };

const FIRST_ROW = 10;
const BLANK_ROWS = 300;
/** Cell styles of the original's rows, A…AG; ISRC and UPC are text so that Excel keeps every digit. */
const ROW_STYLES = [36, 37, 37, 38, 37, 38, 37, 39, 37, 36, 38, 37, 38, 40, 40, 42, 37, 37, 37, 37, 37, 43, 43, 42, 43, 43, 37, 39, 36, 36, 36, 36, 44];
/** Text columns' widths in characters, for the row height. */
const WRAP_WIDTHS: Record<number, number> = { 1: 24, 2: 13, 4: 10, 8: 11, 16: 12, 17: 9, 18: 9, 19: 9, 20: 10 };

type Cell = string | number | null | undefined;

/** «2025-10-03» → Excel's day number. */
function excelDate(iso: string): number | string {
  const time = Date.parse(`${iso}T00:00:00Z`);
  return Number.isFinite(time) ? Math.round((time - Date.UTC(1899, 11, 30)) / 86_400_000) : iso;
}

const DATE_COLUMNS = [7, 27];

/** What Zvonko still has to move: nothing taken out, and nothing that arrived while others are awaited. */
function releasesToSend(request: CatalogTransferRequest) {
  const pending = request.releases.filter(isTransferPending);
  return pending.length > 0 ? pending : request.releases.filter((release) => !release.skipped);
}

/** Track rows of the sheet, one or more requests together. */
export function buildTransferSheetRows(requests: CatalogTransferRequest[], codes?: ReadonlyMap<string, string>): Cell[][] {
  return requests
    .flatMap((request) => releasesToSend(request).map((release) => ({ request, release })))
    .flatMap(({ request, release }, r) =>
      release.tracks.map((track, t) =>
        transferSheetRow(release, track, r, t).map((cell, col) => {
          if (col === TRANSFER_CODE_COLUMN) return codes?.get(`${request.id}:${track.isrc}`) ?? "";
          return DATE_COLUMNS.includes(col) ? excelDate(String(cell)) : cell;
        })
      )
    );
}

function escapeXml(value: string): string {
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/gu, "")
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;");
}

function cellXml(ref: string, style: number | string, value: Cell): string {
  if (value === null || value === undefined || value === "") return `<c r="${ref}" s="${style}"/>`;
  if (typeof value === "number") return Number.isFinite(value) ? `<c r="${ref}" s="${style}"><v>${value}</v></c>` : `<c r="${ref}" s="${style}"/>`;
  return `<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`;
}

function rowHeight(cells: Cell[]): number {
  const lines = Object.entries(WRAP_WIDTHS).map(([col, width]) => Math.ceil(String(cells[Number(col)] ?? "").length / width));
  // Excel's limit is 409.
  return Math.min(409, Math.max(36, Math.max(1, ...lines) * 11 + 4));
}

function rowXml(row: number, cells: Cell[]): string {
  const body = ROW_STYLES.map((style, col) => cellXml(`${XLSX.utils.encode_col(col)}${row}`, style, cells[col])).join("");
  return `<row r="${row}" ht="${rowHeight(cells)}" customHeight="1">${body}</row>`;
}

/** Puts values into cells of the header rows, keeping their style. */
function fillHead(values: Record<string, string>): string {
  return Object.entries(values).reduce(
    (xml, [ref, value]) => xml.replace(new RegExp(`<c r="${ref}" s="(\\d+)"(?:/>| t="inlineStr">.*?</c>)`, "u"), (_, style: string) => cellXml(ref, style, value)),
    TEMPLATE_HEAD_ROWS
  );
}

function artistLinkCells(links: TransferArtistLinks[]): Record<string, string> {
  const out: Record<string, string> = {};
  links.slice(0, TRANSFER_MAX_ARTIST_LINKS).forEach((item, index) => {
    const col = XLSX.utils.encode_col(2 + index);
    Object.assign(out, { [`${col}4`]: item.artist, [`${col}5`]: item.vk, [`${col}6`]: item.apple, [`${col}7`]: item.spotify });
  });
  return out;
}

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const MAIN = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
const OFFICE_REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PACKAGE = "http://schemas.openxmlformats.org/package/2006";
const CONTENT = "application/vnd.openxmlformats-officedocument";

function worksheet(cols: string, rows: string, tail = ""): string {
  return `${XML}<worksheet ${MAIN}><sheetViews><sheetView showGridLines="0" workbookViewId="0"/></sheetViews><sheetFormatPr defaultColWidth="12.63" defaultRowHeight="15"/>${cols}<sheetData>${rows}</sheetData>${tail}</worksheet>`;
}

/** The original's «Список» sheet has 53 rows; languages it lacks (Zvonko's form knows more) go below. */
const LIST_ROWS = 53;
const MORE_LANGUAGES = TRANSFER_LANGUAGES.filter((item) => !TEMPLATE_LIST_ROWS.includes(`>${item}<`));
const LAST_LANGUAGE = LIST_ROWS + MORE_LANGUAGES.length;

function moreLanguageRows(): string {
  return MORE_LANGUAGES.map((item, index) => {
    const r = LIST_ROWS + 1 + index;
    return `<row r="${r}" ht="27.75" customHeight="1"><c r="A${r}" s="63" t="inlineStr"><is><t xml:space="preserve">${escapeXml(item)}</t></is></c><c r="B${r}" s="66"/><c r="C${r}" s="66"/></row>`;
  }).join("");
}

/** Lists for the columns that have them; with prompts, also a hint on every cell the artist clicks. */
function validations(lastRow: number, prompts: boolean): string {
  const lists: Record<string, string> = { D: "'Список'!$B$1:$B$5", L: "'Список'!$C$1:$C$2", M: `'Список'!$A$1:$A$${LAST_LANGUAGE}`, AA: "'Список'!$C$1:$C$2" };
  const attr = (value: string) => escapeXml(value).replace(/"/gu, "&quot;");
  const items = SHEET_ORDER.flatMap((field, index) => {
    const col = XLSX.utils.encode_col(index);
    const source = lists[col];
    if (!source && !prompts) return [];
    const { hint, example } = field ? TRANSFER_HINTS[field] : { hint: "Не заполняйте: поставим сами.", example: "" };
    const prompt = prompts ? ` showInputMessage="1" promptTitle="${attr(TRANSFER_SHEET_COLUMNS[index])}" prompt="${attr(sheetPrompt(hint, example))}"` : "";
    const range = `sqref="${col}${FIRST_ROW}:${col}${lastRow}"`;
    return source
      ? `<dataValidation type="list" allowBlank="1" showErrorMessage="1"${prompt} ${range}><formula1>${source}</formula1></dataValidation>`
      : `<dataValidation allowBlank="1"${prompt} ${range}/>`;
  });
  return `<dataValidations count="${items.length}">${items.join("")}</dataValidations>`;
}

/** Excel cuts a prompt at 255 characters: the example goes only if it fits. */
export function sheetPrompt(hint: string, example: string): string {
  const full = example ? `${hint} Например: ${example}` : hint;
  return full.length <= 255 ? full : hint;
}

/** The empty corner above «II. Трек-лист»: wrapped, left-aligned text (a style added after the original's 67). */
const NOTE_STYLE = 67;
const NOTE_XF =
  '<xf borderId="6" fillId="4" fontId="4" numFmtId="0" xfId="0" applyAlignment="1" applyBorder="1" applyFill="1" applyFont="1"><alignment horizontal="left" vertical="center" wrapText="1" indent="1"/></xf>';
const HOW_TO = [
  "Как заполнить",
  "1. Пишите с 10-й строки. Одна строка — один трек.",
  "2. В синей части данные релиза. Если в релизе несколько треков, повторите их в каждой строке: UPC, название, импринт и остальное должны совпадать.",
  "3. В оранжевой части данные трека. ISRC у каждого трека свой.",
  "4. Нажмите на ячейку: появится подсказка. Готовый образец на листе «Пример».",
  "5. №, ПО КОД не заполняйте. Год выпуска, общий объем и начало действия прав можно оставить пустыми: поставим дату выпуска и 100."
].join("\n");

function exampleRows(): Cell[][] {
  const track = (over: Partial<CatalogTransferTrack>): CatalogTransferTrack => ({
    isrc: "", title: "", artist: "Alex Wave", producer: "Петров Пётр Петрович", language: TRANSFER_LANGUAGES[0], clip: TRANSFER_NO_CLIP, hasLyrics: true,
    musicAuthors: "Иванов Иван Иванович", lyricsAuthors: "Петров Пётр Петрович", explicit: false, copyrightShare: 100, relatedShare: 100, ...over
  });
  const release = (over: Partial<CatalogTransferRelease>): CatalogTransferRelease => ({
    upc: "", title: "", artist: "Alex Wave", type: "Single", genre: "Hip-Hop", subgenre: "", imprint: TRANSFER_IMPRINT, territories: TRANSFER_TERRITORIES, releaseDate: "2025-10-03", tracks: [], ...over
  });
  const releases = [
    release({ title: "Город", upc: "5069999000021", tracks: [track({ isrc: "RUZZZ2500003", title: "Город", clip: "00:00:45 / 00:00:45", explicit: true })] }),
    release({
      title: "Полночь", upc: "5069999000014", type: "Maxi-Single", genre: "Russian Pop", imprint: "Moon Records", releaseDate: "2024-05-17",
      tracks: [track({ isrc: "RUZZZ2500001", title: "Рассвет" }), track({ isrc: "RUZZZ2500002", title: "Закат", artist: "Alex Wave, Гость", lyricsAuthors: "Петров Пётр Петрович, Сидорова Анна Олеговна" })]
    }),
    release({ title: "Волны", upc: "5069999000038", genre: "Instrumental", releaseDate: "2025-02-14", tracks: [track({ isrc: "RUZZZ2500004", title: "Волны", lyricsAuthors: "Без слов", hasLyrics: false })] })
  ];
  return buildTransferSheetRows([{ releases } as CatalogTransferRequest]);
}

function buildWorkbook(head: string, rows: Cell[][], example?: Cell[][]): Buffer {
  const lastRow = FIRST_ROW + rows.length - 1;
  const files: Record<string, string> = {
    "[Content_Types].xml": `${XML}<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${CONTENT}.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${CONTENT}.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="${CONTENT}.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="${CONTENT}.spreadsheetml.styles+xml"/><Override PartName="/xl/theme/theme1.xml" ContentType="${CONTENT}.theme+xml"/></Types>`,
    "_rels/.rels": `${XML}<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${OFFICE_REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    "xl/workbook.xml": `${XML}<workbook ${MAIN} xmlns:r="${OFFICE_REL}"><sheets><sheet name="Перенос релизов" sheetId="1" r:id="rId1"/><sheet name="Список" sheetId="2" r:id="rId2"/></sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `${XML}<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${OFFICE_REL}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${OFFICE_REL}/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Type="${OFFICE_REL}/styles" Target="styles.xml"/><Relationship Id="rId4" Type="${OFFICE_REL}/theme" Target="theme/theme1.xml"/></Relationships>`,
    "xl/styles.xml": TEMPLATE_STYLES.replace(/<cellXfs(?: count="\d+")?>/u, `<cellXfs count="${NOTE_STYLE + 1}">`).replace("</cellXfs>", `${NOTE_XF}</cellXfs>`),
    "xl/theme/theme1.xml": TEMPLATE_THEME,
    "xl/worksheets/sheet1.xml": worksheet(TEMPLATE_COLS, head + rows.map((cells, i) => rowXml(FIRST_ROW + i, cells)).join(""), TEMPLATE_MERGES + validations(lastRow, Boolean(example))),
    "xl/worksheets/sheet2.xml": worksheet(TEMPLATE_LIST_COLS, TEMPLATE_LIST_ROWS + moreLanguageRows())
  };
  if (example) {
    const part = "worksheets/sheet3.xml";
    files[`xl/${part}`] = worksheet(TEMPLATE_COLS, head + example.map((cells, i) => rowXml(FIRST_ROW + i, cells)).join(""), TEMPLATE_MERGES);
    files["[Content_Types].xml"] = files["[Content_Types].xml"].replace("</Types>", `<Override PartName="/xl/${part}" ContentType="${CONTENT}.spreadsheetml.worksheet+xml"/></Types>`);
    files["xl/workbook.xml"] = files["xl/workbook.xml"].replace("</sheets>", '<sheet name="Пример" sheetId="3" r:id="rId5"/></sheets>');
    files["xl/_rels/workbook.xml.rels"] = files["xl/_rels/workbook.xml.rels"].replace("</Relationships>", `<Relationship Id="rId5" Type="${OFFICE_REL}/worksheet" Target="${part}"/></Relationships>`);
  }
  const zip = XLSX.CFB.utils.cfb_new();
  for (const [path, content] of Object.entries(files)) XLSX.CFB.utils.cfb_add(zip, path, Buffer.from(content, "utf8"));
  return Buffer.from(XLSX.CFB.write(zip, { type: "buffer", fileType: "zip", compression: true }) as Buffer);
}

/** The filled-in sheet for Zvonko. Admin only. `codes`: «request id:ISRC» → GUT for the «ПО КОД» column. */
export function buildTransferSheet(requests: CatalogTransferRequest[], codes?: ReadonlyMap<string, string>): Buffer {
  const links = requests.flatMap((request) => request.artistLinks ?? []);
  return buildWorkbook(fillHead({ ...DISTRIBUTOR_LINES, ...artistLinkCells(links) }), buildTransferSheetRows(requests, codes));
}

/** The same sheet, blank, with hints and a filled-in example, for the artist. */
export function buildArtistTemplate(): Buffer {
  const head = TEMPLATE_HEAD_ROWS.replace(/<c r="J1" s="\d+"\/>/u, () => cellXml("J1", NOTE_STYLE, HOW_TO));
  return buildWorkbook(head, Array.from({ length: BLANK_ROWS }, () => []), exampleRows());
}

/** Sheet rows of an uploaded xlsx/csv: raw values, so that long codes and dates come through whole. */
export function readSheetRows(buffer: ArrayBuffer | Buffer): unknown[][] {
  const book = XLSX.read(buffer, { type: Buffer.isBuffer(buffer) ? "buffer" : "array", raw: true, cellDates: false });
  const sheet = book.Sheets[book.SheetNames[0]];
  if (!sheet) return [];
  return XLSX.utils.sheet_to_json(sheet, { header: 1, raw: true, defval: "", blankrows: false }) as unknown[][];
}
