import { expect, test } from "@playwright/test";
import { enter, goTo, openQuote } from "./support.ts";

/** An APP1 segment such as a phone camera writes, standing in for the place a photo was taken. */
const MARKER = "home-location-marker";
function exifSegment(): Buffer {
  const body = Buffer.from(`Exif\0\0${MARKER}`, "latin1");
  const header = Buffer.from([0xff, 0xe1, 0, 0]);
  header.writeUInt16BE(body.length + 2, 2);
  return Buffer.concat([header, body]);
}

test("stores a photo without the camera's metadata", async ({ page }) => {
  await enter(page);
  await goTo(page, "Quotes");
  await openQuote(page, "Basement finishing");

  const encoded = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 40;
    canvas.height = 30;
    canvas.getContext("2d")?.fillRect(0, 0, 40, 30);
    return canvas.toDataURL("image/jpeg").split(",")[1] ?? "";
  });
  const jpeg = Buffer.from(encoded, "base64");
  const photo = Buffer.concat([jpeg.subarray(0, 2), exifSegment(), jpeg.subarray(2)]);
  await page.getByLabel("Add photos").setInputFiles({ name: "site.jpg", mimeType: "image/jpeg", buffer: photo });
  await expect(page.getByRole("img", { name: "site.jpg" })).toBeVisible();

  const stored = await page.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve) => {
      const opening = indexedDB.open("ai-quotes-files");
      opening.onsuccess = () => {
        resolve(opening.result);
      };
    });
    const files = await new Promise<unknown[]>((resolve) => {
      const reading = database.transaction("files").objectStore("files").getAll();
      reading.onsuccess = () => {
        resolve(reading.result);
      };
    });
    return files.map((bytes) => (bytes instanceof Uint8Array ? String.fromCharCode(...bytes) : ""));
  });

  expect(photo.toString("latin1")).toContain(MARKER);
  expect(stored).toHaveLength(1);
  expect(stored[0]?.startsWith("\xff\xd8\xff")).toBe(true);
  expect(stored[0]).not.toContain("Exif");
  expect(stored[0]).not.toContain(MARKER);
});
