import { spawn, type ChildProcess } from "node:child_process";
import { expect, test } from "@playwright/test";
import { expectAccessible, expectNoOverflow, expectSaved, watch } from "./support.ts";

const PORT = 4175;
const origin = `http://127.0.0.1:${String(PORT)}`;
let server: ChildProcess;

test.use({ baseURL: `${origin}/`, viewport: { width: 390, height: 844 } });

test.beforeAll(async () => {
  server = spawn(process.execPath, ["e2e/install-server.ts"], {
    env: { ...process.env, PORT: String(PORT) },
    stdio: "inherit",
  });
  await expect
    .poll(async () => (await fetch(`${origin}/api/health`).catch(() => null))?.status, { timeout: 30_000 })
    .toBe(200);
});
test.afterAll(() => {
  server.kill();
});

test("a real install: sign in, quote, send, accept, with nothing of the demo", async ({ page, context, baseURL }) => {
  const problems = watch(page, baseURL);
  let databaseDownloaded = false;
  page.on("request", (request) => {
    if (/\.wasm|\.data$|database\.worker/.test(request.url())) databaseDownloaded = true;
  });
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "Sign in" })).toBeVisible();
  await expect(page.getByText("Demo", { exact: false })).toHaveCount(0);
  await expectAccessible(page, "sign in");
  await expectNoOverflow(page, "sign in");

  await page.getByLabel("Email").fill("owner@example.test");
  await page.getByLabel("Password").fill("not the password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("alert")).toHaveText("That email or password is not right.");
  // The browser reports the refused request itself; nothing else may be wrong.
  expect(problems.splice(0).filter((each) => !each.includes("401"))).toEqual([]);

  await page.getByLabel("Password").fill("correct horse battery");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Quotes" })).toBeVisible();
  await expect(page.getByRole("complementary", { name: "About this demo" })).toHaveCount(0);

  // A new company is told what to do first. The currency can be chosen until there is a quote.
  await expect(page.getByRole("heading", { name: "Three steps to your first quote" })).toBeVisible();
  await expect(page.getByLabel("Search by title, customer or number")).toHaveCount(0);
  await expectAccessible(page, "first day");
  await expectNoOverflow(page, "first day");
  await page.getByRole("link", { name: "Check your company" }).click();
  await page.getByLabel("Currency").selectOption({ label: "Canadian dollars (CAD)" });
  await page.getByRole("button", { name: "Save company settings" }).click();
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Quotes" }).click();

  await page.getByRole("button", { name: "Make your first quote" }).click();
  await page.getByLabel("What is the job?").fill("Roof repair");
  await page.getByText("New customer").click();
  await page.getByLabel("Customer name").fill("Ana Núñez");
  await page.getByRole("button", { name: "Create quote" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /Quote #1/ })).toBeVisible();
  await page.getByRole("button", { name: "Add a custom line" }).click();
  const line = page.getByRole("group", { name: "Line 1", exact: true });
  await line.getByLabel("Description").fill("Replace shingles");
  await line.getByLabel("Quantity").fill("1");
  await line.getByLabel(/price/i).fill("100");
  await expectSaved(page);

  await page.getByRole("button", { name: "Send to the customer" }).click();
  await page.getByRole("button", { name: "Send quote" }).click();
  await expect(page.getByText("The quote was sent.")).toBeVisible();
  const link = await page.getByLabel("Link", { exact: true }).inputValue();
  expect(link.startsWith(`${origin}/#/q/`)).toBe(true);

  // Another browser, as the customer's would be: the link works and nothing says demo.
  const customer = await (await context.browser()?.newContext({ viewport: { width: 390, height: 844 } }))?.newPage();
  if (customer === undefined) throw new Error("No browser.");
  const customerProblems = watch(customer, baseURL);
  await customer.goto(link);
  await expect(customer.getByRole("heading", { level: 1, name: "Quote #1 · Test Roofing" })).toBeVisible();
  await expect(customer.getByText("Demo", { exact: false })).toHaveCount(0);
  await expect(customer.getByText("Amounts in Canadian dollars (CAD).")).toBeVisible();
  await customer.getByLabel("Your full name").fill("Ana Núñez");
  await customer.getByRole("button", { name: "Accept for $100.00" }).click();
  await expect(customer.getByTestId("quote-state")).toHaveAttribute("data-state", "accepted");
  const download = customer.waitForEvent("download");
  await customer.getByRole("button", { name: "Download PDF" }).click();
  await download;

  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: /Quote #1/ })).toBeVisible();
  await expect(page.getByText(/^Accepted .* · Ana Núñez$/)).toBeVisible();
  await page.getByRole("link", { name: "Settings" }).click();
  await expect(page.getByLabel("Currency")).toBeDisabled();
  await expect(page.getByLabel("Currency")).toHaveValue("CAD");
  await expect(page.getByText(/demo/i)).toHaveCount(0);

  await page.getByRole("button", { name: "Change password" }).click();
  const dialog = page.getByRole("dialog");
  const change = async (current: string) => {
    await dialog.getByLabel("Current password").fill(current);
    await dialog.getByLabel("New password", { exact: true }).fill("another long password");
    await dialog.getByLabel("Repeat the new password").fill("another long password");
    await dialog.getByRole("button", { name: "Change password" }).click();
  };
  await change("not the password");
  await expect(dialog.getByRole("alert")).toHaveText("The current password is not right.");
  await expectAccessible(page, "change password");
  expect(problems.splice(0).filter((each) => !each.includes("403"))).toEqual([]);
  await change("correct horse battery");
  await expect(dialog.getByRole("status")).toHaveText("Done. Your other sessions were closed.");
  // This one goes on, also after a reload.
  await page.reload();
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.getByLabel("Email").fill("owner@example.test");
  await page.getByLabel("Password").fill("another long password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Quotes" })).toBeVisible();
  expect(customerProblems).toEqual([]);
  expect(problems).toEqual([]);
  expect(databaseDownloaded).toBe(false);
});
