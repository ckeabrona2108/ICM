import { deflateRawSync } from "node:zlib";

/**
 * A small writer for formatted Excel files (the xlsx package we have writes no colours or fonts):
 * inline text, numbers, dates and formulas, a frozen header, filters and column widths.
 */

export type XlsxStyle = "text" | "bold" | "title" | "muted" | "header" | "headerRight" | "count" | "money" | "date" | "totalText" | "totalCount" | "totalMoney" | "trackText" | "trackCount" | "trackMoney" | "nested" | "logoTitle";
export type XlsxCell = { value: string | number | null; style: XlsxStyle; /** Shown value is `value`; Excel recounts it. */ formula?: string };
export type XlsxSheet = {
  name: string;
  widths: number[];
  rows: XlsxCell[][];
  /** Rows that stay in place while scrolling. */
  frozenRows?: number;
  /** 1-based row of the header the filter buttons belong to. */
  filterRow?: number;
  /** By row: 1 and 2 fold under the row above with Excel's +/− buttons. */
  levels?: number[];
};
/** A PNG drawn at the top left of every sheet, over the first row; sizes in pixels. */
export type XlsxLogo = { png: Buffer; width: number; height: number };

const STYLE_ORDER: XlsxStyle[] = ["text", "bold", "title", "muted", "header", "headerRight", "count", "money", "date", "totalText", "totalCount", "totalMoney", "trackText", "trackCount", "trackMoney", "nested", "logoTitle"];

const xf = (font: number, fill: number, border: number, format: number, align = "") =>
  `<xf numFmtId="${format}" fontId="${font}" fillId="${fill}" borderId="${border}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"${align}/></xf>`;

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="dd\\.mm\\.yyyy"/></numFmts><fonts count="5"><font><sz val="10"/><color rgb="FF1D1D22"/><name val="Arial"/></font><font><b/><sz val="10"/><color rgb="FF1D1D22"/><name val="Arial"/></font><font><b/><sz val="15"/><color rgb="FF1D1D22"/><name val="Arial"/></font><font><sz val="10"/><color rgb="FF73737D"/><name val="Arial"/></font><font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Arial"/></font></fonts><fills count="5"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF242428"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFEEEAFE"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF6F6F8"/></patternFill></fill></fills><borders count="2"><border/><border><left/><right/><top/><bottom style="thin"><color rgb="FFE4E4EA"/></bottom><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${STYLE_ORDER.length}">${[
  xf(0, 0, 1, 0),
  xf(1, 0, 1, 0),
  xf(2, 0, 0, 0),
  xf(3, 0, 0, 0),
  xf(4, 2, 0, 0, ' wrapText="1"'),
  xf(4, 2, 0, 0, ' horizontal="right" wrapText="1"'),
  xf(0, 0, 1, 3),
  xf(0, 0, 1, 4),
  xf(0, 0, 1, 164, ' horizontal="left"'),
  xf(1, 3, 0, 0),
  xf(1, 3, 0, 3),
  xf(1, 3, 0, 4),
  xf(1, 4, 1, 0, ' indent="1"'),
  xf(1, 4, 1, 3),
  xf(1, 4, 1, 4),
  xf(0, 0, 1, 0, ' indent="3"'),
  xf(2, 0, 0, 0)
].join("")}</cellXfs></styleSheet>`;

const escapeXml = (value: string) =>
  // eslint-disable-next-line no-control-regex
  value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/gu, "").replace(/&/gu, "&amp;").replace(/</gu, "&lt;").replace(/>/gu, "&gt;").replace(/"/gu, "&quot;");

export function columnLetter(index: number): string {
  let letters = "";
  for (let rest = index + 1; rest > 0; rest = Math.floor((rest - 1) / 26)) letters = String.fromCharCode(65 + ((rest - 1) % 26)) + letters;
  return letters;
}

/** 2025-04-01 as Excel's day number. */
export function excelDay(iso: string): number {
  return Math.round((Date.parse(`${iso}T00:00:00.000Z`) - Date.UTC(1899, 11, 30)) / 86_400_000);
}

function sheetXml(sheet: XlsxSheet, active: boolean, logo: boolean): string {
  const rows = sheet.rows
    .map((cells, rowIndex) => {
      const row = rowIndex + 1;
      const body = cells
        .map((cell, columnIndex) => {
          const ref = `${columnLetter(columnIndex)}${row}`;
          const style = STYLE_ORDER.indexOf(cell.style);
          if (cell.value === null || cell.value === "") return `<c r="${ref}" s="${style}"/>`;
          if (typeof cell.value === "number") return `<c r="${ref}" s="${style}">${cell.formula ? `<f>${escapeXml(cell.formula)}</f>` : ""}<v>${cell.value}</v></c>`;
          return `<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(cell.value.slice(0, 32000))}</t></is></c>`;
        })
        .join("");
      const height = cells[0]?.style === "logoTitle" ? 50 : cells[0]?.style === "title" ? 26 : cells[0]?.style === "header" ? 30 : 18;
      return `<row r="${row}" ht="${height}" customHeight="1"${sheet.levels?.[rowIndex] ? ` outlineLevel="${sheet.levels[rowIndex]}"` : ""}>${body}</row>`;
    })
    .join("");
  const last = `${columnLetter(sheet.widths.length - 1)}${Math.max(1, sheet.rows.length)}`;
  const pane = sheet.frozenRows ? `<pane ySplit="${sheet.frozenRows}" topLeftCell="A${sheet.frozenRows + 1}" activePane="bottomLeft" state="frozen"/>` : "";
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheetPr><outlinePr summaryBelow="0"/><pageSetUpPr fitToPage="1"/></sheetPr><dimension ref="A1:${last}"/><sheetViews><sheetView showGridLines="0"${active ? ' tabSelected="1"' : ""} workbookViewId="0">${pane}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="18"${sheet.levels ? ' outlineLevelRow="2"' : ""}/><cols>${sheet.widths
    .map((width, index) => `<col min="${index + 1}" max="${index + 1}" width="${width}" customWidth="1"/>`)
    .join("")}</cols><sheetData>${rows}</sheetData>${sheet.filterRow ? `<autoFilter ref="A${sheet.filterRow}:${last}"/>` : ""}<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>${logo ? '<drawing r:id="rId1"/>' : ""}</worksheet>`;
}

const CRC_TABLE = Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit += 1) value = value & 1 ? (value >>> 1) ^ 0xedb88320 : value >>> 1;
  return value >>> 0;
});
function crc32(bytes: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ byte) & 0xff];
  return (crc ^ 0xffffffff) >>> 0;
}

function zip(files: Array<{ name: string; content: string | Buffer }>): Buffer {
  const parts: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const file of files) {
    const name = Buffer.from(file.name, "utf8");
    const raw = typeof file.content === "string" ? Buffer.from(file.content, "utf8") : file.content;
    const packed = deflateRawSync(raw);
    const common = Buffer.alloc(26);
    common.writeUInt16LE(20, 0);
    common.writeUInt16LE(0x0800, 2);
    common.writeUInt16LE(8, 4);
    common.writeUInt16LE(0, 6);
    common.writeUInt16LE(0x5a21, 8);
    common.writeUInt32LE(crc32(raw), 10);
    common.writeUInt32LE(packed.length, 14);
    common.writeUInt32LE(raw.length, 18);
    common.writeUInt16LE(name.length, 22);
    const local = Buffer.concat([Buffer.from([0x50, 0x4b, 3, 4]), common, name, packed]);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(offset, 10);
    directory.push(Buffer.concat([Buffer.from([0x50, 0x4b, 1, 2, 20, 0]), common, tail, name]));
    parts.push(local);
    offset += local.length;
  }
  const central = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(central.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, central, end]);
}

export function writeXlsx(sheets: XlsxSheet[], logo: XlsxLogo | null = null): Buffer {
  const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const type = "application/vnd.openxmlformats-officedocument.spreadsheetml";
  const filters = sheets
    .map((sheet, index) => (sheet.filterRow ? `<definedName name="_xlnm._FilterDatabase" localSheetId="${index}" hidden="1">'${sheet.name.replace(/'/gu, "''")}'!$A$${sheet.filterRow}:$${columnLetter(sheet.widths.length - 1)}$${sheet.rows.length}</definedName>` : ""))
    .join("");
  const drawing = logo
    ? `${head}<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><xdr:oneCellAnchor><xdr:from><xdr:col>0</xdr:col><xdr:colOff>57150</xdr:colOff><xdr:row>0</xdr:row><xdr:rowOff>57150</xdr:rowOff></xdr:from><xdr:ext cx="${Math.round(logo.width * 9525)}" cy="${Math.round(logo.height * 9525)}"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="2" name="Logo" descr="ICECREAMMUSIC"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr><xdr:blipFill><a:blip xmlns:r="${rel}" r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${Math.round(logo.width * 9525)}" cy="${Math.round(logo.height * 9525)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor></xdr:wsDr>`
    : "";
  const logoFiles = logo
    ? [
        { name: "xl/media/logo.png", content: logo.png },
        ...sheets.flatMap((_, index) => [
          { name: `xl/worksheets/_rels/sheet${index + 1}.xml.rels`, content: `${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${rel}/drawing" Target="../drawings/drawing${index + 1}.xml"/></Relationships>` },
          { name: `xl/drawings/drawing${index + 1}.xml`, content: drawing },
          { name: `xl/drawings/_rels/drawing${index + 1}.xml.rels`, content: `${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${rel}/image" Target="../media/logo.png"/></Relationships>` }
        ])
      ]
    : [];
  return zip([
    { name: "[Content_Types].xml", content: `${head}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/xl/workbook.xml" ContentType="${type}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${type}.styles+xml"/>${sheets.map((_, index) => `<Override PartName="/xl/worksheets/sheet${index + 1}.xml" ContentType="${type}.worksheet+xml"/>${logo ? `<Override PartName="/xl/drawings/drawing${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>` : ""}`).join("")}</Types>` },
    { name: "_rels/.rels", content: `${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
    { name: "xl/workbook.xml", content: `${head}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${rel}"><sheets>${sheets.map((sheet, index) => `<sheet name="${escapeXml(sheet.name)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`).join("")}</sheets>${filters ? `<definedNames>${filters}</definedNames>` : ""}<calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>` },
    { name: "xl/_rels/workbook.xml.rels", content: `${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, index) => `<Relationship Id="rId${index + 1}" Type="${rel}/worksheet" Target="worksheets/sheet${index + 1}.xml"/>`).join("")}<Relationship Id="rId${sheets.length + 1}" Type="${rel}/styles" Target="styles.xml"/></Relationships>` },
    { name: "xl/styles.xml", content: STYLES },
    ...sheets.map((sheet, index) => ({ name: `xl/worksheets/sheet${index + 1}.xml`, content: sheetXml(sheet, index === 0, Boolean(logo)) })),
    ...logoFiles
  ]);
}
