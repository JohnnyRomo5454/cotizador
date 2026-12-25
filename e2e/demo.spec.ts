import { expect, test, type Page } from "@playwright/test";
import { enter, expectAccessible, expectNoOverflow, goTo, watch, openLines } from "./support.ts";

const PHONE = { width: 390, height: 844 };
const bar = (page: Page) => page.getByRole("complementary", { name: "About this demo" });
const tour = (page: Page) => page.getByRole("region", { name: "Guided tour" });
const heading = (page: Page, name: string | RegExp) => page.getByRole("heading", { level: 1, name });

async function addCustomer(page: Page, name: string): Promise<void> {
  await goTo(page, "Customers");
  await page.getByRole("button", { name: "New customer" }).click();
  await page.getByRole("dialog").getByLabel("Name").fill(name);
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await expect(page.getByText(name)).toBeVisible();
}

async function startOver(page: Page): Promise<void> {
  await bar(page).getByRole("button", { name: "Reset demo" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Erase and start over" }).click();
  await expect(page.getByRole("button", { name: "Enter as the owner" })).toBeVisible();
}

test.describe("on a phone", () => {
  test.use({ viewport: PHONE });

  test("the five steps of the tour lead from a price list to an accepted quote", async ({ page, baseURL }) => {
    const problems = watch(page, baseURL);
    await page.goto("/");
    await page.getByRole("button", { name: "Take the 5-step tour" }).click();
    await expect(heading(page, "Quotes")).toBeVisible();
    await expect(bar(page)).toContainText("Invented data.");
    const step = async (number: number, title: string) => {
      await expect(tour(page)).toContainText(`Step ${String(number)} of 5`);
      await expect(tour(page).getByRole("heading", { name: title })).toBeVisible();
      await expectAccessible(page, `tour step ${String(number)}`);
      await expectNoOverflow(page, `tour step ${String(number)}`);
    };
    const next = () => tour(page).getByRole("button", { name: "Next" }).click();

    await step(1, "Every quote in one place");
    await next();
    await expect(heading(page, "Price list")).toBeVisible();
    await step(2, "Your price list sets the prices");
    await next();
    await expect(heading(page, /Quote #/)).toBeVisible();
    await step(3, "Describe the job");
    // Word for word what the tour suggests: it has to leave a quote that can be sent.
    const [, example = ""] = /For example: (.+?\.)/.exec((await tour(page).textContent()) ?? "") ?? [];
    await page.getByRole("textbox", { name: /What does the job need/ }).fill(example);
    await page.getByRole("button", { name: "Prepare a draft" }).click();
    await expect(page.getByTestId("total")).not.toHaveText("$0.00");
    await openLines(page);
    await expect(page.getByRole("group", { name: "Line 1", exact: true }).getByLabel("Quantity")).toHaveValue("432");
    await next();
    await step(4, "Review before anything goes out");
    await tour(page).getByRole("button", { name: "Back" }).click();
    await step(3, "Describe the job");
    await next();
    await page.getByRole("button", { name: "Send to the customer" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Send quote" }).click();
    await expect(page.getByText("The quote was sent.")).toBeVisible();
    await page.keyboard.press("Escape");
    await next();
    await expect(heading(page, "Demo mailbox")).toBeVisible();
    await step(5, "See what your customer sees");
    await expect(page.getByRole("listitem").filter({ has: page.locator("a[href*='#/q/']") }).first()).toContainText("Guest room");

    await page.getByRole("link", { name: /#\/q\// }).first().click();
    await expect(page.getByTestId("quote-state")).toHaveAttribute("data-state", "open");
    await page.getByLabel("Your full name").fill("Demo Visitor");
    await page.getByRole("button", { name: /^Accept for/ }).click();
    await expect(page.getByTestId("quote-state")).toHaveAttribute("data-state", "accepted");
    await page.getByRole("link", { name: "Back to the app" }).click();
    await tour(page).getByRole("button", { name: "Finish tour" }).click();
    await expect(tour(page)).toHaveCount(0);
    expect(problems).toEqual([]);
  });

  test("the tour speaks Spanish, can be left, and is for the owner", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Español" }).click();
    await page.getByRole("button", { name: "Ver en 5 pasos" }).click();
    const guide = page.getByRole("region", { name: "Recorrido guiado" });
    await expect(guide).toContainText("Paso 1 de 5");
    await expectAccessible(page, "tour in Spanish");
    await guide.getByRole("button", { name: "Salir del recorrido" }).click();
    await expect(guide).toHaveCount(0);
    await page.getByRole("button", { name: "Recorrido guiado" }).click();
    await expect(guide).toContainText("Paso 1 de 5");

    await page.getByRole("navigation").getByRole("link", { name: "Ajustes" }).click();
    await page.getByRole("button", { name: "Salir", exact: true }).click();
    await page.getByRole("button", { name: "Entrar como empleado" }).click();
    await expect(heading(page, "Cotizaciones")).toBeVisible();
    await expect(page.getByRole("button", { name: "Reiniciar demo" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Recorrido guiado" })).toHaveCount(0);
  });
});

test("resetting brings the sample data back, in every open tab", async ({ page, context }) => {
  await enter(page);
  await addCustomer(page, "Only Until Reset");
  const second = await context.newPage();
  await second.goto("/#/customers");
  await expect(second.getByText("Only Until Reset")).toBeVisible();

  await bar(page).getByRole("button", { name: "Reset demo" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByText("Only Until Reset")).toBeVisible();
  await startOver(page);

  // The other tab reloads by itself and lets go of the old data.
  await expect(second.getByRole("button", { name: "Enter as the owner" })).toBeVisible();
  await page.getByRole("button", { name: "Enter as the owner" }).click();
  await goTo(page, "Customers");
  await expect(page.getByText("Jordan Blake")).toBeVisible();
  await expect(page.getByText("Only Until Reset")).toHaveCount(0);
});

/** What a private window or a browser with blocked storage does. */
const blockStorage = () => {
  const refuse = () => {
    throw new DOMException("Storage is blocked.", "SecurityError");
  };
  Object.defineProperty(window, "localStorage", { get: refuse });
  IDBFactory.prototype.open = refuse;
};

test("works without any storage, and says that nothing will be kept", async ({ page, baseURL }) => {
  const problems = watch(page, baseURL);
  await page.addInitScript(blockStorage);
  await enter(page);
  await expect(bar(page)).toContainText("does not let the page save anything");
  await expectAccessible(page, "no storage");
  await addCustomer(page, "Gone On Reload");

  await page.reload();
  await page.getByRole("button", { name: "Enter as the owner" }).click();
  await goTo(page, "Customers");
  await expect(page.getByText("Jordan Blake")).toBeVisible();
  await expect(page.getByText("Gone On Reload")).toHaveCount(0);
  expect(problems).toEqual([]);
});

async function prepare(page: Page, version: "older" | "newer"): Promise<void> {
  await page.goto(`/backend-check.html?prepare=${version}`);
  await expect(page.getByRole("status")).toHaveText("Prepared.");
}

test("brings data stored by an older version up to date and keeps it", async ({ page, baseURL }) => {
  await prepare(page, "older");
  const problems = watch(page, baseURL);
  await enter(page);
  await goTo(page, "Customers");
  await expect(page.getByText("Kept From Before")).toBeVisible();
  // What came after that version works on the same data.
  await goTo(page, "Quotes");
  await expect(page.getByRole("heading", { name: "Three steps to your first quote" })).toBeVisible();
  expect(problems).toEqual([]);
});

test("does not spin for ever over data from a newer version, and can start over", async ({ page }) => {
  await prepare(page, "newer");
  await page.goto("/");
  await page.getByRole("button", { name: "Enter as the owner" }).click();
  await expect(heading(page, "The demo could not start")).toBeVisible();
  await expectAccessible(page, "start failure");
  await page.getByRole("button", { name: "Reset demo" }).click();
  await enter(page);
  await goTo(page, "Customers");
  await expect(page.getByText("Jordan Blake")).toBeVisible();
});

test("a first visitor who picks Spanish gets the sample prices and jobs in Spanish", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Español" }).click();
  await page.getByRole("button", { name: "Entrar como dueño" }).click();
  await expect(heading(page, "Cotizaciones")).toBeVisible();
  await expect(page.getByText("Remodelación del baño")).toBeVisible();
  await page.getByRole("navigation").getByRole("link", { name: "Precios" }).click();
  await expect(page.getByText("Pintar paredes, dos manos")).toBeVisible();
  // With changes of their own, another language must not erase them.
  await page.getByRole("navigation").getByRole("link", { name: "Ajustes" }).click();
  await page.getByRole("button", { name: "Salir" }).click();
  await page.getByRole("button", { name: "English" }).click();
  await page.getByRole("button", { name: "Enter as the owner" }).click();
  await expect(page.getByText("Remodelación del baño")).toBeVisible();
});

test("a link opens the demo in its language, and a later choice wins", async ({ page, context }) => {
  await page.goto("/#es");
  await expect(page.locator("html")).toHaveAttribute("lang", "es");
  await page.getByRole("button", { name: "English" }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  // Another tab, because changing the language prepares the sample data again and loads this page by itself.
  const later = await context.newPage();
  await later.goto("/");
  await expect(later.locator("html")).toHaveAttribute("lang", "en");
});

test("the first button writes a job and makes its quote, and only once", async ({ page, baseURL }) => {
  const problems = watch(page, baseURL);
  await page.goto("/");
  await page.getByRole("button", { name: "Make a quote" }).click();
  const job = page.getByRole("textbox", { name: /What does the job need/ });
  await expect(job).toHaveValue(/\.$/);
  await expect(page.getByText(/^Added \d+ lines/)).toBeVisible();
  await expect(page.getByRole("group", { name: "Line 1", exact: true })).toBeVisible();
  await page.getByRole("link", { name: /All quotes/ }).click();
  await page.getByRole("button", { name: "New quote" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  expect(problems).toEqual([]);
});

test("whoever starts to write stops the sample", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Make a quote" }).click();
  const job = page.getByRole("textbox", { name: /What does the job need/ });
  await expect(job).toHaveValue(/^.{5,}/);
  await job.fill("Paint a door");
  await page.waitForTimeout(3500);
  await expect(job).toHaveValue("Paint a door");
  await expect(page.getByText(/^Added \d+ line/)).toHaveCount(0);
});

test("the other demos keep the language, and the contact details stay hidden", async ({ page }) => {
  await page.goto("/?work#es");
  const others = page.getByRole("region", { name: "Prueba otra demo" });
  await expect(others.getByRole("link", { name: "Agentes de IA" })).toHaveAttribute("href", "https://johnnyromo5454.github.io/agents/?work#es");
  await expect(page.getByRole("link", { name: "Demo de Johnny Romo" })).toHaveAttribute("href", "https://johnnyromo5454.github.io/?work");
});
