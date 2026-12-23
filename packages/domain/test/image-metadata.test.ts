import { describe, expect, it } from "vitest";
import { removeImageMetadata } from "../src/index.ts";

const ascii = (text: string) => Array.from(text, (character) => character.codePointAt(0) ?? 0);
const PLACE = ascii("GPS 41.8781N 87.6298W");
const contains = (bytes: Uint8Array | null, part: readonly number[]) =>
  bytes !== null && part.length > 0 &&
  [...bytes.keys()].some((start) => part.every((byte, index) => bytes[start + index] === byte));

const segment = (marker: number, body: readonly number[]) => [0xff, marker, (body.length + 2) >> 8, (body.length + 2) & 255, ...body];
/** One directory with the orientation, followed by a location. */
const exif = (orientation: number, little = false) => {
  const short = (value: number) => (little ? [value & 255, value >> 8] : [value >> 8, value & 255]);
  const long = (value: number) => (little ? [...short(value), 0, 0] : [0, 0, ...short(value)]);
  return segment(0xe1, [
    ...ascii("Exif\0\0"), ...ascii(little ? "II" : "MM"), ...short(42), ...long(8),
    ...short(1), ...short(0x0112), ...short(3), ...long(1), ...short(orientation), 0, 0, ...long(0), ...PLACE,
  ]);
};
const TABLES = segment(0xdb, [0, 1, 2, 3]);
const SCAN = [...segment(0xda, [1, 1, 0]), 10, 0xff, 0, 20, 0xff, 0xd0, 30];
const jpeg = (...parts: readonly number[][]) => Uint8Array.from([0xff, 0xd8, ...parts.flat()]);
const END = [0xff, 0xd9];

const pngChunk = (type: string, body: readonly number[]) => [0, 0, 0, body.length, ...ascii(type), ...body, 9, 9, 9, 9];
const PNG_START = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const riffChunk = (type: string, body: readonly number[]) => [
  ...ascii(type), body.length, 0, 0, 0, ...body, ...(body.length % 2 === 0 ? [] : [0]),
];
const webp = (...chunks: readonly number[][]) => {
  const body = [...ascii("WEBP"), ...chunks.flat()];
  return Uint8Array.from([...ascii("RIFF"), body.length, 0, 0, 0, ...body]);
};

describe("removing what a camera wrote in a picture", () => {
  it("drops the location, comments and editor data of a JPEG and keeps the picture", () => {
    const cleaned = removeImageMetadata(
      jpeg(exif(1), segment(0xed, PLACE), segment(0xfe, PLACE), segment(0xe5, PLACE), TABLES, SCAN, END),
    );
    expect(cleaned).toEqual(jpeg(TABLES, SCAN, END));
  });

  it.each([true, false])("keeps which way up the picture goes, and nothing else (little endian: %s)", (little) => {
    const cleaned = removeImageMetadata(jpeg(exif(6, little), TABLES, SCAN, END));
    expect(contains(cleaned, PLACE)).toBe(false);
    // Cleaning again reads the orientation back from what was written.
    expect(contains(cleaned, [0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, 6])).toBe(true);
    expect(cleaned === null ? null : removeImageMetadata(cleaned)).toEqual(cleaned);
  });

  it("drops files that phones append after the picture", () => {
    const cleaned = removeImageMetadata(jpeg(TABLES, SCAN, END, [0xff, 0xd8], exif(1), SCAN, END));
    expect(cleaned).toEqual(jpeg(TABLES, SCAN, END));
  });

  it("keeps the color profile and every scan of a progressive JPEG", () => {
    const profile = segment(0xe2, [...ascii("ICC_PROFILE\0"), 1, 1, 5]);
    const adobe = segment(0xee, [...ascii("Adobe"), 0, 100]);
    const file = jpeg(profile, adobe, TABLES, SCAN, segment(0xc4, [7]), SCAN, END);
    expect(removeImageMetadata(file)).toEqual(file);
    // The same marker with other content is another camera block.
    expect(contains(removeImageMetadata(jpeg(segment(0xe2, PLACE), TABLES, SCAN, END)), PLACE)).toBe(false);
  });

  it("drops text, dates and Exif of a PNG, and what follows its end", () => {
    const wanted = [pngChunk("IHDR", [1]), pngChunk("IDAT", [2, 3]), pngChunk("IEND", [])].flat();
    const [header, data, end] = [pngChunk("IHDR", [1]), pngChunk("IDAT", [2, 3]), pngChunk("IEND", [])];
    const noisy = [...header, ...pngChunk("eXIf", PLACE), ...pngChunk("tEXt", PLACE), ...data, ...pngChunk("tIME", [1]), ...end, ...PLACE];
    expect(removeImageMetadata(Uint8Array.from([...PNG_START, ...noisy]))).toEqual(Uint8Array.from([...PNG_START, ...wanted]));
  });

  it("drops Exif and XMP of a WebP and corrects its header", () => {
    const cleaned = removeImageMetadata(
      webp(riffChunk("VP8X", [0b11100, 0, 0, 0, 1, 1]), riffChunk("VP8 ", [5, 6, 7]), riffChunk("EXIF", PLACE), riffChunk("XMP ", PLACE)),
    );
    expect(cleaned).toEqual(webp(riffChunk("VP8X", [0b10000, 0, 0, 0, 1, 1]), riffChunk("VP8 ", [5, 6, 7])));
  });

  it.each([
    ["a JPEG with no picture", jpeg(TABLES, END)],
    ["a JPEG whose block is longer than the file", Uint8Array.from([0xff, 0xd8, 0xff, 0xe1, 0xff, 0xff, 1])],
    ["a JPEG with noise between blocks", jpeg([1, 2, 3], SCAN)],
    ["a PNG with no end", Uint8Array.from([...PNG_START, ...pngChunk("IHDR", [1])])],
    ["a PNG whose block is longer than the file", Uint8Array.from([...PNG_START, 255, 0, 0, 0, ...ascii("IDAT"), 1, 1, 1, 1])],
    ["a WebP with no picture", webp(riffChunk("EXIF", PLACE))],
    ["another kind of file", Uint8Array.from(ascii("<svg></svg>"))],
    ["nothing", new Uint8Array()],
  ])("refuses %s", (_name, bytes) => {
    expect(removeImageMetadata(bytes)).toBeNull();
  });
});
