import { createHash } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { samplePdf } from "../apps/web/src/check/sample-pdf.ts";

const READY = "The backend is running in this browser tab.";

async function expectVisits(page: Page, earlier: number): Promise<void> {
  await expect(page.locator("#visits")).toHaveText(`Records kept from earlier visits: ${String(earlier)}`);
}

test("the backend runs inside the browser, keeps companies apart and saves data", async ({ page, baseURL }) => {
  const problems: string[] = [];
  const outside: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error" || message.type() === "warning") problems.push(message.text());
  });
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("request", (request) => {
    const url = request.url();
    const isAsset = url.startsWith(baseURL ?? "") && !url.includes("/api/");
    if (!isAsset && !url.startsWith("data:") && !url.startsWith("blob:")) outside.push(url);
  });

  await page.goto("/backend-check.html");
  await expect(page.getByRole("status")).toHaveText(READY);
  await expect(page.locator("#results li")).toHaveCount(8);
  await expect(page.locator('#results li[data-passed="true"]')).toHaveCount(8);
  await expectVisits(page, 0);
  // The same quote, printed here by Node and there by the browser.
  const printed = createHash("sha256").update(await samplePdf()).digest("hex");
  await expect(page.locator("#pdf")).toHaveText(`Sample PDF: ${printed}`);

  await page.reload();
  await expectVisits(page, 1);
  expect(problems).toEqual([]);
  expect(outside).toEqual([]);
});

test("several tabs share one database and lose nothing", async ({ context }) => {
  const [first, second] = [await context.newPage(), await context.newPage()];
  await first.goto("/backend-check.html");
  await expectVisits(first, 0);
  await second.goto("/backend-check.html");
  await expectVisits(second, 1);

  // Both write at the same time.
  await Promise.all([first.reload(), second.reload()]);
  for (const page of [first, second]) await expect(page.getByRole("status")).toHaveText(READY);

  // The tab that owns the database closes and the other one takes over.
  await first.close();
  await second.reload();
  await expectVisits(second, 4);
});
