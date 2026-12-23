/**
 * Writes the structure of a PDF file: numbered objects, the table that says
 * where each one starts, and the trailer.
 *
 * Nothing is compressed here and nothing depends on the clock, so the same
 * input gives the same bytes wherever it runs.
 *
 * Follows PDF 1.7 (ISO 32000-1), section 7.5.
 */
export class PdfWriter {
  private readonly chunks: Uint8Array[] = [];
  private readonly offsets: number[] = [];
  private size = 0;

  constructor() {
    this.write("%PDF-1.7\n");
    // Four bytes above 127 tell other programs that this is not a text file.
    this.append(Uint8Array.of(0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a));
  }

  private append(bytes: Uint8Array): void {
    this.chunks.push(bytes);
    this.size += bytes.byteLength;
  }

  private write(text: string): void {
    this.append(new TextEncoder().encode(text));
  }

  /** Reserves a number, for objects that point at each other. */
  reserve(): number {
    this.offsets.push(0);
    return this.offsets.length;
  }

  object(content: string, id = this.reserve()): number {
    this.offsets[id - 1] = this.size;
    this.write(`${String(id)} 0 obj\n${content}\nendobj\n`);
    return id;
  }

  stream(entries: string, content: string | Uint8Array): number {
    const bytes = typeof content === "string" ? new TextEncoder().encode(content) : content;
    const id = this.reserve();
    this.offsets[id - 1] = this.size;
    this.write(`${String(id)} 0 obj\n<< ${entries} /Length ${String(bytes.byteLength)} >>\nstream\n`);
    this.append(bytes);
    this.write("\nendstream\nendobj\n");
    return id;
  }

  finish(trailer: string): Uint8Array {
    const start = this.size;
    const rows = this.offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`);
    const count = String(this.offsets.length + 1);
    this.write(`xref\n0 ${count}\n0000000000 65535 f \n${rows.join("")}`);
    this.write(`trailer\n<< /Size ${count} ${trailer} >>\nstartxref\n${String(start)}\n%%EOF\n`);
    const file = new Uint8Array(this.size);
    let offset = 0;
    for (const chunk of this.chunks) {
      file.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return file;
  }
}

/** Two decimals are far finer than any printer. */
export function pdfNumber(value: number): string {
  const text = value.toFixed(2).replace(/\.?0+$/, "");
  return text === "-0" ? "0" : text;
}

/** Text for the properties of the document, in UTF-16. */
export function pdfText(text: string): string {
  let hex = "feff";
  for (let index = 0; index < text.length; index += 1) {
    hex += text.charCodeAt(index).toString(16).padStart(4, "0");
  }
  return `<${hex}>`;
}
