// E2E: browser demo (static build, no backend). Usage: BASE_URL=http://localhost:4173 node e2e/demo.mjs
import { browser, check, finish, trackErrors } from "./lib.mjs";

const U = process.env.BASE_URL ?? "http://localhost:4173";
const b = await browser();
const errors = [];
const p = await b.newPage({ viewport: { width: 1440, height: 900 }, locale: "en-US" });
trackErrors(p, errors);

console.log("Demo mode");
await p.goto(U + "/");
check((await p.locator("h1").textContent()).includes("Invoice processing"), "landing page renders");
await p.goto(U + "/app/");
await p.waitForSelector("text=Straight-through rate");
check(true, "dashboard renders");

await p.goto(U + "/app/upload/");
await p.locator('button:has-text("Process")').nth(1).click();
await p.waitForSelector("text=Processing results");
check((await p.locator("main li").first().textContent()).includes("needs review"), "price-variance sample routed to review");

const id = (await p.locator("main li").first().textContent()).match(/INV-\d+/)[0];
await p.goto(U + `/app/invoice/?id=${id}`);
await p.getByRole("button", { name: "Send to approval" }).click();
await p.fill("textarea", "Price increase agreed with purchasing.");
await p.getByRole("button", { name: "Confirm" }).click();
await p.waitForTimeout(300);
await p.click("button[aria-haspopup=menu]");
await p.getByRole("menuitemradio", { name: /Jonas Weber/ }).click();
await p.getByRole("button", { name: "Approve", exact: true }).click();
await p.getByRole("button", { name: "Confirm" }).click();
await p.waitForTimeout(300);
check((await p.locator("text=This record is locked").count()) === 1, "submit → approve workflow");

await p.goto(U + "/app/invoice/?id=INV-1015");
check((await p.locator("text=Finance Manager approval required").count()) > 0, "approval limit enforced");

await p.goto(U + "/app/audit/");
check((await p.locator("text=Hash chain verified").count()) === 1, "audit chain verifies");

await p.goto(U + "/app/");
await p.locator('header [role=group] button:has-text("de")').click();
check((await p.locator("text=Dunkelverarbeitungsquote").count()) === 1, "German translation");

const m = await b.newPage({ viewport: { width: 375, height: 812 } });
trackErrors(m, errors);
for (const path of ["/", "/app/", "/app/invoices/", "/app/invoice/?id=INV-1005", "/app/purchase-orders/", "/app/knowledge/", "/app/settings/", "/app/audit/"]) {
  await m.goto(U + path);
  await m.waitForTimeout(300);
  const w = await m.evaluate(() => document.documentElement.scrollWidth);
  check(w <= 375, `no horizontal scroll on phone: ${path}`);
}
check(errors.length === 0, `no console errors ${errors.length ? JSON.stringify(errors) : ""}`);
await b.close();
finish("demo E2E");
