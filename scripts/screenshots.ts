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
const DESKTOP = { width: 1440, height: 900 };

const IN_SPANISH = "Entrar como dueño";

const browser = await chromium.launch();

async function capture(
  name: string,
  viewport: typeof PHONE,
  scheme: "light" | "dark",
  prepare: (page: Page) => Promise<void>,
  enter = "Enter as the owner",
): Promise<void> {
  const context = await browser.newContext({ viewport, colorScheme: scheme, deviceScaleFactor: 2, locale: "en-US", reducedMotion: "reduce" });
  const page = await context.newPage();
  await page.goto(BASE);
  if (enter === IN_SPANISH) await page.getByRole("button", { name: "Español" }).click();
  await page.getByRole("button", { name: enter }).click();
  await page.getByRole("link", { name: /Basement finishing|Terminar el sótano/ }).waitFor();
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
  await page.getByRole("heading", { name: "Items" }).evaluate((heading) => {
    heading.scrollIntoView();
  });
});

/** Signs on the open page of a customer, whose labels are in the language of the quote. */
const drawName = async (page: Page, choice: string, padName: string) => {
  await page.getByLabel(choice, { exact: true }).check();
  const pad = page.getByRole("img", { name: padName });
  await pad.evaluate((element) => {
    element.closest("form")?.scrollIntoView({ block: "end" });
  });
  const box = await pad.boundingBox();
  if (box === null) throw new Error("The signature box is not on screen.");
  const name = [[8, 70], [16, 20], [22, 75], [27, 45], [33, 70], [38, 42], [42, 68], [48, 40], [53, 68], [60, 45], [67, 66], [90, 40]];
  for (const [index, [x = 0, y = 0]] of name.entries()) {
    await page.mouse.move(box.x + (box.width * x) / 100, box.y + (box.height * y) / 100, { steps: 4 });
    if (index === 0) await page.mouse.down();
  }
  await page.mouse.up();
};

/** On a phone each line is a summary, and what can be changed is inside. */
const openLastLine = (page: Page) => page.locator(".line-summary").last().click();

/** What the customer opens, once the contractor has sent it. */
await capture("customer-phone", PHONE, "light", async (page) => {
  await openQuote(page);
  await openLastLine(page);
  await page.getByLabel("Optional: the customer decides").last().check();
  await page.getByTestId("save-status").getByText("All changes saved").waitFor();
  await page.getByRole("button", { name: "Send to the customer" }).click();
  await page.getByRole("button", { name: "Send quote" }).click();
  await page.goto(await page.getByLabel("Link", { exact: true }).inputValue());
  await page.getByLabel(/^Add /).check();
  await drawName(page, "Draw your name", "Draw your name here");
  await page.getByRole("button", { name: /^Accept for/ }).waitFor();
});

/** The same three steps for the README in Spanish. */
const draftInSpanish = async (page: Page, sample: string, added: RegExp) => {
  await page.getByRole("button", { name: "Nueva cotización" }).click();
  await page.getByLabel("¿Qué trabajo es?").fill(sample);
  await page.getByLabel("Cliente nuevo").check();
  await page.getByLabel("Nombre del cliente").fill("Ana Ejemplo");
  await page.getByRole("button", { name: "Crear cotización" }).click();
  await page.getByLabel("Idioma de la cotización").selectOption({ label: "Español" });
  await page.getByRole("button", { name: sample }).click();
  await page.getByRole("button", { name: "Preparar borrador" }).click();
  await page.getByText(added).waitFor();
};
await capture("assistant-phone-es", PHONE, "light", async (page) => {
  await draftInSpanish(page, "Oficina pequeña", /^Se agregaron \d+ líneas/);
  await page.locator("summary").evaluate((panel) => {
    panel.scrollIntoView();
  });
}, IN_SPANISH);
await capture("draft-phone-es", PHONE, "light", async (page) => {
  await draftInSpanish(page, "Oficina pequeña", /^Se agregaron \d+ líneas/);
  await page.getByText("Falta confirmar:").first().evaluate((mark) => {
    mark.scrollIntoView({ block: "center" });
  });
}, IN_SPANISH);
await capture("customer-phone-es", PHONE, "light", async (page) => {
  await draftInSpanish(page, "Sala y pasillo", /^Se agregaron \d+ líneas/);
  await openLastLine(page);
  await page.getByLabel("Opcional: el cliente decide").last().check();
  await page.getByTestId("save-status").getByText("Todo guardado").waitFor();
  await page.getByRole("button", { name: "Enviar al cliente" }).click();
  await page.getByRole("button", { name: "Enviar cotización" }).click();
  await page.goto(await page.getByLabel("Enlace", { exact: true }).inputValue());
  await page.getByLabel(/^Agregar /).check();
  await drawName(page, "Firmar con el dedo", "Firma aquí");
  await page.getByRole("button", { name: /^Aceptar por/ }).waitFor();
}, IN_SPANISH);

await browser.close();
