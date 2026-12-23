/**
 * Takes the pictures in docs/images from the running app.
 *
 *   npm run build && npm run preview -w @ai-quotes/web -- --port 4173
 *   node scripts/screenshots.ts
 */
import { chromium, type Page } from "@playwright/test";

const BASE = "http://localhost:4173/";
const OUT = "docs/images";
const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1280, height: 800 };

const browser = await chromium.launch();

async function capture(
  name: string,
  viewport: typeof PHONE,
  scheme: "light" | "dark",
  prepare: (page: Page) => Promise<void>,
): Promise<void> {
  const context = await browser.newContext({ viewport, colorScheme: scheme, deviceScaleFactor: 2, locale: "en-US" });
  const page = await context.newPage();
  await page.goto(BASE);
  await page.getByRole("button", { name: "Enter as the owner" }).click();
  await page.getByRole("link", { name: /Basement finishing/ }).waitFor();
  await prepare(page);
  // The screen title takes the focus on arrival; a picture does not need its ring.
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  });
  await page.screenshot({ path: `${OUT}/${name}.png` });
  await context.close();
}

/** For pictures of the home screen, which is where entering lands. */
const asArrived = () => Promise.resolve();

const openQuote = async (page: Page) => {
  await page.getByRole("link", { name: /Basement finishing/ }).click();
  await page.getByTestId("total").waitFor();
};

await capture("home-phone", PHONE, "light", asArrived);
await capture("editor-desktop", DESKTOP, "light", openQuote);
await capture("editor-phone", PHONE, "light", async (page) => {
  await openQuote(page);
  await page.getByRole("heading", { name: "Items" }).evaluate((heading) => {
    heading.scrollIntoView();
  });
});
await capture("preview-phone", PHONE, "light", async (page) => {
  await openQuote(page);
  await page.getByRole("button", { name: "Preview as customer" }).filter({ visible: true }).first().click();
  await page.getByRole("dialog").waitFor();
});
await capture("price-list-desktop", DESKTOP, "light", async (page) => {
  await page.getByRole("link", { name: "Price list" }).click();
  await page.getByText("Paint ceiling").waitFor();
});
await capture("home-dark-desktop", DESKTOP, "dark", asArrived);

/** A sample job in a new quote, as a visitor of the demo sees it. */
const draftWithAssistant = async (page: Page) => {
  await page.getByRole("button", { name: "New quote" }).click();
  await page.getByLabel("What is the job?").fill("Hall bathroom");
  await page.getByLabel("New customer").check();
  await page.getByLabel("Customer name").fill("Robin Sample");
  await page.getByRole("button", { name: "Create quote" }).click();
  await page.getByRole("button", { name: "Hall bathroom" }).click();
  await page.getByRole("button", { name: "Prepare a draft" }).click();
  await page.getByText(/^Added 6 lines/).waitFor();
};
await capture("assistant-phone", PHONE, "light", async (page) => {
  await draftWithAssistant(page);
  await page.locator("summary").evaluate((panel) => {
    panel.scrollIntoView();
  });
});
await capture("draft-phone", PHONE, "light", async (page) => {
  await draftWithAssistant(page);
  await page.getByRole("group", { name: "Line 4" }).evaluate((line) => {
    line.scrollIntoView();
  });
});

await browser.close();
