// Accessibility check with axe-core (WCAG 2.1 A/AA rules) on the main pages, light and dark theme.
// Fails on "serious" or "critical" violations. Usage: BASE_URL=http://localhost:4173 node e2e/a11y.mjs
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { browser, check, finish } from "./lib.mjs";

const require = createRequire(import.meta.url);
const axeSource = readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");
const U = process.env.BASE_URL ?? "http://localhost:4173";
const PAGES = ["/", "/app/", "/app/invoices/", "/app/invoice/?id=INV-1007", "/app/approvals/", "/app/upload/",
  "/app/purchase-orders/", "/app/knowledge/", "/app/audit/", "/app/settings/"];

const b = await browser();
for (const theme of ["light", "dark"]) {
  console.log(`Theme: ${theme}`);
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, colorScheme: theme });
  const p = await ctx.newPage();
  for (const path of PAGES) {
    await p.goto(U + path);
    await p.waitForTimeout(700); // let entry animations finish (they lower contrast mid-fade)
    await p.addScriptTag({ content: axeSource });
    const res = await p.evaluate(async () =>
      // eslint-disable-next-line no-undef
      axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] } }),
    );
    const bad = res.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    check(bad.length === 0, `${path} ${bad.length ? "→ " + bad.map((v) => `${v.id} (${v.nodes.length}: ${v.nodes[0].target.join(" ")})`).join(", ") : ""}`);
  }
  await ctx.close();
}
await b.close();
finish("accessibility");
