// QA browser nyata: buka situs, klik alur utama, simpan screenshot dan laporan.
// Hasil: .qa/report.json dan .qa/shots/*.png
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";
import { build, projectRoot } from "./build.mjs";
import { createServer } from "./serve.mjs";

const PORT = Number(process.env.QA_PORT || 4290);
// QA_URL memeriksa situs yang sudah ter-deploy, tanpa build atau server lokal.
const TARGET = process.env.QA_URL?.replace(/\/$/, "");
const BASE = TARGET || `http://127.0.0.1:${PORT}`;
const outDir = path.join(projectRoot, ".qa");
const shotsDir = path.join(outDir, "shots");
await mkdir(shotsDir, { recursive: true });

const report = {
  startedAt: new Date().toISOString(),
  base: BASE,
  steps: [],
  console: [],
  pageErrors: [],
  failedRequests: [],
  screens: [],
  layout: { overflow: [], smallTargets: [] },
  log: null,
  timings: {},
};

const step = (name, status, detail = "") => {
  report.steps.push({ name, status, detail: String(detail).slice(0, 300) });
};

async function shot(page, name, options = {}) {
  const file = path.join(shotsDir, `${name}.png`);
  await page.screenshot({ path: file, ...options });
  report.screens.push(path.relative(projectRoot, file));
}

async function attempt(page, name, fn) {
  try {
    await fn();
    step(name, "ok");
  } catch (error) {
    step(name, "err", error.message);
  }
}

let server = null;
if (!TARGET) {
  await build();
  server = createServer();
  await new Promise((resolve) => server.listen(PORT, "127.0.0.1", resolve));
}

const browser = await chromium.launch({
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});

function watch(page, tag) {
  page.on("console", (message) => {
    if (!["error", "warning"].includes(message.type())) return;
    report.console.push({ tag, type: message.type(), text: message.text().slice(0, 300) });
  });
  page.on("pageerror", (error) => {
    report.pageErrors.push({ tag, message: error.message.slice(0, 300) });
  });
  page.on("requestfailed", (request) => {
    report.failedRequests.push({
      tag,
      url: request.url().slice(0, 160),
      failure: request.failure()?.errorText || "",
    });
  });
}

try {
  // Desktop
  const desktop = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await desktop.grantPermissions(["clipboard-read", "clipboard-write"]);
  const page = await desktop.newPage();
  watch(page, "desktop");

  const started = Date.now();
  await page.goto(`${BASE}/?log=1`, { waitUntil: "load", timeout: 30000 });
  await page.waitForTimeout(1200);
  report.timings.homeLoad = Date.now() - started;
  const autoOpen = await page.evaluate(
    () => document.getElementById("zlog")?.hidden === false,
  );
  step("panel log auto-open lewat ?log=1", autoOpen ? "ok" : "err", autoOpen ? "" : "panel tidak terbuka");
  await shot(page, "01-home-desktop");
  await page.evaluate(() => window.ZYHUKA_LOG?.close());
  await page.waitForTimeout(250);
  await shot(page, "02-home-desktop-clean");
  await shot(page, "02b-home-desktop-full", { fullPage: true });

  await attempt(page, "toggle tema", async () => {
    const toggle = page.getByRole("button", { name: /mode|tema|theme/i }).first();
    await toggle.click({ timeout: 5000 });
    await page.waitForTimeout(600);
    await shot(page, "03-home-dark");
    await toggle.click({ timeout: 5000 });
    await page.waitForTimeout(400);
  });

  await attempt(page, "dropdown community", async () => {
    await page.getByRole("button", { name: /community/i }).click({ timeout: 5000 });
    await page.waitForTimeout(300);
    await shot(page, "04-community-open");
    await page.mouse.click(8, 8);
    await page.waitForTimeout(250);
  });

  await attempt(page, "accordion FAQ", async () => {
    const faq = page.locator('section[aria-label="Frequently asked questions"] button[aria-expanded]').first();
    await faq.scrollIntoViewIfNeeded();
    await faq.click({ timeout: 5000 });
    await page.waitForTimeout(400);
    await shot(page, "05-faq-open");
  });

  await attempt(page, "tab contoh kode", async () => {
    const tabs = page.locator(".clay-tabs button");
    await tabs.nth(0).click({ timeout: 5000 });
    await page.waitForTimeout(300);
    await shot(page, "06-hero-request-tab");
  });

  await attempt(page, "buka playground", async () => {
    await page
      .locator("nav.fixed button", { hasText: /^playground$/i })
      .first()
      .click({ timeout: 5000 });
    await page.waitForSelector('input[aria-label="Cari endpoint API"]', { timeout: 25000 });
    await page.waitForTimeout(800);
    await shot(page, "07-playground-desktop");
  });

  await attempt(page, "cari endpoint", async () => {
    const search = page.locator('input[aria-label="Cari endpoint API"]');
    await search.fill("ai");
    await page.waitForTimeout(700);
    await shot(page, "08-playground-search");
    await search.fill("");
  });

  await attempt(page, "jalankan snippet komunitas", async () => {
    const search = page.locator('input[aria-label="Cari endpoint API"]');
    await search.fill("1000dongeng");
    await page
      .locator("button", { hasText: "/api/1000dongeng" })
      .first()
      .click({ timeout: 10000 });
    const field = page.locator('input[placeholder="..."]').first();
    const prefilled = await field.inputValue();
    if (!prefilled) throw new Error("input snippet tidak terisi otomatis");
    if (!/1000dongeng\.com/.test(prefilled))
      throw new Error(`contoh input tidak sesuai: ${prefilled}`);
    await page.getByRole("button", { name: "EXECUTE REQUEST" }).click();
    await page.waitForFunction(
      () => /Situ bagendit/i.test(document.body.innerText),
      null,
      { timeout: 45000 },
    );
    await shot(page, "08b-playground-snippet");
    await search.fill("");
  });

  await attempt(page, "contoh args otomatis", async () => {
    const search = page.locator('input[aria-label="Cari endpoint API"]');
    await search.fill("cek-resi");
    await page
      .locator("button", { hasText: "/api/cek-resi" })
      .first()
      .click({ timeout: 10000 });
    await page.waitForTimeout(500);
    await page.evaluate(() =>
      [...document.querySelectorAll("button")]
        .find((button) => button.innerText.trim() === "POST")
        .click(),
    );
    await page.waitForTimeout(500);
    const values = await page
      .locator('.fade-in input[type="text"]')
      .evaluateAll((nodes) => nodes.map((node) => node.value));
    if (!values.includes("SPXID054330680586") || !values.includes("shopee-express"))
      throw new Error(`contoh args tidak sesuai: ${JSON.stringify(values)}`);
    await shot(page, "08f-playground-prefill-args");
    await search.fill("");
  });

  await attempt(page, "unggah file di playground", async () => {
    // QR 200x200 berisi teks "zyhuka-test", cukup kecil untuk disimpan langsung di skrip.
    const qr = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAMgAAADIAQMAAACXljzdAAAABlBMVEX///8AAABVwtN+AAAACXBIWXMAAA7EAAAOxAGVKw4bAAABBElEQVRYheWXsRGDMAxFP0fhkhE8SkaD0RjFI1C64OL4SwJCLiwgqcAnnhvE17cMPMbcNAowcEmWv/2RVT+4TD3Fq6Rd8uSRZL6azxrsXLaYZOq/XqrjnvDXhyVHL1SgrfjXJU7I4W9THaTrL38LQ65I38ktfBCtARfRQa4jtUFReCN4CQFE8eRDW6BmF4Ygq+J5mnXFmwJYHW9EE+QNVgOSTW09CukxsjybVoen2XJagDcioU7eat92KD4KUefjacanOh83wB9ZpQKz6h5ZFX+7gbkh9DebyRsT2f07rcchNDuzADgm2tttFycPRqwXbGSrcu12SZpGsSmNseCaYSOQx/gANFfO7vQZy04AAAAASUVORK5CYII=",
      "base64",
    );
    const search = page.locator('input[aria-label="Cari endpoint API"]');
    await search.fill("qr-code-scanner");
    await page
      .locator("button", { hasText: "/api/qr-code-scanner" })
      .first()
      .click({ timeout: 10000 });
    const upload = page.locator("input.clay-file-input");
    await upload.waitFor({ state: "attached", timeout: 15000 });
    await page.waitForFunction(
      () => /Terpasang qrcode\.png/.test(document.body.innerText),
      null,
      { timeout: 15000 },
    );
    await page.waitForFunction(
      () => {
        const input = document.querySelector("input.clay-file-input");
        return input && input.files.length === 1;
      },
      null,
      { timeout: 5000 },
    );
    await page.waitForTimeout(300);
    await shot(page, "08c-playground-upload-auto");
    await upload.setInputFiles({ name: "qrcode.png", mimeType: "image/png", buffer: qr });
    await page.waitForFunction(
      () => /Terpasang qrcode\.png/.test(document.body.innerText),
      null,
      { timeout: 10000 },
    );
    await shot(page, "08d-playground-upload-ready");
    await page.getByRole("button", { name: "EXECUTE REQUEST" }).click();
    await page.waitForFunction(
      () => /zyhuka-test/.test(document.body.innerText),
      null,
      { timeout: 45000 },
    );
    await shot(page, "08e-playground-upload-result");
    await search.fill("");
  });

  await attempt(    page,
    "buka monitor", async () => {
    await page
      .locator("nav.fixed button", { hasText: /^monitor$/i })
      .first()
      .click({ timeout: 5000 });
    await page.waitForTimeout(12000);
    await shot(page, "09-monitor-desktop");
    const state = await page.evaluate(() => {
      const text = document.body.innerText.replace(/\s+/g, " ");
      return {
        alert: Boolean(document.querySelector('[role="alert"]')),
        live: /SYSTEM MONITOR LIVE/i.test(text),
        text: text.slice(0, 160),
      };
    });
    report.monitor = state;
    if (!state.alert && !state.live)
      throw new Error("monitor tidak menampilkan data live maupun error state");
  });

  await attempt(page, "panel log desktop", async () => {
    const open = await page.evaluate(() => {
      const panel = document.getElementById("zlog");
      if (!panel || panel.hidden) window.ZYHUKA_LOG?.open();
      return Boolean(document.getElementById("zlog"));
    });
    if (!open) throw new Error("panel log tidak terpasang");
    await page.waitForTimeout(400);
    await shot(page, "10-log-panel-desktop");
    report.log = await page.evaluate(() => window.ZYHUKA_LOG?.summary() || null);
    report.panel = await page.evaluate(() => {
      const head = document.querySelector(".zlog-head");
      const rows = document.querySelectorAll(".zlog-row").length;
      const rect = head?.getBoundingClientRect();
      return { headHeight: Math.round(rect?.height || 0), rows };
    });
    if (report.panel.headHeight > 60)
      throw new Error(`header panel terlalu tinggi: ${report.panel.headHeight}px`);
  });

  await attempt(page, "ukur layout desktop", async () => {
    const found = await page.evaluate(() => ({
      overflow: [...document.querySelectorAll("body *")]
        .filter((el) => {
          const rect = el.getBoundingClientRect();
          return rect.width > 0 && rect.right > window.innerWidth + 2;
        })
        .slice(0, 8)
        .map((el) => `${el.tagName.toLowerCase()}.${String(el.className).slice(0, 60)}`),
      smallTargets: [...document.querySelectorAll('a[href],button,input,select,textarea,[role="button"]')]
        .filter((el) => {
          const rect = el.getBoundingClientRect();
          return rect.width > 0 && rect.height > 0 && (rect.width < 44 || rect.height < 44);
        })
        .slice(0, 12)
        .map((el) => {
          const rect = el.getBoundingClientRect();
          return `${el.tagName.toLowerCase()} ${Math.round(rect.width)}x${Math.round(rect.height)} ${
            (el.getAttribute("aria-label") || el.textContent || "").trim().slice(0, 34)
          }`;
        }),
    }));
    report.layout = found;
    step("ukur layout desktop", "ok", `${found.overflow.length} overflow, ${found.smallTargets.length} target kecil`);
  });

  await desktop.close();

  // Mobile
  const mobile = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
  });
  const mpage = await mobile.newPage();
  watch(mpage, "mobile");

  await mpage.goto(`${BASE}/?log=1`, { waitUntil: "load", timeout: 30000 });
  await mpage.waitForTimeout(1000);
  await shot(mpage, "11-home-mobile");
  await shot(mpage, "12-home-mobile-full", { fullPage: true });

  await attempt(mpage, "menu mobile", async () => {
    await mpage.getByRole("button", { name: /open menu/i }).click({ timeout: 5000 });
    await mpage.waitForTimeout(400);
    await shot(mpage, "13-mobile-menu");
    await mpage.getByRole("button", { name: /close menu/i }).click({ timeout: 5000 });
    await mpage.waitForTimeout(300);
  });

  await mpage.goto(`${BASE}/playground`, { waitUntil: "load", timeout: 30000 });
  await mpage.waitForTimeout(2200);
  await shot(mpage, "14-playground-mobile");
  await shot(mpage, "15-playground-mobile-full", { fullPage: true });

  await mpage.goto(`${BASE}/monitor`, { waitUntil: "load", timeout: 30000 });
  await mpage.waitForTimeout(2200);
  await shot(mpage, "16-monitor-mobile");

  await attempt(mpage, "panel log mobile", async () => {
    await mpage.evaluate(() => window.ZYHUKA_LOG?.open());
    await mpage.waitForTimeout(400);
    await shot(mpage, "17-log-panel-mobile");
  });

  await attempt(mpage, "ukur layout mobile", async () => {
    const found = await mpage.evaluate(() => ({
      overflow: [...document.querySelectorAll("body *")]
        .filter((el) => {
          const rect = el.getBoundingClientRect();
          return rect.width > 0 && rect.right > window.innerWidth + 2;
        })
        .slice(0, 10)
        .map((el) => `${el.tagName.toLowerCase()}.${String(el.className).slice(0, 60)}`),
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    report.mobileLayout = found;
    step("ukur layout mobile", "ok", `scrollWidth ${found.scrollWidth} vs ${found.innerWidth}`);
  });

  await mobile.close();
} finally {
  await browser.close();
  if (server) await new Promise((resolve) => server.close(resolve));
}

report.finishedAt = new Date().toISOString();
await writeFile(path.join(outDir, "report.json"), JSON.stringify(report, null, 2));

const errors = report.steps.filter((item) => item.status === "err");
console.log(`Screenshot: ${report.screens.length} file di .qa/shots/`);
console.log(`Langkah gagal: ${errors.length}`);
for (const item of errors) console.log(`  - ${item.name}: ${item.detail}`);
console.log(`console error/warning: ${report.console.length}, page error: ${report.pageErrors.length}, request gagal: ${report.failedRequests.length}`);
if (report.log) {
  console.log(
    `log: ${report.log.total} aktivitas, ok ${report.log.counts.ok}, warn ${report.log.counts.warn}, err ${report.log.counts.err}, LCP ${report.log.lcp}ms, CLS ${report.log.cls}`,
  );
}
