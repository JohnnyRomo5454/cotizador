/** The demo as it is published: under a project path, and opened from a slow phone. */
import { expect, test, type Page } from "@playwright/test";
import { PREFIX, serveStatic, type Served } from "./static-server.ts";
import { expectSaved, readPdf, watch } from "./support.ts";

test.describe("under the path of a GitHub Pages project", () => {
  let site: Served;
  test.beforeAll(async () => {
    site = await serveStatic();
  });
  test.afterAll(async () => {
    await site.close();
  });

  test("every screen opens, and opens again after a reload", async ({ page }) => {
    test.setTimeout(120_000);
    const problems = watch(page, site.url);
    const reloaded = async (name: string | RegExp) => {
      const heading = page.getByRole("heading", { level: 1, name, exact: true });
      await expect(heading).toBeVisible();
      await page.reload();
      await expect(heading).toBeVisible();
    };

    await page.goto(site.url);
    await reloaded("Quotes built from your own price list");
    await page.getByRole("button", { name: "Enter as the owner" }).click();
    await reloaded("Quotes");
    for (const [hash, heading] of [
      ["customers", "Customers"],
      ["prices", "Price list"],
      ["prices/import", "Import a price list"],
      ["settings", "Settings"],
      ["mailbox", "Demo mailbox"],
      ["", "Quotes"],
    ] as const) {
      await page.goto(`${site.url}#/${hash}`);
      await reloaded(heading);
    }

    await page.getByRole("button", { name: "New quote" }).click();
    await page.getByLabel("What is the job?").fill("Deck boards");
    await page.getByRole("button", { name: /Jordan Blake/ }).click();
    await page.getByRole("button", { name: "Create quote" }).click();
    await page.getByRole("button", { name: "Add a custom line" }).click();
    const line = page.getByRole("group", { name: "Line 1", exact: true });
    await line.getByLabel("Description").fill("Replace boards");
    await line.getByLabel("Quantity").fill("1");
    await line.getByLabel(/price/i).fill("100");
    await expectSaved(page);
    await reloaded(/Quote #/);

    await page.getByRole("button", { name: "Send to the customer" }).click();
    await page.getByRole("button", { name: "Send quote" }).click();
    const link = await page.getByLabel("Link", { exact: true }).inputValue();
    expect(link.startsWith(`${site.url}#/q/`)).toBe(true);
    await reloaded(/Quote #/);

    await page.goto(link);
    await reloaded(/Quote #/);
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download PDF" }).click();
    expect(await readPdf(await download)).toContain("Replace boards");

    expect(site.paths.filter((path) => !path.startsWith(PREFIX))).toEqual([]);
    expect(problems).toEqual([]);
  });
});

/**
 * Lighthouse calls this "slow 4G": 1.6 Mbit/s and 150 ms, on a processor four
 * times slower. The download limits are what matter most and are exact; the
 * processor is only slowed for the page itself, not for the database worker.
 * https://github.com/GoogleChrome/lighthouse/blob/main/docs/throttling.md
 */
const PHONE = { network: { latencyMs: 150, bytesPerSecond: 200_000 }, cpuSlowdown: 4 };

/** What the page asks for before it can draw anything, read from the page itself. */
function firstScreenWeight(site: Served, html: string): number {
  const needed = [...html.matchAll(/(?:src|href)="\.\/(assets\/[^"]+)"/g)].map(([, name]) => name ?? "");
  expect(needed.length, "the page names its script and styles").toBeGreaterThan(1);
  return ["index.html", ...needed].reduce((total, name) => total + site.weightOf(name), 0);
}

const LIMITS = {
  firstScreen: { bytes: 200_000, ms: 6_000 },
  readyToUse: { bytes: 7_000_000, ms: 75_000 },
};

async function slowDown(page: Page): Promise<void> {
  const session = await page.context().newCDPSession(page);
  await session.send("Emulation.setCPUThrottlingRate", { rate: PHONE.cpuSlowdown });
}

test("a first visit on a slow phone stays within its limits of weight and time", async ({ page }, info) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 390, height: 844 });
  const site = await serveStatic(PHONE.network);
  try {
    await slowDown(page);
    const started = Date.now();
    const first = await page.goto(site.url, { waitUntil: "commit" });
    await expect(page.getByRole("button", { name: "Enter as the owner" })).toBeVisible({ timeout: 30_000 });
    const firstScreen = { bytes: firstScreenWeight(site, (await first?.text()) ?? ""), ms: Date.now() - started };
    await page.getByRole("button", { name: "Enter as the owner" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Quotes", exact: true })).toBeVisible({
      timeout: 120_000,
    });
    const readyToUse = { bytes: site.sent(), ms: Date.now() - started };

    // The heavy PDF fonts wait until someone asks for a PDF.
    expect(site.paths.filter((path) => path.includes("/assets/pdf-"))).toEqual([]);
    const measured = JSON.stringify({ firstScreen, readyToUse });
    info.annotations.push({ type: "slow phone", description: measured });
    console.log(`Slow phone: ${measured}`);
    for (const [name, got] of Object.entries({ firstScreen, readyToUse })) {
      const limit = LIMITS[name as keyof typeof LIMITS];
      expect(got.bytes, `${name}: bytes`).toBeLessThanOrEqual(limit.bytes);
      expect(got.ms, `${name}: milliseconds`).toBeLessThanOrEqual(limit.ms);
    }
  } finally {
    await site.close();
  }
});
