/** A picture ready to be placed in a PDF. */
export interface PdfPicture {
  readonly width: number;
  readonly height: number;
  /** What the PDF has to say about it, besides its size. */
  readonly entries: string;
  readonly bytes: Uint8Array;
}

/** A logo is printed small. More pixels than this would only make the file larger. */
const MAX_WIDTH = 400;
const MAX_HEIGHT = 120;
/** A few bytes can claim to be an enormous picture. */
const MAX_PIXELS = 16_000_000;

/** The same logo is printed in every quote of a company, and preparing a big one takes seconds. */
const MAX_REMEMBERED = 50;
const remembered = new Map<string, Promise<PdfPicture | null>>();

/** Returns `null` for a picture that cannot be printed; the document goes without it. */
export async function readPicture(bytes: Uint8Array, type: string): Promise<PdfPicture | null> {
  const digest = await crypto.subtle.digest("SHA-256", new Uint8Array(bytes));
  const key = `${type}:${Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
  const known = remembered.get(key);
  const picture = known ?? preparePicture(bytes, type);
  // Taken out and put back, so the ones that are used stay and the oldest goes.
  remembered.delete(key);
  remembered.set(key, picture);
  const [oldest] = remembered.keys();
  if (remembered.size > MAX_REMEMBERED && oldest !== undefined) remembered.delete(oldest);
  picture.catch(() => remembered.delete(key));
  return picture;
}

/** Work of seconds is done in short pieces, so the server keeps answering everybody else. */
const PIECE_MS = 15;
function inPieces(): () => Promise<void> {
  let since = performance.now();
  return async () => {
    if (performance.now() - since < PIECE_MS) return;
    await new Promise((resolve) => setTimeout(resolve, 0));
    since = performance.now();
  };
}

async function preparePicture(bytes: Uint8Array, type: string): Promise<PdfPicture | null> {
  if (type === "image/jpeg") return readJpeg(bytes);
  if (type === "image/png") {
    const pixels = await readPng(bytes);
    return pixels === null ? null : shrink(pixels);
  }
  return null;
}

/** A PDF can hold a JPEG as it is; only its size and colors have to be known. */
function readJpeg(bytes: Uint8Array): PdfPicture | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 2;
  while (offset + 9 < bytes.length) {
    const marker = view.getUint8(offset + 1);
    if (view.getUint8(offset) !== 0xff) return null;
    if (marker === 0xff) {
      offset += 1;
      continue;
    }
    // The headers of an image, leaving out the tables that share their range.
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      const height = view.getUint16(offset + 5);
      const width = view.getUint16(offset + 7);
      const colors = view.getUint8(offset + 9);
      const space = colors === 1 ? "/DeviceGray" : colors === 3 ? "/DeviceRGB" : null;
      // Print colors are stored in more than one way, so those are not guessed.
      if (space === null || width === 0 || height === 0 || view.getUint8(offset + 4) !== 8) return null;
      return { width, height, entries: `/ColorSpace ${space} /BitsPerComponent 8 /Filter /DCTDecode`, bytes };
    }
    if (marker === 0xda || marker === 0xd9) return null;
    offset += 2 + view.getUint16(offset + 2);
  }
  return null;
}

interface Pixels {
  readonly width: number;
  readonly height: number;
  /** Red, green and blue, over white. */
  readonly rgb: Uint8Array;
}

/** Bytes per pixel before packing, by the color type of the file. */
const CHANNELS: Readonly<Record<number, number>> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
/** Column, row, and distance to the next one, of the seven passes of an interlaced picture. */
const PASSES = [
  [0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2],
] as const;

/** Follows the PNG specification, third edition: https://www.w3.org/TR/png-3/ */
async function readPng(file: Uint8Array): Promise<Pixels | null> {
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  if (file.length < 33) return null;
  const [width, height] = [view.getUint32(16), view.getUint32(20)];
  const [depth, color, interlaced] = [view.getUint8(24), view.getUint8(25), view.getUint8(28) === 1];
  const channels = CHANNELS[color];
  if (channels === undefined || width === 0 || height === 0 || width * height > MAX_PIXELS) return null;

  let palette = new Uint8Array();
  let transparency = new Uint8Array();
  const parts: Uint8Array<ArrayBuffer>[] = [];
  for (let offset = 8; offset + 12 <= file.length; ) {
    const length = view.getUint32(offset);
    const name = String.fromCharCode(...file.subarray(offset + 4, offset + 8));
    const content = file.slice(offset + 8, offset + 8 + length);
    if (name === "PLTE") palette = content;
    if (name === "tRNS") transparency = content;
    if (name === "IDAT") parts.push(content);
    offset += 12 + length;
  }

  const bits = depth * channels;
  const rowSize = (columns: number) => Math.ceil((columns * bits) / 8);
  const passes = interlaced ? PASSES : ([[0, 0, 1, 1]] as const);
  const sizes = passes.map(([x, y, dx, dy]) => ({
    columns: Math.max(0, Math.ceil((width - x) / dx)),
    rows: Math.max(0, Math.ceil((height - y) / dy)),
  }));
  const expected = sizes.reduce((total, { columns, rows }) => total + (columns === 0 ? 0 : rows * (1 + rowSize(columns))), 0);
  const data = await inflate(parts, expected);
  if (data === null) return null;

  const rgb = new Uint8Array(width * height * 3).fill(255);
  const step = Math.max(1, bits / 8);
  const rest = inPieces();
  const isPlain = depth === 8 && (color === 6 || (color === 2 && transparency.length === 0));
  let position = 0;
  for (const [index, [x, y, dx, dy]] of passes.entries()) {
    const { columns = 0, rows = 0 } = sizes[index] ?? {};
    if (columns === 0) continue;
    let previous = new Uint8Array(rowSize(columns));
    for (let row = 0; row < rows; row += 1) {
      await rest();
      const filter = data[position] ?? 0;
      const current = data.slice(position + 1, position + 1 + previous.length);
      position += 1 + previous.length;
      if (!undoFilter(filter, current, previous, step)) return null;
      if (isPlain) {
        paintPlain(rgb, ((y + row * dy) * width + x) * 3, dx * 3, current, columns, channels);
        previous = current;
        continue;
      }
      for (let column = 0; column < columns; column += 1) {
        const sample = (channel: number) => readSample(current, (column * channels + channel) * depth, depth);
        const target = ((y + row * dy) * width + x + column * dx) * 3;
        paint(rgb, target, colorOf(color, depth, sample, palette, transparency));
      }
      previous = current;
    }
  }
  return { width, height, rgb };
}

/** `null` when it is damaged or is not the size it says. */
async function inflate(parts: Uint8Array<ArrayBuffer>[], expected: number): Promise<Uint8Array | null> {
  const result = new Uint8Array(expected);
  let size = 0;
  try {
    const reader = new Blob(parts).stream().pipeThrough(new DecompressionStream("deflate")).getReader();
    while (size < expected) {
      const { done, value } = await reader.read();
      if (done) return null;
      result.set(value.subarray(0, expected - size), size);
      size += value.byteLength;
    }
    await reader.cancel();
  } catch {
    return null;
  }
  return result;
}

function undoFilter(filter: number, row: Uint8Array, above: Uint8Array, step: number): boolean {
  if (filter > 4) return false;
  for (let index = 0; index < row.length; index += 1) {
    const left = row[index - step] ?? 0;
    const up = above[index] ?? 0;
    const corner = above[index - step] ?? 0;
    let guess = 0;
    if (filter === 1) guess = left;
    else if (filter === 2) guess = up;
    else if (filter === 3) guess = Math.floor((left + up) / 2);
    else if (filter === 4) {
      const [a, b, c] = [Math.abs(up - corner), Math.abs(left - corner), Math.abs(left + up - 2 * corner)];
      guess = a <= b && a <= c ? left : b <= c ? up : corner;
    }
    row[index] = (row[index] ?? 0) + guess;
  }
  return true;
}

/** A sample of 1, 2, 4, 8 or 16 bits. */
function readSample(row: Uint8Array, bit: number, depth: number): number {
  const byte = row[bit >> 3] ?? 0;
  if (depth === 16) return byte * 256 + (row[(bit >> 3) + 1] ?? 0);
  return (byte >> (8 - depth - (bit & 7))) & ((1 << depth) - 1);
}

type Color = readonly [red: number, green: number, blue: number, alpha: number];

function colorOf(
  color: number,
  depth: number,
  sample: (channel: number) => number,
  palette: Uint8Array,
  transparency: Uint8Array,
): Color {
  const scale = (value: number) => Math.round((value * 255) / (2 ** depth - 1));
  if (color === 3) {
    const index = sample(0);
    const part = (offset: number) => palette[index * 3 + offset] ?? 0;
    return [part(0), part(1), part(2), transparency[index] ?? 255];
  }
  /** One exact color can be declared transparent. */
  const isKey = (values: readonly number[]) =>
    transparency.length === values.length * 2 &&
    values.every((value, at) => value === (transparency[at * 2] ?? 0) * 256 + (transparency[at * 2 + 1] ?? 0));
  if (color === 0 || color === 4) {
    const gray = sample(0);
    const alpha = color === 4 ? scale(sample(1)) : isKey([gray]) ? 0 : 255;
    return [scale(gray), scale(gray), scale(gray), alpha];
  }
  const [red, green, blue] = [sample(0), sample(1), sample(2)];
  const alpha = color === 6 ? scale(sample(3)) : isKey([red, green, blue]) ? 0 : 255;
  return [scale(red), scale(green), scale(blue), alpha];
}

/** Paper is white, so a transparent logo is painted over white. */
function paint(rgb: Uint8Array, target: number, [red, green, blue, alpha]: Color): void {
  for (const [index, value] of [red, green, blue].entries()) {
    rgb[target + index] = Math.round((value * alpha + 255 * (255 - alpha)) / 255);
  }
}

/** The same as `paint`, for a whole row of the usual kind of file: 8 bits of red, green and blue, with or without alpha. */
function paintPlain(rgb: Uint8Array, start: number, gap: number, row: Uint8Array, columns: number, channels: number): void {
  for (let column = 0, from = 0, to = start; column < columns; column += 1, from += channels, to += gap) {
    const alpha = channels === 4 ? (row[from + 3] ?? 0) : 255;
    const white = 255 * (255 - alpha);
    for (let part = 0; part < 3; part += 1) rgb[to + part] = Math.round(((row[from + part] ?? 0) * alpha + white) / 255);
  }
}

/** Each pixel becomes the average of the ones it replaces. */
async function shrink({ width, height, rgb }: Pixels): Promise<PdfPicture> {
  const rest = inPieces();
  const factor = Math.max(1, Math.ceil(Math.max(width / MAX_WIDTH, height / MAX_HEIGHT)));
  const [columns, rows] = [Math.ceil(width / factor), Math.ceil(height / factor)];
  const bytes = new Uint8Array(columns * rows * 3);
  for (let row = 0; row < rows; row += 1) {
    await rest();
    for (let column = 0; column < columns; column += 1) {
      const [right, bottom] = [Math.min(width, (column + 1) * factor), Math.min(height, (row + 1) * factor)];
      const count = (right - column * factor) * (bottom - row * factor);
      for (let channel = 0; channel < 3; channel += 1) {
        let total = 0;
        for (let y = row * factor; y < bottom; y += 1) {
          for (let x = column * factor; x < right; x += 1) total += rgb[(y * width + x) * 3 + channel] ?? 0;
        }
        bytes[(row * columns + column) * 3 + channel] = Math.round(total / count);
      }
    }
  }
  return { width: columns, height: rows, entries: "/ColorSpace /DeviceRGB /BitsPerComponent 8", bytes };
}
