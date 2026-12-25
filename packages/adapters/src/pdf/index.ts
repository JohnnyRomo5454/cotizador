import {
  currencyNote,
  DOCUMENT_TEXT,
  formatCalendarDate,
  formatInstant,
  formatMoney,
  formatPercent,
  formatMeasure,
  SIGNATURE_HEIGHT,
  SIGNATURE_WIDTH,
  type CustomerDocument,
  type Signature,
} from "@ai-quotes/domain";
import { BOLD, REGULAR } from "./font-data.ts";
import { Font } from "./font.ts";
import { CONTENT_WIDTH, lineHeight, MARGIN, PAGE_HEIGHT, PAGE_WIDTH, Pages, SOFT, type TextStyle } from "./page.ts";
import { readPicture, type PdfPicture } from "./picture.ts";
import { pdfText, PdfWriter } from "./writer.ts";

/** One version of a quote, with nothing the customer may not see. */
export interface QuotePdf {
  readonly document: CustomerDocument;
  readonly sentAt: Date;
  /** The company's, to say when it was accepted. */
  readonly timeZone: string;
  readonly fingerprint: string;
  readonly acceptance: {
    readonly signerName: string | null;
    readonly signature: Signature | null;
    readonly acceptedAt: Date;
  } | null;
  readonly logo: { readonly bytes: Uint8Array; readonly type: string } | null;
}

export type RenderQuotePdf = (quote: QuotePdf) => Promise<Uint8Array>;

const LOGO_WIDTH = 150;
const LOGO_HEIGHT = 48;
const GAP = 12;
/** Descriptions always keep at least this much; the numbers get smaller instead. */
const MIN_ITEM_WIDTH = 190;

/**
 * Prints a version of a quote. The same quote gives the same bytes in a
 * browser and in Node.
 */
export const renderQuotePdf: RenderQuotePdf = async (quote) => {
  const logo = quote.logo === null ? null : await readPicture(quote.logo.bytes, quote.logo.type);
  const regular = new Font("F1", REGULAR);
  const bold = new Font("F2", BOLD);
  const pages = new Pages();
  layOut(pages, quote, { regular, bold }, logo);
  return assemble(pages, quote, [regular, bold], logo);
};

interface Fonts {
  readonly regular: Font;
  readonly bold: Font;
}

function layOut(pages: Pages, quote: QuotePdf, { regular, bold }: Fonts, logo: PdfPicture | null): void {
  const { document, acceptance } = quote;
  const hasChoice = acceptance !== null || document.lines.some((line) => line.optional && line.included);
  const { locale, currency, totals } = document;
  const t = DOCUMENT_TEXT[locale];
  const money = (cents: number) => formatMoney(cents, locale, currency);
  const body: TextStyle = { font: regular, size: 10 };
  const strong: TextStyle = { font: bold, size: 10 };
  const small: TextStyle = { font: regular, size: 9, color: SOFT };
  const right = PAGE_WIDTH - MARGIN;

  // Who it is from, and which quote it is.
  const top = pages.y;
  let nameLeft = MARGIN;
  if (logo !== null) {
    const scale = Math.min(LOGO_WIDTH / logo.width, LOGO_HEIGHT / logo.height);
    pages.picture("Logo", MARGIN, top, logo.width * scale, logo.height * scale);
    nameLeft += logo.width * scale + GAP;
  }
  const facts = [
    `${t.quote} #${String(document.number)}`,
    ...(document.version > 1 ? [t.version(document.version)] : []),
    ...(document.sentOn === null ? [] : [t.sentOn(formatCalendarDate(document.sentOn, locale))]),
    ...(document.validUntil === null ? [] : [t.validUntil(formatCalendarDate(document.validUntil, locale))]),
  ];
  let factsBottom = top;
  for (const [index, fact] of facts.entries()) {
    const style = index === 0 ? { ...strong, size: 13 } : small;
    pages.text(fact, right, factsBottom, { ...style, align: "right" });
    factsBottom += lineHeight(style.size);
  }
  const factsWidth = Math.max(...facts.map((fact, index) => (index === 0 ? bold : regular).width(fact, index === 0 ? 13 : 9)));
  const company: TextStyle = { font: bold, size: 15 };
  pages.paragraph(document.companyName, company, { x: nameLeft, width: right - factsWidth - 2 * GAP - nameLeft });
  pages.y = Math.max(pages.y, factsBottom, logo === null ? 0 : top + LOGO_HEIGHT) + 8;
  pages.rule(pages.y);
  pages.y += 14;

  pages.paragraph(t.preparedFor, small);
  pages.paragraph(document.customerName, strong);
  if (document.customerAddress !== "") pages.paragraph(document.customerAddress, body);
  pages.y += 10;
  pages.paragraph(document.title, { font: bold, size: 13 });
  pages.y += 6;

  // The numbers take the room they need, and the description gets the rest.
  const rows = document.lines.map((line) => ({
    line,
    quantity: formatMeasure(line.quantityThousandths, line.unit, locale),
    price: line.unitPriceCents === null ? t.priceToConfirm : money(line.unitPriceCents),
    amount: line.totalCents === null ? "—" : money(line.totalCents),
  }));
  const widest = (label: string, values: readonly string[]) =>
    Math.max(bold.width(label, 9), ...values.map((value) => regular.width(value, body.size)));
  const natural = [
    widest(t.quantity, rows.map((row) => row.quantity)),
    widest(t.price, rows.map((row) => row.price)),
    widest(t.amount, rows.map((row) => row.amount)),
  ] as const;
  const available = CONTENT_WIDTH - MIN_ITEM_WIDTH - 3 * GAP;
  const fit = Math.min(1, available / (natural[0] + natural[1] + natural[2]));
  const [, priceWidth, amountWidth] = [natural[0] * fit, natural[1] * fit, natural[2] * fit];
  const priceEnd = right - amountWidth - GAP;
  const quantityEnd = priceEnd - priceWidth - GAP;
  const itemWidth = quantityEnd - natural[0] * fit - GAP - MARGIN;

  const heading = () => {
    const style = { font: bold, size: 9 * Math.min(1, fit * 1.1), color: SOFT };
    pages.text(t.item, MARGIN, pages.y, style);
    pages.text(t.quantity, quantityEnd, pages.y, { ...style, align: "right" });
    pages.text(t.price, priceEnd, pages.y, { ...style, align: "right" });
    pages.text(t.amount, right, pages.y, { ...style, align: "right" });
    pages.y += lineHeight(9) + 2;
    pages.rule(pages.y);
    pages.y += 5;
  };
  const printRow = ({ line, quantity, price, amount }: (typeof rows)[number]) => {
    const color = line.optional && !line.included ? SOFT : undefined;
    const words: TextStyle = color === undefined ? body : { ...body, color };
    const figures: TextStyle = { ...words, size: body.size * fit, align: "right" };
    const lines = regular.wrap(line.description, body.size, itemWidth);
    const mark = line.optional && hasChoice ? (line.included ? t.added : t.notAdded) : null;
    const height = lines.length * lineHeight(body.size) + (mark === null ? 0 : lineHeight(small.size));
    pages.reserve(height + 6);
    for (const [index, text] of lines.entries()) pages.text(text, MARGIN, pages.y + index * lineHeight(body.size), words);
    pages.text(quantity, quantityEnd, pages.y, figures);
    pages.text(price, priceEnd, pages.y, figures);
    pages.text(amount, right, pages.y, figures);
    if (mark !== null) pages.text(mark, MARGIN, pages.y + lines.length * lineHeight(body.size), small);
    pages.y += height + 3;
    pages.rule(pages.y);
    pages.y += 4;
  };

  pages.reserve(60);
  heading();
  pages.onNewPage = heading;
  for (const row of rows) if (!row.line.optional) printRow(row);
  if (rows.some((row) => row.line.optional)) {
    pages.reserve(80);
    pages.y += 8;
    pages.paragraph(t.optionalItems, strong);
    pages.paragraph(t.optionalNote, small);
    pages.y += 4;
    for (const row of rows) if (row.line.optional) printRow(row);
  }
  pages.onNewPage = null;

  // The sums stay together: a total on a page of its own could be missed.
  const sums: [label: string, value: string, isTotal?: boolean][] = [
    [t.subtotal, money(totals.subtotalCents)],
    ...(totals.discountCents > 0 ? [[t.discount, `−${money(totals.discountCents)}`] as [string, string]] : []),
    ...totals.taxes.map((tax): [string, string] => [`${tax.name} (${formatPercent(tax.ratePpm, locale)})`, money(tax.amountCents)]),
    [t.total, money(totals.totalCents), true],
    ...(totals.suggestedDepositCents > 0 ? [[t.deposit, money(totals.suggestedDepositCents)] as [string, string]] : []),
  ];
  const sumLeft = MARGIN + CONTENT_WIDTH * 0.42;
  const printed = sums.map(([label, value, isTotal = false]) => {
    const style: TextStyle = isTotal ? { font: bold, size: 13 } : body;
    const width = right - sumLeft - style.font.width(value, style.size) - GAP;
    return { value, isTotal, style, lines: style.font.wrap(label, style.size, width) };
  });
  const note = currencyNote(currency, locale);
  const noteHeight = note === null ? 0 : lineHeight(small.size) + 4;
  const sumHeight = printed.reduce((total, { style, lines }) => total + lines.length * lineHeight(style.size) + 4, 16 + noteHeight);
  pages.reserve(sumHeight);
  pages.y += 8;
  for (const { value, isTotal, style, lines } of printed) {
    if (isTotal) pages.rule(pages.y, sumLeft);
    if (isTotal) pages.y += 4;
    pages.text(value, right, pages.y, { ...style, align: "right" });
    for (const line of lines) {
      pages.text(line, sumLeft, pages.y, style);
      pages.y += lineHeight(style.size);
    }
    pages.y += isTotal ? 4 : 2;
  }
  if (note !== null) {
    pages.text(note, right, pages.y + 4, { ...small, align: "right" });
    pages.y += noteHeight;
  }

  if (document.notes !== "") {
    pages.reserve(50);
    pages.y += 12;
    pages.paragraph(t.notes, strong);
    pages.paragraph(document.notes, body);
  }

  if (acceptance !== null) {
    const { signerName, signature, acceptedAt } = acceptance;
    const scale = 180 / SIGNATURE_WIDTH;
    pages.reserve(110 + (signature === null ? 0 : SIGNATURE_HEIGHT * scale));
    pages.y += 14;
    pages.rule(pages.y);
    pages.y += 10;
    pages.paragraph(t.acceptedTitle, { font: bold, size: 12 });
    pages.paragraph(signerName === null ? t.acceptedDrawn : t.acceptedBy(signerName), body);
    if (signature !== null) {
      pages.strokes(signature, { x: MARGIN, top: pages.y + 2, scale });
      pages.y += SIGNATURE_HEIGHT * scale + 6;
    }
    pages.paragraph(formatInstant(acceptedAt, quote.timeZone, locale), body);
    pages.paragraph(t.recordNote, small);
  }
  pages.reserve(40);
  pages.y += 12;
  pages.paragraph(t.fingerprint, { ...small, size: 8 });
  pages.paragraph(quote.fingerprint, { ...small, size: 8 });

  const foot: TextStyle = { ...small, size: 8 };
  const pageWords = (index: number) => t.page(index + 1, pages.contents.length);
  const footTop = PAGE_HEIGHT - MARGIN - 6;
  for (const [index, content] of pages.contents.entries()) {
    const room = CONTENT_WIDTH - regular.width(pageWords(index), foot.size) - GAP;
    const [name = ""] = regular.wrap(`${t.quote} #${String(document.number)} · ${document.companyName}`, foot.size, room);
    pages.text(name, MARGIN, footTop, foot, content);
    pages.text(pageWords(index), right, footTop, { ...foot, align: "right" }, content);
  }
}

/** `D:20260510150000Z`, always in UTC. */
function pdfDate(instant: Date): string {
  return `(D:${instant.toISOString().slice(0, 19).replace(/[-:T]/g, "")}Z)`;
}

function assemble(pages: Pages, quote: QuotePdf, fonts: readonly Font[], logo: PdfPicture | null): Uint8Array {
  const { document, fingerprint } = quote;
  const writer = new PdfWriter();
  const catalog = writer.reserve();
  const tree = writer.reserve();

  const fontIds = fonts.map((font, index) => {
    const face = index === 0 ? "AIQUOT+NotoSans-Regular" : "AIQUOT+NotoSans-Bold";
    const { descriptor, defaultWidth, widths, toUnicode } = font.describe();
    const file = writer.stream(`/Filter /FlateDecode /Length1 ${String(font.fileSize)}`, font.file);
    const description = writer.object(
      `<< /Type /FontDescriptor /FontName /${face} ${descriptor} /FontFile2 ${String(file)} 0 R >>`,
    );
    const descendant = writer.object(
      `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${face} /CIDToGIDMap /Identity ` +
        `/CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> ` +
        `/FontDescriptor ${String(description)} 0 R /DW ${String(defaultWidth)} /W [${widths}] >>`,
    );
    const unicode = writer.stream("", toUnicode);
    const id = writer.object(
      `<< /Type /Font /Subtype /Type0 /BaseFont /${face} /Encoding /Identity-H ` +
        `/DescendantFonts [${String(descendant)} 0 R] /ToUnicode ${String(unicode)} 0 R >>`,
    );
    return `/${font.name} ${String(id)} 0 R`;
  });
  const picture =
    logo === null
      ? ""
      : `/XObject << /Logo ${String(
          writer.stream(
            `/Type /XObject /Subtype /Image /Width ${String(logo.width)} /Height ${String(logo.height)} ${logo.entries}`,
            logo.bytes,
          ),
        )} 0 R >>`;
  const resources = writer.object(`<< /Font << ${fontIds.join(" ")} >> ${picture} >>`);

  const pageIds = pages.contents.map((content) => {
    const stream = writer.stream("", content.join("\n"));
    return writer.object(
      `<< /Type /Page /Parent ${String(tree)} 0 R /MediaBox [0 0 ${String(PAGE_WIDTH)} ${String(PAGE_HEIGHT)}] ` +
        `/Resources ${String(resources)} 0 R /Contents ${String(stream)} 0 R >>`,
    );
  });
  writer.object(
    `<< /Type /Pages /Kids [${pageIds.map((id) => `${String(id)} 0 R`).join(" ")}] /Count ${String(pageIds.length)} >>`,
    tree,
  );
  writer.object(
    `<< /Type /Catalog /Pages ${String(tree)} 0 R /Lang (${document.locale}) /ViewerPreferences << /DisplayDocTitle true >> >>`,
    catalog,
  );
  const title = `${DOCUMENT_TEXT[document.locale].quote} #${String(document.number)} · ${document.title}`;
  const info = writer.object(
    `<< /Title ${pdfText(title)} /Author ${pdfText(document.companyName)} /Producer (AI Quotes) ` +
      `/CreationDate ${pdfDate(quote.sentAt)} >>`,
  );
  const id = `<${fingerprint.slice(0, 32)}>`;
  return writer.finish(`/Root ${String(catalog)} 0 R /Info ${String(info)} 0 R /ID [${id} ${id}]`);
}
