import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const rootDir = path.resolve(process.cwd());
const reportPath = path.join(rootDir, 'report.html');
const completePdfPath = path.join(rootDir, 'Langit_Petang_Complete_Report.pdf');
const mobilePdfPath = path.join(rootDir, 'Langit_Petang_Pitch_Mobile.pdf');
const pagesDir = path.join(rootDir, 'artifacts', 'pdf-pages');

const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
if (!fs.existsSync(chromePath)) {
  throw new Error(`Chrome executable not found at ${chromePath}`);
}
if (!fs.existsSync(reportPath)) {
  throw new Error(`report.html not found at ${reportPath}`);
}

fs.rmSync(pagesDir, { recursive: true, force: true });
fs.mkdirSync(pagesDir, { recursive: true });

const mimeTypes = {
  '.html': 'text/html; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.svg': 'image/svg+xml'
};

const rendererHtml = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <link rel="icon" href="data:,">
  <title>PDF Page Renderer</title>
  <style>
    body { margin: 0; background: #ffffff; }
    canvas { display: block; }
  </style>
</head>
<body>
  <canvas id="pdf-canvas"></canvas>
  <script type="module">
    import * as pdfjsLib from '/node_modules/pdfjs-dist/build/pdf.min.mjs';
    pdfjsLib.GlobalWorkerOptions.workerSrc = '/node_modules/pdfjs-dist/build/pdf.worker.min.mjs';

    window.renderPdfPages = async function renderPdfPages(pdfUrl) {
      const resp = await fetch(pdfUrl);
      if (!resp.ok) throw new Error('Failed to fetch PDF: ' + resp.status);
      const data = await resp.arrayBuffer();
      const loadingTask = pdfjsLib.getDocument({ data });
      const pdf = await loadingTask.promise;
      const canvas = document.getElementById('pdf-canvas');
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      const results = [];

      for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
        const page = await pdf.getPage(pageNum);
        const viewport = page.getViewport({ scale: 2.0 });
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);

        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        await page.render({ canvasContext: ctx, viewport }).promise;

        // Exclude top 14mm header margin (~5.5%) and bottom 16mm footer margin (~6.5%)
        const bodyTop = Math.floor(canvas.height * 0.055);
        const bodyBottom = Math.ceil(canvas.height * 0.935);
        const bodyHeight = Math.max(1, bodyBottom - bodyTop);
        const imgData = ctx.getImageData(0, bodyTop, canvas.width, bodyHeight).data;

        let nonWhitePixels = 0;
        const totalPixels = canvas.width * bodyHeight;
        for (let i = 0; i < imgData.length; i += 4) {
          const r = imgData[i];
          const g = imgData[i + 1];
          const b = imgData[i + 2];
          if (r < 242 || g < 242 || b < 242) {
            nonWhitePixels++;
          }
        }

        const nonWhiteInkPct = Number(((nonWhitePixels / totalPixels) * 100).toFixed(2));
        const pngDataUrl = canvas.toDataURL('image/png');
        results.push({
          pageNum,
          width: canvas.width,
          height: canvas.height,
          nonWhiteInkPct,
          pngBase64: pngDataUrl.split(',')[1]
        });
      }

      return { numPages: pdf.numPages, pages: results };
    };
  </script>
</body>
</html>`;

const server = http.createServer((req, res) => {
  const cleanUrl = (req.url || '/').split('?')[0];
  if (cleanUrl === '/__pdf_renderer__.html') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(rendererHtml);
    return;
  }

  const rel = cleanUrl === '/' ? 'report.html' : cleanUrl.replace(/^\/+/, '');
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

  const context = await browser.newContext({ viewport: { width: 794, height: 1123 } });
  const page = await context.newPage();

  const consoleErrors = [];
  const pageErrors = [];
  const failedLocalRequests = [];

  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('requestfailed', (req) => {
    if (req.url().startsWith(baseUrl)) {
      failedLocalRequests.push(`${req.url()}: ${req.failure()?.errorText}`);
    }
  });

  await page.goto(`${baseUrl}report.html`, { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => document.fonts?.ready);
  await page.waitForTimeout(300);

  // Static & DOM quality gates on report.html
  const staticCheck = await page.evaluate(() => {
    const styleText = Array.from(document.querySelectorAll('style')).map((s) => s.textContent).join('\n');
    const afterRoot = styleText.replace(/:root\s*\{[^}]*\}/g, '');
    const rawHexInStyles = afterRoot.match(/#[0-9a-fA-F]{3,8}\b/g) || [];
    const inlineAttrs = Array.from(document.querySelectorAll('[style],[fill],[stroke]'))
      .map((el) => [el.getAttribute('style') || '', el.getAttribute('fill') || '', el.getAttribute('stroke') || ''].join(' '))
      .join(' ');
    const rawHexInAttrs = inlineAttrs.match(/#[0-9a-fA-F]{3,8}\b/g) || [];
    const visibleText = document.body.innerText;
    const hasEmDash = visibleText.includes('\u2014');
    const hasSvgTrajectory = Boolean(document.querySelector('#trajectory-svg polyline'));
    return {
      rawHexMatches: [...rawHexInStyles, ...rawHexInAttrs],
      hasEmDash,
      hasSvgTrajectory,
      textLen: visibleText.length
    };
  });

  assert.equal(staticCheck.rawHexMatches.length, 0, `Raw hex found outside :root: ${staticCheck.rawHexMatches.join(', ')}`);
  assert.equal(staticCheck.hasEmDash, false, 'Em-dash (U+2014) found in visible text');
  assert.equal(staticCheck.hasSvgTrajectory, true, 'Trajectory SVG chart did not render polyline');

  // Horizontal overflow check at A4 width (794px) and desktop (1280px)
  for (const vp of [
    { name: 'a4-794', width: 794, height: 1123 },
    { name: 'desktop-1280', width: 1280, height: 800 }
  ]) {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.waitForTimeout(100);
    const overflow = await page.evaluate(() => ({
      scrollW: document.documentElement.scrollWidth,
      clientW: document.documentElement.clientWidth
    }));
    assert.ok(
      overflow.scrollW <= overflow.clientW,
      `Horizontal overflow on ${vp.name}: scrollWidth=${overflow.scrollW} > clientWidth=${overflow.clientW}`
    );
  }

  // Export print PDF
  await page.emulateMedia({ media: 'print' });
  await page.waitForTimeout(150);

  await page.pdf({
    path: completePdfPath,
    printBackground: true,
    preferCSSPageSize: true,
    displayHeaderFooter: true,
    headerTemplate:
      '<div style="width:100%;font-family:\'Plus Jakarta Sans\',sans-serif;font-size:7.5pt;color:#4B555E;padding:0 14mm;display:flex;justify-content:space-between;align-items:center;"><span>Langit Petang: Audit &amp; Pelan Strategik #1 Kuala Terengganu</span><span>Teluk Menara, Manir</span></div>',
    footerTemplate:
      '<div style="width:100%;font-family:\'Plus Jakarta Sans\',sans-serif;font-size:7.5pt;color:#4B555E;padding:0 14mm;display:flex;justify-content:space-between;align-items:center;"><span>Laporan Eksekutif Pemilik (Disember 2026)</span><span>Muka Surat <span class="pageNumber"></span> / <span class="totalPages"></span></span></div>'
  });

  fs.copyFileSync(completePdfPath, mobilePdfPath);

  // Render every PDF page to PNG via pdfjs-dist and compute per-page body nonWhiteInkPct
  const renderPage = await context.newPage();
  renderPage.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(`renderer: ${msg.text()}`);
  });
  renderPage.on('pageerror', (err) => pageErrors.push(`renderer: ${err.message}`));

  await renderPage.goto(`${baseUrl}__pdf_renderer__.html`, { waitUntil: 'domcontentloaded' });
  const rendered = await renderPage.evaluate(async (pdfUrl) => {
    return await window.renderPdfPages(pdfUrl);
  }, '/Langit_Petang_Complete_Report.pdf');

  const pageMetrics = [];
  for (const p of rendered.pages) {
    const fileName = `page-${String(p.pageNum).padStart(2, '0')}.png`;
    const filePath = path.join(pagesDir, fileName);
    fs.writeFileSync(filePath, Buffer.from(p.pngBase64, 'base64'));
    pageMetrics.push({
      page: p.pageNum,
      file: fileName,
      dimensions: `${p.width}x${p.height}`,
      nonWhiteInkPct: p.nonWhiteInkPct
    });
  }

  console.log(`PDF_PAGE_COUNT=${rendered.numPages}`);
  for (const m of pageMetrics) {
    console.log(`PAGE_${String(m.page).padStart(2, '0')}: ${m.nonWhiteInkPct}% (${m.dimensions}) -> artifacts/pdf-pages/${m.file}`);
  }

  assert.equal(consoleErrors.length, 0, `Console errors: ${consoleErrors.join('; ')}`);
  assert.equal(pageErrors.length, 0, `Page errors: ${pageErrors.join('; ')}`);
  assert.equal(failedLocalRequests.length, 0, `Failed local requests: ${failedLocalRequests.join('; ')}`);

  assert.ok(rendered.numPages <= 14, `Page count ${rendered.numPages} exceeds max 14`);
  for (let i = 0; i < pageMetrics.length; i++) {
    const m = pageMetrics[i];
    const isFinal = i === pageMetrics.length - 1;
    assert.ok(
      m.nonWhiteInkPct >= 4.5,
      `Page ${m.page} body ink ${m.nonWhiteInkPct}% is below minimum 4.5%`
    );
    if (!isFinal) {
      assert.ok(
        m.nonWhiteInkPct >= 6.5,
        `Non-final page ${m.page} body ink ${m.nonWhiteInkPct}% is below 6.5% (sparse page)`
      );
    }
  }

  console.log('PDF_BUILD_AND_AUDIT_PASSED');
} finally {
  if (browser) await browser.close();
  server.close();
}
