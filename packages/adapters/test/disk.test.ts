import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { diskFileStorage } from "../src/disk.ts";

const folder = await mkdtemp(join(tmpdir(), "ai-quotes-files-"));
afterAll(() => rm(folder, { recursive: true, force: true }));
const files = diskFileStorage(folder);
const bytes = new Uint8Array([1, 2, 3]);

describe("files on a disk", () => {
  it("keeps them, also for another process that opens the same folder", async () => {
    await files.put("company/photo-1", bytes);
    await files.put("company/photo-1", bytes);
    expect(await diskFileStorage(folder).get("company/photo-1")).toEqual(bytes);
    expect(await readdir(join(folder, "company"))).toEqual(["photo-1"]);
  });

  it("answers null for one that is not there, and removes without complaining", async () => {
    expect(await files.get("company/nothing")).toBeNull();
    await files.put("company/gone", bytes);
    await files.delete("company/gone");
    await files.delete("company/gone");
    expect(await files.get("company/gone")).toBeNull();
  });

  it("survives two writes of the same file at once", async () => {
    await Promise.all([files.put("company/twice", bytes), files.put("company/twice", bytes)]);
    expect(await files.get("company/twice")).toEqual(bytes);
  });

  it.each(["../outside", "company/../../outside", "/etc/passwd", "company/.hidden", "", "a//b", "a\\b"])(
    "refuses the key %j",
    async (key) => {
      await expect(files.put(key, bytes)).rejects.toThrow(RangeError);
      await expect(files.get(key)).rejects.toThrow(RangeError);
    },
  );
});
