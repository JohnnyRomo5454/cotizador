import AxeBuilder from "@axe-core/playwright";
import { readFile } from "node:fs/promises";
import { expect, type Download, type Locator, type Page } from "@playwright/test";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

/** A small green PNG, enough for the app to read, shrink and store. */
export const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR42mPgTQ7BihiGlgQAFCUxAYgY2aMAAAAASUVORK5CYII=",
  "base64",
);

export const VIEWPORTS = [
  { name: "phone", size: { width: 390, height: 844 } },
  { name: "desktop", size: { width: 1440, height: 900 } },
] as const;

/** Collects what must never happen: console problems and requests that leave the app. */
export function watch(page: Page, baseURL: string | undefined) {
  const problems: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error" || message.type() === "warning") problems.push(message.text());
  });
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("request", (request) => {
    const url = request.url();
    const local = url.startsWith(baseURL ?? "") || url.startsWith("data:") || url.startsWith("blob:");
    if (!local) problems.push(`request left the app: ${url}`);
  });
  return problems;
}

export async function enter(page: Page, role: "owner" | "employee" = "owner"): Promise<void> {
  await page.goto("/");
  await page.getByRole("button", { name: role === "owner" ? "Enter as the owner" : "Enter as an employee" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Quotes" })).toBeVisible();
}

export async function goTo(page: Page, section: "Quotes" | "Customers" | "Price list" | "Settings"): Promise<void> {
  await page.getByRole("navigation").getByRole("link", { name: section }).click();
  await expect(page.getByRole("heading", { level: 1, name: section })).toBeVisible();
}

export async function openQuote(page: Page, title: string): Promise<void> {
  await page.getByRole("link", { name: title }).click();
  await expect(page.getByRole("heading", { level: 1, name: /Quote #/ })).toBeVisible();
}

/** On a small screen each line is a summary, and its fields are inside. */
export async function openLines(page: Page): Promise<void> {
  const closed = page.locator('.line-summary[aria-expanded="false"]:visible');
  while ((await closed.count()) > 0) await closed.first().click();
}

export async function expectSaved(page: Page): Promise<void> {
  await expect(page.getByTestId("save-status")).toHaveAttribute("data-status", "saved");
}

/** Neither the page nor an open dialog scrolls sideways. */
export async function expectNoOverflow(page: Page, where: string): Promise<void> {
  const overflow = await page.evaluate(() =>
    [document.documentElement, ...document.querySelectorAll("dialog[open]")].map(
      (element) => element.scrollWidth - element.clientWidth,
    ),
  );
  expect(Math.max(...overflow), `sideways overflow on ${where}`).toBeLessThanOrEqual(0);
}

/** WCAG 2.2 A and AA, color contrast included, and headings that do not skip a level. */
export async function expectAccessible(page: Page, where: string): Promise<void> {
  const { violations } = await new AxeBuilder({ page })
    .options({ runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"], rules: { "heading-order": { enabled: true } } })
    .analyze();
  const found = violations.map((each) => `${each.id}: ${each.nodes.map((node) => node.target.join(" ")).join(", ")}`);
  expect(found, `accessibility on ${where}`).toEqual([]);
}

/** Presses Tab until the element has the focus, as someone without a mouse would. */
export async function tabTo(page: Page, target: Locator): Promise<void> {
  for (let presses = 0; presses < 80; presses += 1) {
    if (await target.evaluate((element) => element === document.activeElement)) return;
    await page.keyboard.press("Tab");
  }
  throw new Error(`Could not reach ${String(target)} with the keyboard.`);
}

/** The browser's recognizer cannot be used in a test, so this one hears what the test says. */
export const fakeRecognizer = () => {
  class FakeRecognizer {
    onresult: ((event: object) => void) | null = null;
    onerror: ((event: object) => void) | null = null;
    onend: (() => void) | null = null;
    start() {
      Reflect.set(window, "hear", (...pieces: string[]) => {
        this.onresult?.({ results: pieces.map((transcript) => [{ transcript }]) });
      });
      Reflect.set(window, "failWith", (error: string) => {
        this.onerror?.({ error });
        this.onend?.();
      });
    }
    stop() {
      this.onend?.();
    }
    abort() {
      this.onend?.();
    }
  }
  Reflect.set(window, "SpeechRecognition", FakeRecognizer);
};
export const say = (page: Page, name: "hear" | "failWith", ...values: string[]) =>
  page.evaluate(([key, words]) => {
    (Reflect.get(window, key) as (...all: string[]) => void)(...words);
  }, [name, values] as const);

/** Reads a downloaded PDF with a program that is not ours. */
export async function readPdf(download: Download): Promise<string> {
  const file = await getDocument({ data: new Uint8Array(await readFile(await download.path())), verbosity: 0 }).promise;
  const words: string[] = [];
  for (let number = 1; number <= file.numPages; number += 1) {
    const { items } = await (await file.getPage(number)).getTextContent();
    words.push(...items.flatMap((item) => ("str" in item ? [item.str] : [])));
  }
  await file.loadingTask.destroy();
  return words.join("\n");
}
