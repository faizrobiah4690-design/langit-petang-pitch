import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { chromium } from 'playwright-core';

const require = createRequire(import.meta.url);
const axeSource = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');

const rootDir = path.resolve(process.cwd());
const screenshotDir = path.join(rootDir, 'artifacts', 'screenshots');
fs.mkdirSync(screenshotDir, { recursive: true });

const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
if (!fs.existsSync(chromePath)) {
  throw new Error(`Chrome executable not found at ${chromePath}`);
}

const mimeTypes = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.svg': 'image/svg+xml'
};

const server = http.createServer((req, res) => {
  const cleanUrl = (req.url || '/').split('?')[0];
  const rel = cleanUrl === '/' ? 'index.html' : cleanUrl.replace(/^\/+/, '');
  const full = path.resolve(rootDir, rel);
  if (!full.startsWith(rootDir) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
    res.writeHead(404);
    res.end('Not Found');
    return;
  }
  const ext = path.extname(full).toLowerCase();
  const type = mimeTypes[ext] || 'application/octet-stream';
  res.writeHead(200, { 'Content-Type': type });
  res.end(fs.readFileSync(full));
});

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const { port } = server.address();
const baseUrl = `http://127.0.0.1:${port}/`;

let browser;
try {
  browser = await chromium.launch({
    executablePath: chromePath,
    headless: true,
    args: ['--no-sandbox', '--disable-gpu']
  });

  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();

  const consoleErrors = [];
  const pageErrors = [];
  const failedRequests = [];

  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('requestfailed', (req) => {
    // Allow external Google Fonts failure only if offline, otherwise fail
    if (req.url().startsWith(baseUrl)) {
      failedRequests.push(`${req.url()}: ${req.failure()?.errorText}`);
    }
  });

  await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(300);

  // 1. Check zero raw hex outside :root and zero em-dashes in visible text
  const staticChecks = await page.evaluate(() => {
    const styleText = Array.from(document.querySelectorAll('style')).map((s) => s.textContent).join('\n');
    const afterRoot = styleText.split(':root')[1] ? styleText.replace(/:root\s*\{[^}]*\}/, '') : styleText;
    const rawHexMatches = afterRoot.match(/#[0-9a-fA-F]{3,8}\b/g) || [];
    const visibleText = document.body.innerText;
    const hasEmDash = visibleText.includes('\u2014');
    return { rawHexMatches, hasEmDash };
  });
  assert.equal(staticChecks.rawHexMatches.length, 0, `Raw hex found outside :root: ${staticChecks.rawHexMatches.join(', ')}`);
  assert.equal(staticChecks.hasEmDash, false, 'Em-dash found in visible innerText');

  // 2. Check visible tap target sizes >= 44px on mobile header, bottom nav & active CTA
  const minTapHeight = await page.evaluate(() => {
    const btns = Array.from(document.querySelectorAll('.seg-btn, .nav-btn, .btn-primary'))
      .filter((b) => b.getClientRects().length > 0);
    return btns.map((b) => ({
      id: b.id || b.getAttribute('data-view') || b.textContent.trim(),
      h: Math.round(b.getBoundingClientRect().height)
    }));
  });
  assert.ok(minTapHeight.length > 0, 'No visible tap targets found');
  for (const item of minTapHeight) {
    assert.ok(item.h >= 44, `Tap target ${item.id} height ${item.h}px < 44px`);
  }

  // 3. Check viewports for zero horizontal overflow
  const viewports = [
    { name: 'mobile-390', width: 390, height: 844 },
    { name: 'mobile-375', width: 375, height: 667 },
    { name: 'tablet-768', width: 768, height: 1024 },
    { name: 'desktop-1280', width: 1280, height: 800 }
  ];

  for (const vp of viewports) {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.waitForTimeout(150);
    const overflow = await page.evaluate(() => ({
      scrollW: document.documentElement.scrollWidth,
      clientW: document.documentElement.clientWidth
    }));
    assert.ok(
      overflow.scrollW <= overflow.clientW,
      `Horizontal overflow on ${vp.name}: scrollWidth=${overflow.scrollW} > clientWidth=${overflow.clientW}`
    );
  }

  // Capture desktop overview screenshot
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(screenshotDir, 'desktop-overview.png'), fullPage: false });

  // Run axe-core on desktop
  await page.addScriptTag({ content: axeSource });
  const axeDesktop = await page.evaluate(() => window.axe.run());
  const seriousDesktop = axeDesktop.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
  assert.equal(seriousDesktop.length, 0, `Desktop axe serious/critical violations: ${JSON.stringify(seriousDesktop.map((v) => v.id))}`);

  // Switch back to mobile 390x844 for mobile screenshot + full interactive testing
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(screenshotDir, 'mobile-overview.png'), fullPage: false });

  // Test Audit view + Competitor Tabs + Scrolled Chart Screenshot
  await page.click('.nav-btn[data-view="audit"]');
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(screenshotDir, 'mobile-audit.png'), fullPage: false });
  await page.locator('#view-audit svg.chart-svg').scrollIntoViewIfNeeded();
  await page.waitForTimeout(150);
  await page.screenshot({ path: path.join(screenshotDir, 'mobile-audit-chart.png'), fullPage: false });

  const compBefore = await page.textContent('#comp-detail');
  await page.click('[data-comp="ibai"]');
  const compAfter = await page.textContent('#comp-detail');
  assert.notEqual(compBefore, compAfter, 'Competitor tab click did not update comparison detail');

  // Test Strategy view + Accordions
  await page.click('.nav-btn[data-view="strategy"]');
  await page.waitForTimeout(200);
  await page.click('#pillars-container .accordion-item:nth-child(7) .accordion-trigger');
  await page.waitForTimeout(150);
  const shiftVisible = await page.isVisible('#pillars-container .accordion-item:nth-child(7) table.data-table');
  assert.equal(shiftVisible, true, 'Pillar 7 shift table did not expand');
  await page.screenshot({ path: path.join(screenshotDir, 'mobile-strategy.png'), fullPage: false });

  // Test Plan & ROI view + Calculators + Checkboxes
  await page.click('.nav-btn[data-view="roi"]');
  await page.waitForTimeout(200);

  // Set average new rating to 5.00 and verify math: (4.0 * 88 - 325) / (5.0 - 4.0) = 27
  await page.$eval('#sl-rev-avg', (el) => {
    el.value = '5.00';
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const out40 = await page.textContent('#out-40-summary');
  assert.ok(out40.includes('27'), `Expected 27 reviews for 5.00 avg to reach 4.0, got: ${out40}`);

  const revBefore = await page.textContent('#out-rev-total');
  await page.$eval('#sl-extra-tables', (el) => {
    el.value = '15';
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const revAfter = await page.textContent('#out-rev-total');
  assert.notEqual(revBefore, revAfter, 'Revenue simulator did not update on slider change');

  await page.click('[data-phase="p60"]');
  await page.click('#roadmap-list input[type="checkbox"]');
  const cbChecked = await page.isChecked('#roadmap-list input[type="checkbox"]');
  assert.equal(cbChecked, true, 'Roadmap checkbox did not toggle');
  await page.screenshot({ path: path.join(screenshotDir, 'mobile-roi.png'), fullPage: false });
  await page.locator('#rating-chart').scrollIntoViewIfNeeded();
  await page.waitForTimeout(150);
  await page.screenshot({ path: path.join(screenshotDir, 'mobile-roi-calc.png'), fullPage: false });

  // Test Action Pack + PDF Download Link + Copy Button + Language Toggle
  await page.click('.nav-btn[data-view="pack"]');
  await page.waitForTimeout(200);
  const pdfBtnMeta = await page.evaluate(() => {
    const el = document.getElementById('btn-download-pdf');
    if (!el) return null;
    return {
      href: el.getAttribute('href'),
      target: el.getAttribute('target'),
      rel: el.getAttribute('rel'),
      text: el.textContent.trim(),
      height: Math.round(el.getBoundingClientRect().height)
    };
  });
  assert.ok(pdfBtnMeta, '#btn-download-pdf link missing in #view-pack');
  assert.equal(pdfBtnMeta.href, 'Langit_Petang_Complete_Report.pdf');
  assert.equal(pdfBtnMeta.target, '_blank');
  assert.equal(pdfBtnMeta.rel, 'noopener');
  assert.ok(pdfBtnMeta.height >= 48, `#btn-download-pdf height ${pdfBtnMeta.height}px < 48px`);
  assert.equal(pdfBtnMeta.text, 'Muat Turun Laporan PDF Penuh');

  await page.screenshot({ path: path.join(screenshotDir, 'mobile-pack.png'), fullPage: false });

  await page.click('.btn-copy');
  const copyLabel = await page.textContent('.btn-copy');
  assert.equal(copyLabel, 'Disalin!', `Expected Disalin! copy feedback, got ${copyLabel}`);

  const bmTitle = await page.textContent('#pack-heading');
  await page.click('#btn-lang-en');
  await page.waitForTimeout(150);
  const enTitle = await page.textContent('#pack-heading');
  assert.notEqual(bmTitle, enTitle, 'Language toggle BM -> EN did not change heading');
  const enPdfText = await page.textContent('#btn-download-pdf');
  assert.equal(enPdfText.trim(), 'Download Complete PDF Report');

  // Switch back to BM for consistent checks
  await page.click('#btn-lang-bm');
  await page.waitForTimeout(150);

  // Test Prep Mode isolation: hidden in Pitch, visible in Prep
  const prepHiddenInPitch = await page.evaluate(() => document.getElementById('view-prep').classList.contains('hidden'));
  assert.equal(prepHiddenInPitch, true, '#view-prep must stay hidden in Pitch mode');

  await page.click('#btn-mode-prep');
  await page.waitForTimeout(250);
  const prepVisible = await page.isVisible('#view-prep');
  assert.equal(prepVisible, true, '#view-prep did not show when Prep mode was activated');
  await page.screenshot({ path: path.join(screenshotDir, 'mobile-prep.png'), fullPage: false });

  // Run axe-core on mobile 390x844
  const axeMobile = await page.evaluate(() => window.axe.run());
  const seriousMobile = axeMobile.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
  assert.equal(seriousMobile.length, 0, `Mobile axe serious/critical violations: ${JSON.stringify(seriousMobile.map((v) => v.id))}`);

  // Switch back to Pitch Mode & Overview before generating print check PDF
  await page.click('#btn-mode-pitch');
  await page.click('.nav-btn[data-view="overview"]');
  await page.waitForTimeout(200);
  await page.emulateMedia({ media: 'print' });
  const printPdfPath = path.join(rootDir, 'artifacts', 'index-print-check.pdf');
  await page.pdf({
    path: printPdfPath,
    printBackground: true,
    preferCSSPageSize: true
  });

  // Verify index-print-check.pdf via pdfjs-dist (page count + zero blank pages)
  const pdfCheckPage = await context.newPage();
  pdfCheckPage.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  pdfCheckPage.on('pageerror', (err) => pageErrors.push(err.message));

  await pdfCheckPage.goto(baseUrl, { waitUntil: 'domcontentloaded' });
  const pdfReport = await pdfCheckPage.evaluate(async () => {
    const pdfjsLib = await import('/node_modules/pdfjs-dist/build/pdf.mjs');
    pdfjsLib.GlobalWorkerOptions.workerSrc = '/node_modules/pdfjs-dist/build/pdf.worker.mjs';
    const doc = await pdfjsLib.getDocument({ url: '/artifacts/index-print-check.pdf' }).promise;
    const pages = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const pdfPage = await doc.getPage(i);
      const viewport = pdfPage.getViewport({ scale: 1.5 });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await pdfPage.render({ canvasContext: ctx, viewport }).promise;

      const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
      let nonWhite = 0;
      const total = canvas.width * canvas.height;
      for (let p = 0; p < data.length; p += 4) {
        if (data[p] < 242 || data[p + 1] < 242 || data[p + 2] < 242) {
          nonWhite++;
        }
      }
      const textContent = await pdfPage.getTextContent();
      const charCount = textContent.items.map((it) => it.str).join('').trim().length;
      pages.push({
        page: i,
        nonWhiteInkPct: Number(((nonWhite / total) * 100).toFixed(2)),
        charCount
      });
    }
    return { numPages: doc.numPages, pages };
  });
  await pdfCheckPage.close();

  assert.ok(pdfReport.numPages >= 1, 'Printed index PDF has 0 pages');
  for (const p of pdfReport.pages) {
    assert.ok(
      p.nonWhiteInkPct >= 2.0 && p.charCount > 0,
      `Blank or near-blank page detected in index-print-check.pdf on page ${p.page}: ink=${p.nonWhiteInkPct}%, chars=${p.charCount}`
    );
  }

  assert.equal(consoleErrors.length, 0, `Console errors: ${consoleErrors.join('; ')}`);
  assert.equal(pageErrors.length, 0, `Page errors: ${pageErrors.join('; ')}`);
  assert.equal(failedRequests.length, 0, `Failed local requests: ${failedRequests.join('; ')}`);

  console.log('ALL_CHECKS_PASSED');
  console.log(`Index Print PDF: ${pdfReport.numPages} pages (${pdfReport.pages.map((p) => `p${p.page}:${p.nonWhiteInkPct}%`).join(', ')})`);
  console.log('Verified: 0 console/page errors, 0 overflow across 4 viewports, 0 axe critical/serious violations, all interactive tests & print PDF check passed.');
} finally {
  if (browser) await browser.close();
  server.close();
}
