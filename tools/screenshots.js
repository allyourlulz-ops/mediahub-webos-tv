#!/usr/bin/env node
/* Render the app's screens to docs/screenshots with headless Chromium.

   This is a CI tool, not part of the pack: nothing here is staged into the
   .ipk, and the browser it uses is a current Chromium, not the TV's 53. The
   pictures are of the real screens rendered from the real code, which is the
   honest thing to show; a capture from an actual set is still the only proof
   of how the glass and the focus rings behave there.

   Serve the repository over http first (file:// blocks the font fetches):
     python3 -m http.server 8099 --bind 127.0.0.1 &
     node tools/screenshots.js
*/
'use strict';

const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const BASE = process.env.SHOT_BASE || 'http://127.0.0.1:8099';
const OUT = path.resolve(__dirname, '..', 'docs', 'screenshots');

/* Each shot is a page-side function, so it is serialised into the app and may
   only touch what is global there (MH). */
const SHOTS = [
  { file: 'home.png', go: () => MH.app.goRoot('home') },
  { file: 'source-picker.png', go: () => MH.app.go('source') },
  { file: 'source-form.png', go: () => MH.app.go('source', { kind: 'jellyfin' }) },
  { file: 'settings.png', go: () => MH.app.goRoot('settings') },
  { file: 'search.png', go: () => MH.app.goRoot('search') },
  { file: 'probe.png', go: () => MH.app.goRoot('probe') }
];

async function shoot() {
  fs.mkdirSync(OUT, { recursive: true });

  const browser = await chromium.launch();
  const context = await browser.newContext({
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 1,
    colorScheme: 'dark'
  });
  const page = await context.newPage();

  const problems = [];
  page.on('pageerror', (err) => problems.push('pageerror: ' + String(err)));
  page.on('requestfailed', (req) => {
    problems.push('requestfailed: ' + req.url() + ' ' + (req.failure() && req.failure().errorText));
  });

  await page.goto(BASE + '/index.html', { waitUntil: 'load' });
  await page.waitForFunction(() => !!(window.MH && window.MH.app && window.MH.data));

  /* Inter is bundled as a file; use it here so the pictures match the look the
     Settings screen offers, and wait for it rather than racing the first paint. */
  await page.evaluate(() => {
    MH.data.patchSettings({ font: 'inter' });
    MH.app.applyLook();
  });
  await page.evaluate(() => (document.fonts ? document.fonts.ready.then(() => true) : true));

  for (const shot of SHOTS) {
    await page.evaluate(shot.go);
    await page.waitForTimeout(800);
    await page.screenshot({ path: path.join(OUT, shot.file) });
    console.log('shot ' + shot.file);
  }

  await browser.close();

  /* A missing poster or a 404 for a source that is not configured is expected
     here; print them so a real failure is visible in the job log, but do not
     fail the build over them. */
  if (problems.length) {
    console.log('page problems (' + problems.length + '):');
    problems.forEach((line) => console.log('  ' + line));
  }
}

shoot().catch((err) => {
  console.error(err && err.stack ? err.stack : err);
  process.exit(1);
});
