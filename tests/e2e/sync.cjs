// Cross-device test through Postgres: two isolated browser profiles share data only via the database.
// Usage: node tests/e2e/sync.cjs [appUrl] [restUrl]   (defaults: http://localhost:5173, http://localhost:3001)
const puppeteer = require("puppeteer-core");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const APP = (process.argv[2] || "http://localhost:5173").replace(/\/$/, "");
const REST = (process.argv[3] || "http://localhost:3001").replace(/\/$/, "");
let failures = 0;
const check = (label, ok, extra = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${label}${extra ? "  " + extra : ""}`); if (!ok) failures++; };
const clickText = (page, text) => page.evaluate((text) => { const el = [...document.querySelectorAll("button")].find((b) => b.textContent.includes(text) && !b.disabled && b.offsetParent); if (!el) throw new Error("No button " + text); el.click(); }, text);
const rest = async (q) => (await fetch(REST + q)).json();

(async () => {
  const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || "/usr/bin/google-chrome", headless: "new", args: ["--no-sandbox"] });
  const deviceA = await (await browser.createBrowserContext()).newPage();
  const deviceB = await (await browser.createBrowserContext()).newPage();
  const errors = [];
  for (const p of [deviceA, deviceB]) {
    p.on("pageerror", (e) => errors.push(e.message));
    await p.setViewport({ width: 1280, height: 900 });
    await p.evaluateOnNewDocument(() => {
      sessionStorage.setItem("cx-splash", "1");
      localStorage.setItem("cx-settings", JSON.stringify({ state: { lang: "en", theme: "light", contrast: "normal", textSize: "md", visits: 1, installDismissedAt: Date.now(), seenStamps: [] }, version: 0 }));
    });
  }

  // Device A opens the app first: an empty database gets seeded from it.
  await deviceA.goto(APP + "/schemes", { waitUntil: "networkidle0" });
  await sleep(4000);
  const seeded = await rest("/schemes?select=id");
  check("Empty database seeded from first device", seeded.length >= 12, `${seeded.length} schemes in Postgres`);
  check("Applications in Postgres", (await rest("/applications?select=id")).length >= 40);

  // Device A: citizen applies.
  await deviceA.evaluate(() => localStorage.setItem("cx-session", JSON.stringify({ state: { citizenId: "cit-kamala", officialId: null, role: null }, version: 0 })));
  await deviceA.goto(APP + "/grievances", { waitUntil: "networkidle0" });
  await sleep(1500);
  const opt = await deviceA.$eval("#g-app option:nth-child(2)", (o) => o.value);
  await deviceA.select("#g-app", opt);
  await deviceA.type("#g-subject", "Cross-device check");
  await deviceA.type("#g-desc", "Raised on device A, should be visible on device B via Postgres.");
  await clickText(deviceA, "Submit grievance");
  await sleep(2500);
  const g = await rest("/grievances?subject=eq.Cross-device%20check&select=ref,status");
  check("Device A's new grievance stored in Postgres", g.length === 1, JSON.stringify(g));

  // Device B: fresh profile adopts the shared data, then the Portal Manager resolves the grievance.
  await deviceB.goto(APP + "/", { waitUntil: "networkidle0" });
  await deviceB.evaluate(() => localStorage.setItem("cx-session", JSON.stringify({ state: { citizenId: null, officialId: "off-pm", role: "portal_manager" }, version: 0 })));
  await deviceB.goto(APP + "/gov/command", { waitUntil: "networkidle0" });
  await sleep(5000);
  const tabs = await deviceB.$$('[role="tab"]');
  for (const t of tabs) if ((await t.evaluate((e) => e.textContent)).includes("Grievances")) await t.click(); // real pointer events (Radix tabs)
  await sleep(800);
  const seenOnB = await deviceB.evaluate(() => document.body.innerText.includes("Cross-device check"));
  check("Device B sees device A's grievance", seenOnB);
  await deviceB.evaluate(() => { const p = [...document.querySelectorAll("p")].find((x) => x.textContent === "Cross-device check"); p.closest("div.flex").querySelector("button").click(); });
  await sleep(800);
  await deviceB.type("#gs-text", "Resolved from device B for the sync test.");
  await clickText(deviceB, "Save");
  await sleep(2500);
  check("Resolution stored in Postgres", (await rest("/grievances?subject=eq.Cross-device%20check&select=status"))[0]?.status === "resolved");

  // Device A picks it up by polling.
  await deviceA.bringToFront();
  await sleep(6000);
  await deviceA.goto(APP + "/grievances", { waitUntil: "networkidle0" });
  await sleep(2000);
  check("Device A sees the resolution from device B", await deviceA.evaluate(() => document.body.innerText.includes("Resolved from device B")));
  const audit = await rest("/audit_log?action=eq.grievance_resolved&select=actor");
  check("Audit log row in Postgres", audit.some((a) => a.actor === "Neha Iyer"));
  check("No page errors", errors.length === 0, JSON.stringify(errors));
  await browser.close();
  console.log(failures ? `\n${failures} check(s) failed` : "\nAll checks passed");
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error("FAILED", e.message); process.exit(1); });
