import { expect, test, type Page } from "@playwright/test";
import { enter, expectSaved, goTo, openQuote } from "./support.ts";

async function openImport(page: Page): Promise<void> {
  await enter(page);
  await goTo(page, "Price list");
  await page.getByRole("link", { name: "Import CSV" }).click();
}

const csvFile = (text: string, encoding: BufferEncoding = "utf8") => ({
  name: "prices.csv",
  mimeType: "text/csv",
  buffer: Buffer.from(text, encoding),
});

test("reads a file saved by Excel in the old Windows encoding", async ({ page }) => {
  await openImport(page);
  await page.getByLabel("CSV file").setInputFiles(csvFile("partida;unidad;precio\nInstalación de baño;c/u;12,50\n", "latin1"));
  await expect(page.getByLabel("Or paste it here")).toHaveValue(/Instalación de baño/);
  await page.getByRole("button", { name: "Preview" }).click();
  await expect(page.getByText("1 new, 0 changed, 0 unchanged")).toBeVisible();
});

test("never shows a preview of text that is no longer in the box", async ({ page }) => {
  await openImport(page);
  const box = page.getByLabel("Or paste it here");
  await box.fill("name,unit,price\nFirst thing,each,5");
  // Both in one task, so the answer always arrives after the change.
  await box.evaluate((element: HTMLTextAreaElement) => {
    [...document.querySelectorAll("button")].find((button) => button.textContent === "Preview")?.click();
    // The setter of the prototype: React ignores a change made through its own.
    Reflect.set(HTMLTextAreaElement.prototype, "value", "name,unit,price\nSecond thing,each,9", element);
    element.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const preview = page.getByRole("button", { name: "Preview" });
  await expect(preview).toBeEnabled();
  await expect(page.getByRole("button", { name: "Import", exact: true })).toHaveCount(0);
  await preview.click();
  await expect(page.locator("strong", { hasText: "Second thing" })).toBeVisible();
  await expect(page.locator("strong", { hasText: "First thing" })).toHaveCount(0);
});

test("reads the same file again once it was corrected", async ({ page }) => {
  await openImport(page);
  const file = page.getByLabel("CSV file");
  await file.setInputFiles(csvFile("name,unit,price\nA,each,1"));
  await expect(page.getByLabel("Or paste it here")).toHaveValue(/A,each,1/);
  // A browser only reports a choice that differs from what the field holds.
  await expect(file).toHaveValue("");
});

test("says when the list of problems or the preview is not complete", async ({ page }) => {
  await enter(page);
  await openQuote(page, "Porch repair");
  for (let line = 1; line <= 7; line += 1) {
    await page.getByRole("button", { name: "Add a custom line" }).click();
    await page.getByRole("group", { name: `Line ${String(line)}` }).getByLabel("Description").fill(`Thing ${String(line)}`);
  }
  await expectSaved(page);
  await expect(page.locator("aside").getByText("And 2 more.")).toBeVisible();

  await page.getByRole("group", { name: "Line 1" }).getByLabel("Quantity").fill("12 or so");
  await page.getByRole("button", { name: "Preview as customer" }).filter({ visible: true }).first().click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("may be missing items");
});
