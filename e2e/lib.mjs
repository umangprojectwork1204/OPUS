// Tiny helpers for the E2E scripts (plain Node + Playwright, no test runner needed).
import { chromium } from "playwright";

let failures = 0;

export function check(cond, label) {
  if (cond) console.log(`  ✓ ${label}`);
  else {
    failures += 1;
    console.log(`  ✗ ${label}`);
  }
}

export async function browser() {
  return chromium.launch(process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {});
}

export function trackErrors(page, errors, ignore = []) {
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error" && !ignore.some((s) => m.text().includes(s))) errors.push(`console: ${m.text()}`);
  });
}

export function finish(name) {
  console.log(failures ? `\n${name}: ${failures} check(s) FAILED` : `\n${name}: all checks passed`);
  process.exit(failures ? 1 : 0);
}
