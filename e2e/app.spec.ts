import { expect, test } from "@playwright/test";
import {
  enter,
  expectAccessible,
  expectNoOverflow,
  expectSaved,
  goTo,
  openQuote,
  PNG,
  tabTo,
  VIEWPORTS,
  watch,
} from "./support.ts";

for (const viewport of VIEWPORTS) {
  test.describe(`on a ${viewport.name}`, () => {
    test.use({ viewport: viewport.size });

    test("writes a quote from start to finish", async ({ page, baseURL }) => {
      const problems = watch(page, baseURL);
      await enter(page);

      await page.getByRole("button", { name: "New quote" }).click();
      await page.getByLabel("What is the job?").fill("Guest room refresh");
      await page.getByLabel("New customer").check();
      await page.getByLabel("Customer name").fill("Robin Sample");
      await page.getByRole("button", { name: "Create quote" }).click();
      await expect(page.getByRole("heading", { level: 1, name: "Quote #13" })).toBeVisible();

      const search = page.getByLabel("Add from your price list");
      await search.fill("paint walls");
      await expect(page.getByRole("button", { name: /Paint walls, two coats/ })).toBeVisible();
      await search.press("Enter");
      // The quantity of the new line is ready to be typed.
      await expect(page.getByLabel("Quantity")).toBeFocused();
      await page.keyboard.type("200");
      await search.fill("plumber");
      await page.getByRole("button", { name: /^Plumber/ }).click();
      await page.getByRole("group", { name: "Line 2" }).getByLabel("Quantity").fill("2");

      // $480.00 + $250.00, plus 8.25 % tax; the deposit is 30 % of the total.
      await expect(page.getByTestId("total")).toHaveText("$790.23");
      await expect(page.getByText("$237.07")).toBeVisible();
      await expect(page.getByText(/Your margin:/)).toBeVisible();

      await page.getByLabel("Notes for the customer").fill("Two coats in the color you chose.");
      await page.getByLabel("Private notes").fill("Key is under the mat.");
      await page.getByLabel("Add photos").setInputFiles({ name: "room.png", mimeType: "image/png", buffer: PNG });
      await expect(page.getByRole("img", { name: "Job photo room.png" })).toBeVisible();
      await expectSaved(page);

      await page.getByRole("button", { name: "Preview as customer" }).filter({ visible: true }).first().click();
      const preview = page.getByRole("dialog", { name: "What your customer will see" });
      await expect(preview.getByText("$790.23")).toBeVisible();
      await expect(preview.getByText("Robin Sample")).toBeVisible();
      await expect(preview.getByText("Two coats in the color you chose.")).toBeVisible();
      await expect(preview).not.toContainText(/margin|cost|under the mat/i);
      // The job photo is for the contractor, and this company has no logo yet.
      await expect(preview.getByRole("img")).toHaveCount(0);
      await expectNoOverflow(page, "the preview");
      await page.keyboard.press("Escape");
      await expect(preview).toBeHidden();

      await page.getByRole("link", { name: "All quotes" }).click();
      const row = page.getByRole("link", { name: /Guest room refresh/ });
      await expect(row).toContainText("$790.23");
      await expect(row).toContainText("Draft");

      await page.reload();
      await openQuote(page, "Guest room refresh");
      await expect(page.getByTestId("total")).toHaveText("$790.23");
      await expect(page.getByLabel("Private notes")).toHaveValue("Key is under the mat.");
      await expect(page.getByRole("img", { name: "Job photo room.png" })).toBeVisible();
      await page.getByRole("button", { name: "Remove photo room.png" }).click();
      await expect(page.getByText("No photos yet.")).toBeVisible();
      expect(problems).toEqual([]);
    });

    for (const scheme of ["light", "dark"] as const) {
      test(`fits and is readable on every screen in the ${scheme} theme`, async ({ page, baseURL }) => {
        await page.emulateMedia({ colorScheme: scheme });
        const problems = watch(page, baseURL);
        const check = async (where: string) => {
          await expectNoOverflow(page, where);
          await expectAccessible(page, where);
        };

        await page.goto("/");
        await expect(page.getByRole("button", { name: "Enter as the owner" })).toBeVisible();
        await check("entry");
        await enter(page);
        await expect(page.getByRole("link", { name: /Basement finishing/ })).toBeVisible();
        await check("home");

        await page.getByRole("button", { name: "New quote" }).click();
        await expect(page.getByRole("button", { name: /Jordan Blake/ })).toBeVisible();
        await page.getByRole("button", { name: "Create quote" }).click();
        await check("new quote, with what is missing");
        await page.keyboard.press("Escape");

        await openQuote(page, "Laundry room");
        await expect(page.getByTestId("total")).toBeVisible();
        await page.getByLabel("Add from your price list").fill("paint");
        await expect(page.getByRole("button", { name: /Paint ceiling/ })).toBeVisible();
        await check("editor");
        await page.getByRole("button", { name: "Preview as customer" }).filter({ visible: true }).first().click();
        await check("preview");
        await page.keyboard.press("Escape");

        await page.getByRole("link", { name: "All quotes" }).click();
        await openQuote(page, "Counter and lighting");
        await expect(page.getByText("Viewed by the customer")).toBeVisible();
        await expect(page.getByText("We are closed on Mondays.", { exact: false }).first()).toBeVisible();
        await check("a sent quote");

        await goTo(page, "Customers");
        await expect(page.getByText("Lakeside Coffee")).toBeVisible();
        await check("customers");
        await page.getByRole("button", { name: "New customer" }).click();
        await check("new customer");
        await page.keyboard.press("Escape");

        await goTo(page, "Price list");
        await expect(page.getByText("Paint ceiling")).toBeVisible();
        await check("price list");
        await page.getByRole("link", { name: "Import CSV" }).click();
        await page.getByLabel("Or paste it here").fill("name,unit,price\nNew thing,each,5\nBad,bucket,x");
        await page.getByRole("button", { name: "Preview" }).click();
        await expect(page.getByText("1 new, 0 changed, 0 unchanged, 1 with errors")).toBeVisible();
        await check("import");

        await goTo(page, "Settings");
        await expect(page.getByLabel("Company name")).toBeVisible();
        await check("settings");
        expect(problems).toEqual([]);
      });
    }
  });
}

test("can be used with the keyboard alone", async ({ page }) => {
  await page.goto("/");
  const owner = page.getByRole("button", { name: "Enter as the owner" });
  await expect(owner).toBeVisible();
  await tabTo(page, owner);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 1, name: "Quotes" })).toBeFocused();

  await tabTo(page, page.getByRole("button", { name: "New quote" }));
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("What is the job?")).toBeFocused();
  await page.keyboard.type("Keyboard job");
  const customer = page.getByRole("button", { name: /Casey Nguyen/ });
  await expect(customer).toBeVisible();
  await tabTo(page, customer);
  await page.keyboard.press("Enter");
  await tabTo(page, page.getByRole("button", { name: "Create quote" }));
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 1, name: /Quote #/ })).toBeVisible();

  const search = page.getByLabel("Add from your price list");
  await tabTo(page, search);
  await page.keyboard.type("toilet");
  await expect(page.getByRole("button", { name: /Install toilet/ })).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("Quantity")).toBeFocused();
  await page.keyboard.type("2");
  await expect(page.getByTestId("total")).toHaveText("$822.70");

  const preview = page.getByRole("button", { name: "Preview as customer" }).filter({ visible: true }).first();
  await tabTo(page, preview);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  // The focus comes back to where it was.
  await expect(preview).toBeFocused();
});

test("keeps what was typed when the page is reloaded mid-draft", async ({ page }) => {
  await enter(page);
  await openQuote(page, "Basement finishing");

  // Reload at once, long before the pause that precedes saving is over.
  await page.getByLabel("Job title").fill("Basement, half typed");
  await page.reload();
  await expect(page.getByLabel("Job title")).toHaveValue("Basement, half typed");
  await expectSaved(page);

  // A field that cannot be saved yet survives too.
  const quantity = page.getByRole("group", { name: "Line 1" }).getByLabel("Quantity");
  await quantity.fill("12 or so");
  await page.getByLabel("Notes for the customer").fill("Still deciding.");
  await expect(page.getByTestId("save-status")).toHaveAttribute("data-status", "invalid");
  await page.reload();
  await expect(quantity).toHaveValue("12 or so");
  await expect(page.getByLabel("Notes for the customer")).toHaveValue("Still deciding.");
  await quantity.fill("12");
  await expectSaved(page);
  await page.reload();
  await expect(quantity).toHaveValue("12");
  await expect(page.getByLabel("Notes for the customer")).toHaveValue("Still deciding.");
});

test("does not let one tab silently overwrite another", async ({ context }) => {
  const first = await context.newPage();
  await enter(first);
  await openQuote(first, "Basement finishing");
  const second = await context.newPage();
  await second.goto(first.url());
  await expect(second.getByLabel("Job title")).toHaveValue("Basement finishing");

  await first.getByLabel("Job title").fill("Saved by the first tab");
  await expectSaved(first);
  await second.getByLabel("Job title").fill("Typed in the second tab");
  await expect(second.getByRole("heading", { name: "This quote changed somewhere else" })).toBeVisible();

  await second.getByRole("button", { name: "Keep my version" }).click();
  await expect(second.getByLabel("Job title")).toHaveValue("Typed in the second tab");
  await expectSaved(second);
  await first.reload();
  await expect(first.getByLabel("Job title")).toHaveValue("Typed in the second tab");
});

test("stays usable with very long names, 200 lines and seven-figure amounts", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const long = "Extraordinarilylongunbrokenname".repeat(7).slice(0, 200);
  await enter(page);
  await page.getByRole("button", { name: "New quote" }).click();
  await page.getByLabel("What is the job?").fill(long);
  await page.getByLabel("New customer").check();
  await page.getByLabel("Customer name").fill(long);
  await page.getByRole("button", { name: "Create quote" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /Quote #/ })).toBeVisible();

  // 200 lines by hand would test the robot, not the app: they are placed where the
  // editor keeps unsaved work, and the app restores and saves them.
  await page.getByLabel("Job title").fill(long.slice(0, 199));
  await page.evaluate((description) => {
    const key = Object.keys(localStorage).find((each) => each.startsWith("ai-quotes.draft.")) ?? "";
    const backup = JSON.parse(localStorage.getItem(key) ?? "{}") as { form: { lines: unknown[] } };
    backup.form.lines = Array.from({ length: 200 }, (_, index) => ({
      id: crypto.randomUUID(),
      priceItemId: null,
      description: index === 0 ? description : `Room ${String(index + 1)}`,
      unit: "each",
      quantity: "1",
      price: "7500.00",
      costCents: null,
    }));
    localStorage.setItem(key, JSON.stringify(backup));
    location.reload();
  }, long);

  const last = page.getByRole("group", { name: "Line 200", includeHidden: true });
  await expect(last).toBeAttached();
  await expectSaved(page);
  await expect(page.getByTestId("total")).toHaveText("$1,623,750.00");
  await expectNoOverflow(page, "a long editor");

  await page.getByRole("button", { name: /^Room 200/ }).click();
  await last.getByLabel("Quantity").fill("2");
  await expect(page.getByTestId("total")).toHaveText("$1,631,868.75");
  await expectSaved(page);

  await page.getByRole("button", { name: "Preview as customer" }).filter({ visible: true }).first().click();
  await expect(page.getByRole("dialog").getByRole("row")).toHaveCount(201);
  await expectNoOverflow(page, "a long preview");
  await page.keyboard.press("Escape");

  await page.reload();
  await expect(page.getByTestId("total")).toHaveText("$1,631,868.75");
  await page.getByRole("link", { name: "All quotes" }).click();
  // The editor shows the same amount until the list has replaced it.
  await expect(page.getByRole("heading", { level: 1, name: "Quotes" })).toBeVisible();
  await expect(page.getByText("$1,631,868.75")).toBeVisible();
  await expectNoOverflow(page, "a list with long names");
});

test("lists a long price list to its end", async ({ page }) => {
  await enter(page);
  await goTo(page, "Price list");
  await page.getByRole("link", { name: "Import CSV" }).click();
  const rows = Array.from({ length: 140 }, (_, index) => `Zz item ${String(index).padStart(3, "0")},each,1`);
  await page.getByLabel("Or paste it here").fill(["name,unit,price", ...rows].join("\n"));
  await page.getByRole("button", { name: "Preview" }).click();
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await expect(page.getByText("Your price list was updated.")).toBeVisible();
  await page.getByRole("link", { name: "← Price list" }).click();
  const more = page.getByRole("button", { name: "Show more" });
  const last = page.getByText("Zz item 139");
  await expect(more).toBeVisible();
  // 60 sample items and 140 imported ones, 50 at a time.
  for (let shown = 50; shown < 200; shown += 50) {
    await expect(page.getByRole("button", { name: /^Edit / })).toHaveCount(shown);
    await more.click();
  }
  await expect(page.getByRole("button", { name: /^Edit / })).toHaveCount(200);
  await expect(last).toBeAttached();
  await expect(more).toHaveCount(0);
});

test("shows the new logo as soon as it replaces the old one", async ({ page }) => {
  await enter(page);
  await goTo(page, "Settings");
  const logo = page.getByRole("img", { name: "Maple Harbor Renovations logo" });
  const choose = page.getByLabel("Choose a logo");
  await choose.setInputFiles({ name: "a.png", mimeType: "image/png", buffer: PNG });
  await expect(logo).toBeVisible();
  const before = await logo.getAttribute("src");
  await choose.setInputFiles({ name: "b.png", mimeType: "image/png", buffer: PNG });
  await expect(logo).not.toHaveAttribute("src", before ?? "");
  await page.getByRole("button", { name: "Remove logo" }).click();
  await expect(logo).toHaveCount(0);
});

test("drops the price of a line when its unit changes", async ({ page }) => {
  await enter(page);
  await openQuote(page, "Basement finishing");
  const line = page.getByRole("group", { name: "Line 1" });
  await line.getByLabel("Unit", { exact: true }).selectOption("hour");
  await expect(line.getByLabel("Unit price")).toHaveValue("");
  await expect(page.getByText("Frame interior wall has no price.")).toBeVisible();
  await expectSaved(page);
  await page.reload();
  await expect(line.getByLabel("Unit price")).toHaveValue("");
});

test("shows an employee no costs and no settings to change", async ({ page }) => {
  await enter(page, "employee");
  await openQuote(page, "Basement finishing");
  await expect(page.getByTestId("total")).toBeVisible();
  await expect(page.getByRole("main")).not.toContainText(/margin|cost/i);
  await goTo(page, "Price list");
  await expect(page.getByText("Only the owner can change prices.")).toBeVisible();
  await expect(page.getByRole("button", { name: "New item" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Import CSV" })).toHaveCount(0);
  await expect(page.getByRole("main")).not.toContainText("Your cost");
  await goTo(page, "Settings");
  await expect(page.getByText("Only the owner can change company settings.")).toBeVisible();
  await expect(page.getByLabel("Company name")).toHaveCount(0);
});

test("manages customers and prices, and imports a spreadsheet", async ({ page }) => {
  await enter(page);
  await goTo(page, "Customers");
  await page.getByRole("button", { name: "New customer" }).click();
  await page.getByLabel("Name", { exact: true }).fill("Morgan Example");
  await page.getByRole("textbox", { name: "Email" }).fill("not-an-address");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Enter a valid email address.")).toBeVisible();
  await page.getByRole("textbox", { name: "Email" }).fill("morgan@example.test");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("morgan@example.test")).toBeVisible();
  await page.getByRole("button", { name: "Edit Morgan Example" }).click();
  await page.getByRole("button", { name: "Archive" }).click();
  await expect(page.getByText("morgan@example.test")).toHaveCount(0);

  await goTo(page, "Price list");
  await page.getByRole("link", { name: "Import CSV" }).click();
  await page.getByLabel("CSV file").setInputFiles({
    name: "precios.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("partida;unidad;precio\nPintar cerca;pie lineal;6,50\nPuerta;c/u;1.234,00\n"),
  });
  await page.getByRole("button", { name: "Preview" }).click();
  await expect(page.getByText("2 new, 0 changed, 0 unchanged, 0 with errors")).toBeVisible();
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await expect(page.getByText("Your price list was updated.")).toBeVisible();

  await page.getByRole("link", { name: "← Price list" }).click();
  await page.getByLabel("Search by name or category").fill("pintar cerca");
  await expect(page.getByText("$6.50 / linear ft")).toBeVisible();
  await page.getByRole("button", { name: "Edit Pintar cerca" }).click();
  await page.getByLabel("Price", { exact: true }).fill("7.25");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("$7.25 / linear ft")).toBeVisible();
});

test("applies company settings to new quotes and speaks Spanish", async ({ page, baseURL }) => {
  const problems = watch(page, baseURL);
  await enter(page);
  await goTo(page, "Settings");
  await page.getByLabel("Rate (%)").fill("10");
  await page.getByLabel("Language of your quotes").selectOption("es");
  await page.getByRole("button", { name: "Save company settings" }).click();
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  // The settings load again after a save. That used to take the message away.
  await page.waitForTimeout(1_000);
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  // A second save in the same visit is not mistaken for someone else's change.
  await page.getByLabel("Quotes are valid for (days)").fill("45");
  await page.getByRole("button", { name: "Save company settings" }).click();
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  await page.getByLabel("Choose a logo").setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: PNG });
  await expect(page.getByRole("img", { name: "Maple Harbor Renovations logo" })).toBeVisible();

  await page.getByLabel("Language of the app").selectOption("es");
  await expect(page.locator("html")).toHaveAttribute("lang", "es");
  await page.getByRole("link", { name: "Cotizaciones" }).click();
  await page.getByRole("button", { name: "Nueva cotización" }).click();
  await page.getByLabel("¿Qué trabajo es?").fill("Cerca del patio");
  await page.getByRole("button", { name: /Iñaki Muñoz/ }).click();
  await page.getByRole("button", { name: "Crear cotización" }).click();
  const search = page.getByLabel("Agregar de tu lista de precios");
  // Searching without the accent or the capital still finds it.
  await search.fill("install fence");
  await expect(page.getByRole("button", { name: /Install fence/ })).toBeVisible();
  await search.press("Enter");
  await expect(page.getByTestId("total")).toHaveText("$63.80");
  await page.getByRole("button", { name: "Ver como cliente" }).filter({ visible: true }).first().click();
  const preview = page.getByRole("dialog");
  await expect(preview.getByRole("img", { name: "Logo de Maple Harbor Renovations" })).toBeVisible();
  await expect(preview.getByText("Preparada para")).toBeVisible();
  await expectAccessible(page, "the preview in Spanish");
  expect(problems).toEqual([]);
});

test("leaves a sent quote as it is and starts a new version", async ({ page }) => {
  await enter(page);
  await openQuote(page, "Kitchen refresh");
  await expect(page.getByLabel("Job title")).toHaveCount(0);
  await expect(page.getByLabel("Add photos")).toHaveCount(0);
  await page.getByRole("button", { name: "Create a new version" }).click();
  await expect(page.getByText("Version 2")).toBeVisible();
  await expect(page.getByLabel("Job title")).toHaveValue("Kitchen refresh");
  await page.getByRole("button", { name: "Duplicate" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Quote #13" })).toBeVisible();
});
