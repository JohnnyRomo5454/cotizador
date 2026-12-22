/** Installs Playwright's Chromium only when this machine does not have it yet. */
import { spawnSync } from "node:child_process";
import { chromium } from "@playwright/test";

try {
  const browser = await chromium.launch();
  await browser.close();
} catch (error) {
  if (!(error instanceof Error) || !error.message.includes("Executable doesn't exist")) throw error;
  const install = spawnSync("npx", ["playwright", "install", "chromium"], {
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  process.exitCode = install.status ?? 1;
}
