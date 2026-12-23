import { sniffImageType } from "./image.ts";

/**
 * Removes what a camera or an editor wrote around a picture: place, date,
 * device, comments and hidden thumbnails. The pixels are not touched.
 *
 * Only the parts known to be needed to show the picture are kept, so metadata
 * of a kind this code has never seen is dropped as well.
 *
 * - JPEG: https://www.w3.org/Graphics/JPEG/itu-t81.pdf (annex B)
 * - PNG: https://www.w3.org/TR/png-3/#5DataRep
 * - WebP: https://developers.google.com/speed/webp/docs/riff_container
 *
 * @returns `null` when the file is not a complete picture of a known type.
 */
export function removeImageMetadata(bytes: Uint8Array): Uint8Array | null {
  switch (sniffImageType(bytes)) {
    case "image/jpeg":
      return cleanJpeg(bytes);
    case "image/png":
      return cleanPng(bytes);
    case "image/webp":
      return cleanWebp(bytes);
    case null:
      return null;
  }
}

function join(parts: readonly Uint8Array[]): Uint8Array {
  const result = new Uint8Array(parts.reduce((size, part) => size + part.byteLength, 0));
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.byteLength;
  }
  return result;
}

const viewOf = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

function textAt(bytes: Uint8Array, offset: number, length: number): string {
  return String.fromCharCode(...bytes.subarray(offset, offset + length));
}

const START_OF_SCAN = 0xda;
const END_OF_IMAGE = 0xd9;
const END_MARKER = Uint8Array.of(0xff, END_OF_IMAGE);

const isRestart = (marker: number) => marker >= 0xd0 && marker <= 0xd7;
const isApplicationData = (marker: number) => marker >= 0xe0 && marker <= 0xef;
const isComment = (marker: number) => marker === 0xfe;

function cleanJpeg(bytes: Uint8Array): Uint8Array | null {
  const view = viewOf(bytes);
  const kept: Uint8Array[] = [bytes.subarray(0, 2)];
  let offset = 2;
  let hasPicture = false;
  while (offset + 1 < bytes.byteLength) {
    if (bytes[offset] !== 0xff) return null;
    const marker = bytes[offset + 1] ?? 0;
    // Any number of 0xFF may come before a marker.
    if (marker === 0xff) {
      offset += 1;
      continue;
    }
    // Whatever follows the end is not part of the picture. Phones append more files there.
    if (marker === END_OF_IMAGE) break;
    if (offset + 4 > bytes.byteLength) return null;
    const length = view.getUint16(offset + 2);
    let end = offset + 2 + length;
    if (length < 2 || end > bytes.byteLength) return null;
    if (marker === START_OF_SCAN) {
      hasPicture = true;
      end = endOfScan(bytes, end);
    }
    const segment = bytes.subarray(offset, end);
    if (isApplicationData(marker) || isComment(marker)) {
      const replacement = cleanApplicationData(segment);
      if (replacement !== null) kept.push(replacement);
    } else kept.push(segment);
    offset = end;
  }
  // A picture that was cut short can still be shown, so the end is always written.
  return hasPicture ? join([...kept, END_MARKER]) : null;
}

/** Inside the compressed data, 0xFF is followed by zero or by a restart marker. */
function endOfScan(bytes: Uint8Array, start: number): number {
  let offset = start;
  while (offset + 1 < bytes.byteLength) {
    const next = bytes[offset + 1] ?? 0;
    if (bytes[offset] === 0xff && next !== 0 && next !== 0xff && !isRestart(next)) return offset;
    offset += 1;
  }
  return bytes.byteLength;
}

function cleanApplicationData(segment: Uint8Array): Uint8Array | null {
  const marker = segment[1];
  // Color information: without it the picture would look different.
  if (marker === 0xe2 && textAt(segment, 4, 12) === "ICC_PROFILE\0") return segment;
  if (marker === 0xee && textAt(segment, 4, 5) === "Adobe") return segment;
  if (marker === 0xe1 && textAt(segment, 4, 6) === "Exif\0\0") {
    const orientation = readOrientation(segment.subarray(10));
    return orientation === null ? null : orientationSegment(orientation);
  }
  return null;
}

const ORIENTATION_TAG = 0x0112;

/** Which way up the picture goes, when it is not already upright. */
function readOrientation(tiff: Uint8Array): number | null {
  if (tiff.byteLength < 8) return null;
  const view = viewOf(tiff);
  const littleEndian = textAt(tiff, 0, 2) === "II";
  const directory = view.getUint32(4, littleEndian);
  if (directory + 2 > tiff.byteLength) return null;
  const entries = view.getUint16(directory, littleEndian);
  for (let index = 0; index < entries; index += 1) {
    const entry = directory + 2 + index * 12;
    if (entry + 12 > tiff.byteLength) return null;
    if (view.getUint16(entry, littleEndian) !== ORIENTATION_TAG) continue;
    const value = view.getUint16(entry + 8, littleEndian);
    return value >= 2 && value <= 8 ? value : null;
  }
  return null;
}

/** A new Exif block that says nothing but the orientation. */
function orientationSegment(orientation: number): Uint8Array {
  const segment = new Uint8Array(36);
  const view = viewOf(segment);
  segment.set([0xff, 0xe1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d, 0, 42]);
  view.setUint32(14, 8);
  view.setUint16(18, 1);
  view.setUint16(20, ORIENTATION_TAG);
  view.setUint16(22, 3);
  view.setUint32(24, 1);
  view.setUint16(28, orientation);
  return segment;
}

const PNG_CHUNKS = new Set([
  "IHDR", "PLTE", "IDAT", "IEND", "tRNS", "gAMA", "cHRM", "sRGB", "iCCP", "sBIT", "bKGD", "pHYs", "cICP",
  // Animation.
  "acTL", "fcTL", "fdAT",
]);

function cleanPng(bytes: Uint8Array): Uint8Array | null {
  const view = viewOf(bytes);
  const kept: Uint8Array[] = [bytes.subarray(0, 8)];
  let offset = 8;
  while (offset + 12 <= bytes.byteLength) {
    const end = offset + 12 + view.getUint32(offset);
    if (end > bytes.byteLength) return null;
    const type = textAt(bytes, offset + 4, 4);
    if (PNG_CHUNKS.has(type)) kept.push(bytes.subarray(offset, end));
    if (type === "IEND") return join(kept);
    offset = end;
  }
  return null;
}

const WEBP_CHUNKS = new Set(["VP8 ", "VP8L", "VP8X", "ALPH", "ANIM", "ANMF", "ICCP"]);
const WEBP_EXIF_AND_XMP_FLAGS = 0b1100;

function cleanWebp(bytes: Uint8Array): Uint8Array | null {
  const view = viewOf(bytes);
  const kept: Uint8Array[] = [];
  const fileEnd = Math.min(bytes.byteLength, 8 + view.getUint32(4, true));
  let offset = 12;
  let hasPicture = false;
  while (offset + 8 <= fileEnd) {
    const type = textAt(bytes, offset, 4);
    const size = view.getUint32(offset + 4, true);
    if (offset + 8 + size > bytes.byteLength) return null;
    // Chunks are padded to an even size.
    const end = Math.min(bytes.byteLength, offset + 8 + size + (size % 2));
    if (WEBP_CHUNKS.has(type)) {
      const chunk = bytes.slice(offset, end);
      if (type === "VP8X") chunk[8] = (chunk[8] ?? 0) & ~WEBP_EXIF_AND_XMP_FLAGS;
      kept.push(chunk);
    }
    hasPicture ||= type === "VP8 " || type === "VP8L" || type === "ANMF";
    offset = end;
  }
  if (!hasPicture) return null;
  const result = join([bytes.subarray(0, 12), ...kept]);
  viewOf(result).setUint32(4, result.byteLength - 8, true);
  return result;
}
