import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, type Page } from "@playwright/test";

/** A small green PNG, enough for the app to read, shrink and store. */
export const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR42mPgTQ7BihiGlgQAFCUxAYgY2aMAAAAASUVORK5CYII=",
  "base64",
);

export const VIEWPORTS = [
  { name: "phone", size: { width: 390, height: 844 } },
  { name: "desktop", size: { width: 1280, height: 800 } },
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

/** WCAG 2.1 A and AA, color contrast included. */
export async function expectAccessible(page: Page, where: string): Promise<void> {
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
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
