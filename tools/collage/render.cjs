// Renders tools/collage/collage.html to tools/collage/collage.png (2000×1125).
// Needs the local server (`node server.js`, port 4180 by default) and a build (`node build.js`) for dist/landing-fm.css.
const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const port = process.env.PORT || 4180;
  const b = await chromium.launch();
  const page = await b.newPage({ viewport: { width: 2000, height: 1125 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://localhost:${port}/tools/collage/collage.html`);
  await page.waitForFunction(() => document.body.dataset.ready === '1' && document.fonts.status === 'loaded', null, { timeout: 15000 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(__dirname, 'collage.png') });
  if (errors.length) console.error(errors);
  await b.close();
})();
