import { expect, test } from "@playwright/test";

test("the backend runs inside the browser with tenant isolation", async ({ page, baseURL }) => {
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

  await page.goto("/");

  await expect(page.getByRole("status")).toHaveText("The backend is running in this browser tab.");
  await expect(page.locator("#results li")).toHaveCount(4);
  await expect(page.locator('#results li[data-passed="true"]')).toHaveCount(4);
  expect(problems).toEqual([]);
  expect(outside).toEqual([]);
});

test("data survives a reload", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("#visits")).toHaveText("Records kept from earlier visits: 0");
  await page.reload();
  await expect(page.locator("#visits")).toHaveText("Records kept from earlier visits: 1");
});
