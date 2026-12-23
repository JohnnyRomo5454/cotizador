/** A font reduced to the characters we print. Written by tools/fonts/build_pdf_fonts.py. */
export interface FontData {
  /** Size of the font file before it was compressed. */
  readonly bytes: number;
  /** The font file, already compressed for the PDF, in base64. */
  readonly file: string;
  /** Measures in thousandths of the font size. */
  readonly box: readonly number[];
  readonly ascent: number;
  readonly descent: number;
  readonly capHeight: number;
  readonly missingWidth: number;
  /** `code,glyph,width` for each character; the code in hexadecimal. */
  readonly characters: string;
}

interface Glyph {
  readonly id: number;
  readonly width: number;
  readonly code: number;
}

/** Joins or decorates other characters and has no shape of its own. */
const INVISIBLE = /[\p{Mn}\p{Me}\p{Cf}]/u;

const hex4 = (value: number) => value.toString(16).padStart(4, "0");

/** Measures text and remembers which glyphs were used, which is what the PDF has to describe. */
export class Font {
  readonly name: string;
  private readonly data: FontData;
  private readonly glyphs = new Map<number, Glyph>();
  private readonly missing: Glyph;
  private readonly used = new Map<number, Glyph>();

  constructor(name: string, data: FontData) {
    this.name = name;
    this.data = data;
    this.missing = { id: 0, width: data.missingWidth, code: 0xfffd };
    for (const entry of data.characters.split(" ")) {
      const [code = "", id, width] = entry.split(",");
      const glyph = { code: Number.parseInt(code, 16), id: Number(id), width: Number(width) };
      this.glyphs.set(glyph.code, glyph);
    }
  }

  private glyphsOf(text: string): Glyph[] {
    const result: Glyph[] = [];
    for (const character of text.normalize("NFC")) {
      const known = this.glyphs.get(character.codePointAt(0) ?? 0);
      if (known !== undefined) result.push(known);
      else if (!INVISIBLE.test(character)) {
        // "ﬁ" can be written as "fi" and "Ａ" as "A". What has no equivalent shows an empty box.
        const similar = Array.from(character.normalize("NFKC"), (each) => this.glyphs.get(each.codePointAt(0) ?? 0));
        for (const glyph of similar) result.push(glyph ?? this.missing);
      }
    }
    return result;
  }

  width(text: string, size: number): number {
    return (this.glyphsOf(text).reduce((total, glyph) => total + glyph.width, 0) * size) / 1_000;
  }

  /** The text as the PDF stores it: one number per glyph. */
  encode(text: string): string {
    const glyphs = this.glyphsOf(text);
    for (const glyph of glyphs) if (!this.used.has(glyph.id)) this.used.set(glyph.id, glyph);
    return `<${glyphs.map((glyph) => hex4(glyph.id)).join("")}>`;
  }

  /** Splits text into lines that fit. A word longer than a line is cut. */
  wrap(text: string, size: number, maxWidth: number): string[] {
    const lines: string[] = [];
    for (const paragraph of text.split(/\r\n|\r|\n/)) {
      let line = "";
      for (const word of paragraph.split(/[ \t]+/)) {
        const longer = line === "" ? word : `${line} ${word}`;
        if (this.width(longer, size) <= maxWidth) {
          line = longer;
          continue;
        }
        if (line !== "") lines.push(line);
        line = "";
        // By character and not by code unit, so that no character is cut in half.
        for (const character of Array.from(word)) {
          if (line !== "" && this.width(line + character, size) > maxWidth) {
            lines.push(line);
            line = "";
          }
          line += character;
        }
      }
      lines.push(line);
    }
    return lines;
  }

  get file(): Uint8Array {
    return Uint8Array.from(atob(this.data.file), (character) => character.charCodeAt(0));
  }

  get fileSize(): number {
    return this.data.bytes;
  }

  /** The entries that describe the font in the PDF. */
  describe() {
    const used = [...this.used.values()].sort((a, b) => a.id - b.id);
    const { box, ascent, descent, capHeight, missingWidth } = this.data;
    return {
      descriptor:
        `/FontBBox [${box.join(" ")}] /ItalicAngle 0 /Ascent ${String(ascent)} /Descent ${String(descent)} ` +
        `/CapHeight ${String(capHeight)} /StemV 80 /Flags 4`,
      defaultWidth: missingWidth,
      widths: used.map((glyph) => `${String(glyph.id)} [${String(glyph.width)}]`).join(" "),
      toUnicode: toUnicodeMap(used),
    };
  }
}

/** Lets a reader copy, search and read the text aloud. */
function toUnicodeMap(glyphs: readonly Glyph[]): string {
  const pairs = glyphs.map((glyph) => `<${hex4(glyph.id)}> <${hex4(glyph.code)}>`);
  const blocks: string[] = [];
  // The format takes up to 100 pairs at a time.
  for (let start = 0; start < pairs.length; start += 100) {
    const block = pairs.slice(start, start + 100);
    blocks.push(`${String(block.length)} beginbfchar\n${block.join("\n")}\nendbfchar`);
  }
  return [
    "/CIDInit /ProcSet findresource begin",
    "12 dict begin",
    "begincmap",
    "/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def",
    "/CMapName /Adobe-Identity-UCS def",
    "/CMapType 2 def",
    "1 begincodespacerange\n<0000> <ffff>\nendcodespacerange",
    ...blocks,
    "endcmap",
    "CMapName currentdict /CMap defineresource pop",
    "end",
    "end",
  ].join("\n");
}
