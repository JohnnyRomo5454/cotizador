import { expect, test, type Page } from "@playwright/test";
import {
  enter,
  expectAccessible,
  expectNoOverflow,
  expectSaved,
  fakeRecognizer,
  goTo,
  openQuote,
  readPdf,
  say,
  tabTo,
  VIEWPORTS,
  watch,
} from "./support.ts";

const line = (page: Page, position: number) => page.getByRole("group", { name: `Line ${String(position)}`, exact: true });
const state = (page: Page) => page.getByTestId("quote-state");
const customerTotal = (page: Page) => page.getByTestId("document-total");

async function newQuote(page: Page, title: string): Promise<void> {
  await page.getByRole("button", { name: "New quote" }).click();
  await page.getByLabel("What is the job?").fill(title);
  await page.getByRole("button", { name: /Jordan Blake/ }).click();
  await page.getByRole("button", { name: "Create quote" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /Quote #/ })).toBeVisible();
}

async function addItem(page: Page, search: string, name: RegExp): Promise<void> {
  await page.getByLabel("Add from your price list").fill(search);
  await page.getByRole("button", { name }).first().click();
}

/** Sends what is on screen and gives the link the contractor would share. */
async function send(page: Page): Promise<string> {
  await page.getByRole("button", { name: "Send to the customer" }).click();
  await page.getByRole("button", { name: "Send quote" }).click();
  await expect(page.getByText("The quote was sent.")).toBeVisible();
  return page.getByLabel("Link", { exact: true }).inputValue();
}

async function sentQuote(page: Page, title: string): Promise<string> {
  await enter(page);
  await newQuote(page, title);
  await addItem(page, "toilet", /Install toilet/);
  await addItem(page, "faucet", /Replace faucet/);
  await line(page, 2).getByLabel("Optional: the customer decides").check();
  await expectSaved(page);
  return send(page);
}

async function customerPage(page: Page, url: string): Promise<Page> {
  const customer = await page.context().newPage();
  await customer.goto(url);
  await expect(state(customer)).toBeVisible();
  return customer;
}

async function download(page: Page, name = "Download PDF"): Promise<string> {
  const waiting = page.waitForEvent("download");
  await page.getByRole("button", { name }).click();
  return readPdf(await waiting);
}

/** Every amount of the document on screen. */
const amounts = async (page: Page) =>
  (await page.locator(".document td.number:last-child, .document dd").allInnerTexts()).map((text) => text.trim());

for (const viewport of VIEWPORTS) {
  test.describe(`on a ${viewport.name}`, () => {
    test.use({ viewport: viewport.size });

    test("goes from a dictated job to an accepted quote and its PDF", async ({ page, baseURL }) => {
      const problems = watch(page, baseURL);
      await page.addInitScript(fakeRecognizer);
      await enter(page);
      await newQuote(page, "Dictated bathroom");

      // Dictate.
      await page.getByRole("button", { name: "Dictate", exact: true }).click();
      await say(page, "hear", "Replace the toilet. Replace the faucet. Hang a porch swing.");
      await page.getByRole("button", { name: "Stop dictating" }).click();
      await page.getByRole("button", { name: "Prepare a draft" }).click();
      await expect(line(page, 3).getByLabel("Description")).toHaveValue("Hang a porch swing");

      // Review: work without a price cannot be sent.
      const sendButton = page.getByRole("button", { name: "Send to the customer" });
      await expect(sendButton).toBeDisabled();
      await line(page, 3).getByLabel("Unit price").fill("150.55");
      await line(page, 3).getByLabel("Optional: the customer decides").check();
      await page.getByLabel("Private notes").fill("Secret margin note");
      await expect(sendButton).toBeEnabled();

      // Send, without waiting for the last change to be saved.
      await sendButton.click();
      await expect(page.getByLabel("Email the link to jordan.blake@example.test")).toBeChecked();
      await expectNoOverflow(page, "the send dialog");
      await expectAccessible(page, "the send dialog");
      await page.getByRole("button", { name: "Send quote" }).click();
      await expect(page.getByText("The quote was sent.")).toBeVisible();
      await expectNoOverflow(page, "a quote just sent");
      await expectAccessible(page, "a quote just sent");
      const offered = await customerTotal(page).innerText();

      // The customer gets it by email.
      await page.getByRole("link", { name: "Open the demo mailbox" }).click();
      await expect(page.getByRole("heading", { level: 1, name: "Demo mailbox" })).toBeVisible();
      await expectNoOverflow(page, "the mailbox");
      await expectAccessible(page, "the mailbox");
      await page.getByRole("listitem").filter({ hasText: "Dictated bathroom" }).getByRole("link").click();

      await expect(state(page)).toHaveAttribute("data-state", "open");
      await expect(customerTotal(page)).toHaveText(offered);
      await expect(page.locator("body")).not.toContainText("Secret margin note");
      await expectNoOverflow(page, "the customer's page");
      await expectAccessible(page, "the customer's page");

      // The server recalculates with the optional work.
      await page.getByLabel("Add Hang a porch swing").check();
      await expect(customerTotal(page)).not.toHaveText(offered);
      const chosen = await customerTotal(page).innerText();
      // Printed before accepting, it already has what is ticked.
      const considered = (await download(page)).split("\n");
      for (const amount of await amounts(page)) expect(considered).toContain(amount);
      expect(considered).toContain("Added");
      await page.getByLabel("Your full name").fill("Jordan Blake");
      await page.getByRole("button", { name: `Accept for ${chosen}` }).click();
      await expect(state(page)).toHaveAttribute("data-state", "accepted");
      await expect(state(page)).toBeFocused();
      await expect(page.getByText("Accepted by Jordan Blake")).toBeVisible();
      await expectNoOverflow(page, "an accepted quote");
      await expectAccessible(page, "an accepted quote");

      // The PDF says exactly what the screen says.
      const shown = await amounts(page);
      expect(shown).toContain(chosen);
      const printed = await download(page);
      for (const amount of shown) expect(printed.split("\n")).toContain(amount);
      expect(printed).toContain("Jordan Blake");
      expect(printed).not.toContain("Secret margin note");

      // And the contractor sees and prints the same.
      await page.getByRole("link", { name: "Back to the app" }).click();
      await openQuote(page, "Dictated bathroom");
      await expect(page.getByText(/Accepted on .* · Jordan Blake/)).toBeVisible();
      expect(await amounts(page)).toEqual(shown);
      expect(await download(page)).toBe(printed);
      await expect(page.getByText("Accepted by the customer")).toBeVisible();
      expect(problems).toEqual([]);
    });
  });
}

for (const scheme of ["light", "dark"] as const) {
  test(`the customer signs by hand, on a phone in the ${scheme} theme`, async ({ page }) => {
    await page.setViewportSize(VIEWPORTS[0].size);
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto(await sentQuote(page, "Drawn name"));
    await expect(state(page)).toHaveAttribute("data-state", "open");
    await page.getByLabel("Draw your name", { exact: true }).check();
    const accept = page.getByRole("button", { name: /^Accept for/ });
    await accept.click();
    await expect(page.getByText("Draw your name, or write it instead.")).toBeVisible();

    const pad = page.getByRole("img", { name: "Draw your name here" });
    await pad.scrollIntoViewIfNeeded();
    const box = await pad.boundingBox();
    if (box === null) throw new Error("The signature box is not on screen.");
    await page.mouse.move(box.x + 20, box.y + box.height - 20);
    await page.mouse.down();
    await page.mouse.move(box.x + 90, box.y + 15, { steps: 8 });
    await page.mouse.move(box.x + 160, box.y + box.height - 20, { steps: 8 });
    await page.mouse.up();
    await expectNoOverflow(page, "a drawn name");
    await expectAccessible(page, "a drawn name");
    await accept.click();
    await expect(state(page)).toHaveAttribute("data-state", "accepted");
    await expect(page.getByRole("img", { name: "Name drawn by the customer" })).toBeVisible();
  });
}

test("a double click accepts once, and a second page finds it accepted", async ({ page }) => {
  const url = await sentQuote(page, "Twice");
  const first = await customerPage(page, url);
  const second = await customerPage(page, url);
  for (const each of [first, second]) await each.getByLabel("Your full name").fill("Jordan Blake");
  await second.getByRole("button", { name: "Decline", exact: true }).click();
  await second.getByLabel("Why? This helps the company.").fill("Changed my mind");

  await first.getByRole("button", { name: /^Accept for/ }).dblclick();
  await expect(state(first)).toHaveAttribute("data-state", "accepted");
  await second.getByRole("button", { name: "Decline the quote" }).click();
  // It says what happened instead of an error.
  await expect(state(second)).toHaveAttribute("data-state", "accepted");

  await page.reload();
  await expect(page.getByText("Accepted by the customer")).toHaveCount(1);
  await expect(page.getByText("Declined by the customer")).toHaveCount(0);
});

test("questions go back and forth, and a reason comes with a no", async ({ page }) => {
  const customer = await customerPage(page, await sentQuote(page, "Questions"));
  await customer.getByLabel("Your question").fill("Does it include the old toilet?");
  await customer.getByRole("button", { name: "Send question" }).click();
  await expect(customer.getByText("Your question was sent.", { exact: false })).toBeVisible();

  await page.getByRole("link", { name: "Quotes" }).first().click();
  await expect(page.getByRole("link", { name: /Questions/ }).filter({ hasText: "1 question" })).toBeVisible();
  await openQuote(page, "Questions");
  await page.getByLabel("Answer to “Does it include the old toilet?”").fill("Yes, we take it away.");
  await page.getByRole("button", { name: "Send answer" }).click();
  await expect(page.getByText("Question answered")).toBeVisible();

  await customer.reload();
  await expect(customer.getByText("Yes, we take it away.")).toBeVisible();
  await customer.getByRole("button", { name: "Decline", exact: true }).click();
  await customer.getByRole("button", { name: "Decline the quote" }).click();
  await expect(customer.getByLabel("Why? This helps the company.")).toHaveAttribute("aria-invalid", "true");
  await expectAccessible(customer, "declining");
  await customer.getByLabel("Why? This helps the company.").fill("Too expensive\nfor now");
  await customer.getByRole("button", { name: "Decline the quote" }).click();
  await expect(state(customer)).toHaveAttribute("data-state", "declined");
  await expect(customer.getByRole("button", { name: /^Accept for/ })).toBeHidden();

  await page.reload();
  await expect(page.getByText("Too expensive")).toBeVisible();
});

test("old, turned off and guessed links do not open a quote", async ({ page }) => {
  const url = await sentQuote(page, "Links");
  const customer = await customerPage(page, url);

  // A new version is being written: the old one can be read, but not accepted.
  await page.getByRole("button", { name: "Create a new version" }).click();
  await expect(page.getByTestId("save-status")).toBeVisible();
  await customer.getByLabel("Your full name").fill("Jordan Blake");
  await customer.getByRole("button", { name: /^Accept for/ }).click();
  await expect(state(customer)).toHaveAttribute("data-state", "superseded");
  await expect(customer.getByRole("button", { name: /^Accept for/ })).toBeHidden();

  const newUrl = await send(page);
  expect(newUrl).not.toBe(url);
  await page.getByRole("button", { name: "Turn off every link" }).click();
  await expect(page.getByTestId("open-links")).toHaveText("No link works right now.");
  for (const link of [newUrl, `${url.slice(0, -4)}AAAA`]) {
    await customer.goto("about:blank");
    await customer.goto(link);
    await expect(customer.getByRole("heading", { name: "This link does not work" })).toBeVisible();
  }
  await expectAccessible(customer, "a link that does not work");
});

test("the customer's page speaks the language of the quote and needs no mouse", async ({ page }) => {
  await enter(page);
  await newQuote(page, "Baño del pasillo");
  await page.getByLabel("Language of the quote").selectOption({ label: "Español" });
  await addItem(page, "toilet", /Install toilet/);
  await expectSaved(page);
  await page.goto(await send(page));
  await expect(page.locator("html")).toHaveAttribute("lang", "es");
  await expect(page.getByText(/Puedes aceptar esta cotización hasta el/)).toBeVisible();

  await tabTo(page, page.getByLabel("Tu nombre completo"));
  await page.keyboard.type("Íñigo Muñoz");
  await page.keyboard.press("Enter");
  await expect(state(page)).toHaveAttribute("data-state", "accepted");
  const printed = await download(page, "Descargar PDF");
  expect(printed).toContain("Íñigo Muñoz");
  expect(printed).toContain("Cotización");

  await page.getByRole("link", { name: "Volver a la app" }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
});

test("an employee can prepare a quote but not send it", async ({ page }) => {
  await enter(page, "employee");
  await openQuote(page, "Laundry room");
  await expect(page.getByText("Only the owner can send it to the customer.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Send to the customer" })).toBeHidden();
  await goTo(page, "Quotes");
  await openQuote(page, "Counter and lighting");
  await expect(page.getByText("Not answered yet")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Link for the customer" })).toBeHidden();
});

test("the reminder that was due is in the mailbox, and its link works", async ({ page }) => {
  await enter(page);
  await goTo(page, "Settings");
  await page.getByRole("link", { name: "Open the demo mailbox" }).click();
  const reminder = page.getByRole("listitem").filter({ hasText: "Kitchen refresh" });
  await expect(reminder).toHaveCount(1);
  await reminder.getByRole("link").click();
  await expect(state(page)).toHaveAttribute("data-state", "open");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Maple Harbor");
});
