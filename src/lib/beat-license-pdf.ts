import type { Content, TDocumentDefinitions, TableCell } from "pdfmake/interfaces";

import { BEAT_FILE_LABELS, licenseFiles, licenseTerms } from "@/lib/beat-store-shared";
import type { License } from "@/lib/partner-showcase-schema";

export type BeatLicenseInput = {
  number: string;
  /** When the files were delivered: the date of the agreement. */
  date: string;
  beatTitle: string;
  license: License;
  licensor: string;
  partnerName: string;
  licensee: string;
};

const allowed = (yes: boolean) => (yes ? "Разрешено" : "Не разрешено");

function russianDate(value: Date) {
  return value.toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Europe/Moscow" });
}

function years(count: number) {
  const last = count % 10;
  const teen = count % 100 >= 11 && count % 100 <= 14;
  return `${count} ${!teen && last === 1 ? "год" : !teen && last >= 2 && last <= 4 ? "года" : "лет"}`;
}

function table(rows: Array<[string, string]>, heading?: string): Content {
  const body: TableCell[][] = [];
  if (heading) body.push([{ text: heading, italics: true, color: "#666666", colSpan: 2 }, {}]);
  for (const [label, value] of rows) body.push([{ text: label }, { text: value, bold: true }]);
  return {
    table: { widths: ["58%", "42%"], body },
    layout: {
      hLineColor: () => "#9a9a9a", vLineColor: () => "#9a9a9a",
      fillColor: (row: number) => (row % 2 ? "#f6f6f6" : null),
      paddingTop: () => 4, paddingBottom: () => 4, paddingLeft: () => 8, paddingRight: () => 8
    },
    margin: [0, 0, 0, 14]
  };
}

/** The licence agreement, laid out like a beat licence: the parties, the track, the terms and the signatures. */
export function beatLicenseDocument(input: BeatLicenseInput): TDocumentDefinitions {
  const terms = licenseTerms(input.license);
  const files = licenseFiles(input.license).map((kind) => BEAT_FILE_LABELS[kind]).join(", ");
  const date = new Date(input.date);
  const until = terms.years ? new Date(date.getTime()) : null;
  if (until) until.setFullYear(until.getFullYear() + terms.years);
  const exclusive = Boolean(input.license.exclusive);
  const price = `${new Intl.NumberFormat("ru-RU").format(input.license.amount)} руб.`;

  return {
    pageSize: "A4",
    pageMargins: [56, 44, 56, 56],
    defaultStyle: { font: "Roboto", fontSize: 9.5, lineHeight: 1.2 },
    info: { title: `Лицензия ${input.number} — ${input.beatTitle}`, author: input.licensor, creator: "ICECREAMMUSIC" },
    footer: (page, pages) => ({
      columns: [
        { text: `Лицензиар: ____________     Лицензиат: ____________`, fontSize: 8, color: "#555555" },
        { text: `${input.number} · стр. ${page} из ${pages}`, alignment: "right", fontSize: 8, color: "#555555" }
      ],
      margin: [56, 24, 56, 0]
    }),
    content: [
      { text: "ЛИЦЕНЗИОННЫЙ ДОГОВОР", bold: true, fontSize: 14, alignment: "center" },
      { text: `«${input.license.title.toUpperCase()}» № ${input.number}`, bold: true, fontSize: 12, alignment: "center", margin: [0, 4, 0, 18] },
      { text: "УСЛОВИЯ ЛИЦЕНЗИИ", bold: true, alignment: "center", margin: [0, 0, 0, 8] },
      {
        text: [
          "Настоящий документ является лицензионным договором о предоставлении ",
          { text: exclusive ? "исключительной лицензии" : "неисключительной лицензии", bold: true },
          " на музыкальное произведение (инструментал, далее — «Трек»), заключённым между ",
          { text: input.licensor, bold: true }, ", далее — «Лицензиар», и ",
          { text: input.licensee || "покупателем", bold: true },
          ", далее — «Лицензиат», на условиях публичной оферты. Договор заключён с момента оплаты лицензионного вознаграждения ",
          `и подтверждения оплаты Лицензиаром ${russianDate(date)}.`
        ],
        alignment: "justify", margin: [0, 0, 0, 16]
      },
      { text: "1. Информация о Треке", bold: true, margin: [0, 0, 0, 6] },
      table([
        ["1.1. Наименование Трека", input.beatTitle],
        ["1.2. Автор (Лицензиар)", input.licensor],
        ["1.3. Формат и качество", files],
        ["1.4. Цена (лицензионное вознаграждение)", price]
      ]),
      { unbreakable: true, stack: [{ text: "2. Основные условия", bold: true, margin: [0, 0, 0, 6] }, table([
        ["2.1. Количество песен (мастер-треков)", String(terms.songs)],
        ["2.2. Сингл / альбом / микстейп", "Разрешено"],
        ["2.3. Саундтрек", allowed(terms.sync)],
        ["2.4. Максимальное количество экземпляров и прослушиваний (продажи, бесплатные копии, стриминг)",
          terms.copies ? new Intl.NumberFormat("ru-RU").format(terms.copies) : "Не ограничено"],
        ["2.5. Указание автора инструментала", terms.credit ? `Обязательно: «prod. by ${input.partnerName}»` : "Не обязательно"],
        ["2.6. Срок лицензии", until ? `${years(terms.years)}, до ${russianDate(until)}` : "На весь срок действия исключительного права"],
        ["2.7. Территория действия лицензии", "Весь мир"],
        ["2.8. Вид лицензии", exclusive
          ? "Исключительная: Трек снимается с продажи, новые лицензии на него не выдаются"
          : "Неисключительная: Лицензиар вправе выдавать лицензии на Трек другим лицам"]
      ], "Виды и способы использования")] },
      { unbreakable: true, stack: [{ text: "3. Синхронизация и публичное исполнение", bold: true, margin: [0, 0, 0, 6] }, table([
        ["3.1. Видеостриминг: YouTube, VK Видео и т. п.", "Разрешено"],
        ["3.2. Аудиостриминг: Яндекс Музыка, Apple Music, Spotify и т. п.", "Разрешено"],
        ["3.3. Видео для личного пользования", "Разрешено"],
        ["3.4. Музыкальный видеоклип, в том числе с ротацией на ТВ", allowed(terms.sync)],
        ["3.5. Телевизионное шоу", allowed(terms.sync)],
        ["3.6. Рекламный аудио- или видеоролик", allowed(terms.sync)],
        ["3.7. Кинофильм", allowed(terms.sync)],
        ["3.8. Видеоигра или приложение", allowed(terms.sync)],
        ["3.9. Публичное исполнение (концерт, выступление)", allowed(terms.performance)],
        ["3.10. Радиоротации", allowed(terms.performance)]
      ], "Виды и способы использования")] },
      { text: "4. Юридическое описание способов использования", bold: true, margin: [0, 4, 0, 6] },
      {
        text: `Лицензиат вправе создать на основе Трека ${terms.songs === 1 ? "одно производное произведение" : `до ${terms.songs} производных произведений`} — песню с текстом и вокалом (далее — «Песня») — и записать фонограмму её исполнения. Изменять сам Трек, кроме сведения и мастеринга Песни, без согласия Лицензиара нельзя. Песню можно использовать следующими способами в пределах условий разделов 2 и 3:`,
        alignment: "justify", margin: [0, 0, 0, 6]
      },
      {
        ul: [
          "воспроизведение Песни, в том числе запись на электронный носитель и в память ЭВМ;",
          "распространение экземпляров Песни (электронных копий) путём продажи или иного отчуждения;",
          "доведение Песни до всеобщего сведения на собственных сайтах Лицензиата и в сервисах третьих лиц для скачивания, аудио- и видеостриминга;",
          "иные способы, отмеченные в разделах 2 и 3 как разрешённые."
        ],
        margin: [8, 0, 0, 10]
      },
      {
        text: "Лицензиар гарантирует, что обладает правами на Трек и вправе предоставить лицензию на указанных условиях. Лицензиат не вправе перепродавать Трек отдельно от Песни, выдавать на него сублицензии или регистрировать Трек на своё имя в системах распознавания контента. " + (exclusive
          ? "Лицензия исключительная: с момента заключения договора Лицензиар не выдаёт лицензий на Трек другим лицам и снимает его с продажи. Лицензии, выданные до этого момента, сохраняют силу."
          : "Неисключительная лицензия не ограничивает Лицензиара в использовании Трека и выдаче лицензий другим лицам."),
        alignment: "justify", margin: [0, 0, 0, 8]
      },
      {
        text: "ICECREAMMUSIC предоставляет площадку для витрины и выдачи файлов и не является стороной настоящего договора. Расчёты и споры по договору — между Лицензиаром и Лицензиатом.",
        alignment: "justify", color: "#555555", fontSize: 9, margin: [0, 0, 0, 22]
      },
      {
        columns: [
          { stack: [{ text: "От имени Лицензиара:", margin: [0, 0, 0, 18] }, { text: `____________ ${input.licensor}` }] },
          { stack: [{ text: "От имени Лицензиата:", margin: [0, 0, 0, 18] }, { text: `____________ ${input.licensee || ""}` }, { text: russianDate(date), margin: [0, 6, 0, 0] }] }
        ],
        unbreakable: true
      }
    ]
  };
}

/** Renders the agreement with Roboto, which pdfmake ships and which has Cyrillic. */
export async function renderBeatLicense(input: BeatLicenseInput): Promise<Buffer> {
  const [{ default: PdfPrinter }, vfsModule] = await Promise.all([import("pdfmake"), import("pdfmake/build/vfs_fonts")]);
  const fonts = ((vfsModule as { default?: unknown }).default ?? vfsModule) as { pdfMake?: { vfs: Record<string, string> } } & Record<string, string>;
  const vfs: Record<string, string> = fonts.pdfMake?.vfs ?? fonts;
  const font = (name: string) => Buffer.from(vfs[name], "base64");
  const printer = new PdfPrinter({
    Roboto: {
      normal: font("Roboto-Regular.ttf"), bold: font("Roboto-Medium.ttf"),
      italics: font("Roboto-Italic.ttf"), bolditalics: font("Roboto-MediumItalic.ttf")
    }
  });
  const document = printer.createPdfKitDocument(beatLicenseDocument(input));
  const chunks: Buffer[] = [];
  return new Promise<Buffer>((resolve, reject) => {
    document.on("data", (chunk: Buffer) => chunks.push(chunk));
    document.on("end", () => resolve(Buffer.concat(chunks)));
    document.on("error", reject);
    document.end();
  });
}
