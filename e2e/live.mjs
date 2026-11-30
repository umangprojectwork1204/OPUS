// E2E: frontend in live mode against the real API (fresh seeded database).
// Usage: BASE_URL=http://localhost:4173 ZUGFERD_FILE=/path/to/zugferd.pdf node e2e/live.mjs
import { browser, check, finish, trackErrors } from "./lib.mjs";

const U = process.env.BASE_URL ?? "http://localhost:4173";
const PW = "OpusDemo2026!";
const b = await browser();
const errors = [];
const p = await b.newPage({ viewport: { width: 1440, height: 900 }, locale: "en-US" });
// Expected HTTP errors (wrong password, forbidden actions) are logged by the browser; ignore those.
trackErrors(p, errors, ["401", "403", "409", "422"]);

async function login(email) {
  await p.goto(U + "/app/");
  await p.waitForSelector("text=Sign in to OPUS");
  await p.fill("input[type=email]", email);
  await p.fill("input[type=password]", PW);
  await p.click("button[type=submit]");
  await p.waitForSelector("text=Straight-through rate", { timeout: 15000 });
}
async function logout() {
  await p.click("button[aria-haspopup=menu]");
  await p.click("text=Sign out");
  await p.waitForSelector("text=Sign in to OPUS");
}
const status = () => p.locator("main h1 + span").textContent();

console.log("Live mode");
await p.goto(U + "/app/");
await p.waitForSelector("text=Sign in to OPUS");
await p.fill("input[type=email]", "lena.fischer@musterwerk.example");
await p.fill("input[type=password]", "wrong-password");
await p.click("button[type=submit]");
await p.waitForSelector("form [role=alert]");
check((await p.locator("form [role=alert]").textContent()).includes("incorrect"), "wrong password rejected with generic message");

await login("lena.fischer@musterwerk.example");
check(true, "clerk signs in");
if (process.env.ZUGFERD_FILE) {
  await p.goto(U + "/app/upload/");
  await p.setInputFiles("input[type=file]", process.env.ZUGFERD_FILE);
  await p.waitForSelector("text=Processing results", { timeout: 15000 });
  const id = (await p.locator("main li").first().textContent()).match(/INV-\d+/)[0];
  await p.goto(U + `/app/invoice/?id=${id}`);
  await p.waitForTimeout(800);
  check((await p.locator("text=ZUGFeRD").count()) > 0, "ZUGFeRD upload parsed on the server");
}
await p.goto(U + "/app/invoice/?id=INV-1004");
await p.waitForTimeout(800);
await p.getByRole("button", { name: "Explain this invoice" }).click();
await p.waitForSelector("text=Proposed next step", { timeout: 10000 });
check(true, "server-side exception assistant answers");
await p.getByRole("button", { name: "Send to approval" }).click();
await p.fill("textarea", "Price increase confirmed by purchasing.");
await p.getByRole("button", { name: "Confirm" }).click();
await p.waitForTimeout(1200);
check((await status()) === "Awaiting approval", "clerk submits with justification");
await p.goto(U + "/app/purchase-orders/");
await p.waitForTimeout(800);
await p.click("text=PO-2026-1111");
await p.getByRole("button", { name: "Post goods receipt" }).click();
await p.locator('[role=dialog] button:has-text("Post goods receipt")').click();
await p.waitForTimeout(1500);
check((await p.locator("[aria-live=polite]").textContent()).includes("INV-1010"), "goods receipt releases held invoice");
await logout();

await login("jonas.weber@musterwerk.example");
await p.goto(U + "/app/invoice/?id=INV-1004");
await p.waitForTimeout(800);
await p.getByRole("button", { name: "Approve", exact: true }).click();
await p.getByRole("button", { name: "Confirm" }).click();
await p.waitForTimeout(1200);
check((await p.locator("text=This record is locked").count()) === 1, "approver approves");
await p.goto(U + "/app/invoice/?id=INV-1009");
await p.waitForTimeout(800);
check((await p.locator("text=Finance Manager approval required").count()) > 0, "server enforces approval limit");
await logout();

await login("miriam.koch@musterwerk.example");
await p.goto(U + "/app/audit/");
await p.waitForTimeout(800);
check((await p.locator("text=Hash chain verified").count()) === 1, "server verifies audit chain");
await p.goto(U + "/app/knowledge/");
await p.waitForTimeout(500);
await p.click("text=How are supplier bank detail changes confirmed?");
await p.waitForTimeout(1000);
check((await p.locator("text=Lieferanten-Bankdatenänderung").count()) > 0, "manager can cite restricted policy");
await logout();

await login("max.muster@beispiel.example");
await p.goto(U + "/app/invoices/");
await p.waitForTimeout(800);
check((await p.locator("text=Kessler").count()) === 0, "other tenant sees none of Musterwerk's data");
check(errors.length === 0, `no unexpected console errors ${errors.length ? JSON.stringify(errors) : ""}`);
await b.close();
finish("live E2E");
