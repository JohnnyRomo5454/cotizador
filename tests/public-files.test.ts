/** Everything in the repository is public: it holds no real person's data and no key. */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { extname } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = new URL("../", import.meta.url);
// Tracked files and new ones that are not ignored, so a mistake shows before it is committed.
const files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], { cwd: ROOT, encoding: "utf8" })
  .split("\n")
  .filter((file) => file !== "" && existsSync(new URL(file, ROOT)));
const isPicture = (file: string) => [".png", ".jpg", ".jpeg", ".webp"].includes(extname(file));
const texts = files.filter((file) => !isPicture(file)).map((file) => ({ file, text: readFileSync(new URL(file, ROOT), "utf8") }));

const EMAIL = /[\w.+-]+@(?:[a-z\d-]+\.)+[a-z]{2,}\b/giu;
/** `212-555-0100`, `(212) 555 0100`, `+1 212 555 0100` and `555-0100`. */
const PHONE = /(?<![\w.-])(?:\+?1[-. ])?(?:\(\d{3}\) ?|\d{3}[-. ])\d{3}[-. ]\d{4}(?![\w-])|(?<![\w.-])\d{3}-\d{4}(?![\w-])/gu;
const KEY = /sk-ant-[\w-]{8,}|\bre_[A-Za-z\d]{8,}_\w+|\bgh[pousr]_\w{20,}|\bgithub_pat_\w{20,}|\bAKIA[A-Z\d]{16}\b|-----BEGIN [A-Z ]*PRIVATE KEY-----/gu;

const isInventedEmail = (email: string) => email.toLowerCase().endsWith(".test");
const isInventedPhone = (phone: string) => /555[-. ]01\d\d$/u.test(phone);

const found = (pattern: RegExp, isFine: (text: string) => boolean = () => false) =>
  texts.flatMap(({ file, text }) => [...text.matchAll(pattern)].map(([match]) => match).filter((match) => !isFine(match)).map((match) => `${file}: ${match}`));

describe("the public files", () => {
  it("have only invented email addresses", () => {
    expect(found(EMAIL).length).toBeGreaterThan(0);
    expect(found(EMAIL, isInventedEmail)).toEqual([]);
  });

  it("have only invented phone numbers", () => {
    expect(found(PHONE).length).toBeGreaterThan(0);
    expect(found(PHONE, isInventedPhone)).toEqual([]);
  });

  it("have no keys", () => {
    expect(found(KEY)).toEqual([]);
    expect(files.filter((file) => /(?:^|\/)\.env(?!\.example$)/u.test(file))).toEqual([]);
  });

  it("have pictures that say nothing about who made them or where", () => {
    const pictures = files.filter(isPicture);
    expect(pictures.length).toBeGreaterThan(5);
    for (const picture of pictures) {
      expect(extname(picture)).toBe(".png");
      const bytes = readFileSync(new URL(picture, ROOT));
      const chunks: string[] = [];
      for (let at = 8; at < bytes.length; at += bytes.readUInt32BE(at) + 12) chunks.push(bytes.toString("latin1", at + 4, at + 8));
      expect(chunks.filter((chunk) => ["tEXt", "iTXt", "zTXt", "eXIf", "tIME"].includes(chunk)), picture).toEqual([]);
    }
  });
});

describe("the search itself", () => {
  // Written in pieces, or the search would find these very lines.
  it.each([
    ["an address", EMAIL, ["someone", "mail.example"].join("@"), isInventedEmail],
    ["a phone number", PHONE, ["(212) 555", "2368"].join("-"), isInventedPhone],
    ["a short phone number", PHONE, ["call 867", "5309"].join("-"), isInventedPhone],
    ["a key", KEY, ["sk", "ant", "api03", "abcdefgh"].join("-"), () => false],
  ])("would find %s", (_, pattern, text, isFine) => {
    expect([...text.matchAll(pattern)].map(([match]) => match).filter((match) => !isFine(match))).toHaveLength(1);
  });
});
