// Screenshots for the README (docs/images/), using the made-up sample workbook
// in a fresh browser profile, so no real family data can appear.
//
//   npm run dev                       (in one terminal)
//   node scripts/readme-shots.mjs     (in another)
//
// Uses your installed Google Chrome (set CHROME=/path/to/chrome to override).

import puppeteer from 'puppeteer-core';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const BASE = process.env.BASE || 'http://localhost:5173/';
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const OUT = 'docs/images';
mkdirSync(OUT, { recursive: true });

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  userDataDir: mkdtempSync(join(tmpdir(), 'table-readme-')),
  defaultViewport: { width: 1280, height: 640, deviceScaleFactor: 2 },
});
const page = await browser.newPage();
const scheme = (s) => page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }, { name: 'prefers-color-scheme', value: s }]);
await scheme('light');
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const clickText = (selector, text) =>
  page.evaluate((selector, text) => [...document.querySelectorAll(selector)].find((b) => b.textContent.trim().includes(text)).click(), selector, text);
const shot = async (name, p = page) => {
  await p.evaluate(() => document.querySelectorAll('.toast').forEach((t) => t.remove()));
  await pause(400);
  await p.screenshot({ path: `${OUT}/${name}.png` });
  console.log('saved', `${OUT}/${name}.png`);
};
const preview = async (address) => {
  await page.$eval('#fam-addr', (el) => (el.value = ''));
  await page.type('#fam-addr', address);
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelector('.fam-fit') && !document.querySelector('[data-preview] button[disabled]'), { timeout: 20000 });
  await pause(800);
};

await page.goto(BASE, { waitUntil: 'networkidle0' });
await clickText('.nav-item', 'Settings');
await clickText('button', 'TABLE workbook');
await page.waitForFunction(() => window.tableApp?.state.routes.length > 0);
await pause(600);

// New families: activate a family already in the file (so its stop is flagged), then preview another.
await clickText('.nav-item', 'New families');
await preview('300 Meadowlark Ln, Apt C202, Chapel Hill');
await clickText('button', 'Activate on 17a');
await pause(400);
await preview('300 Meadowlark Ln, Apt C305, Chapel Hill');
await shot('new-families');

// This week, light and dark.
await clickText('.nav-item', 'This week');
await shot('this-week');
await scheme('dark');
await shot('this-week-dark');
await scheme('light');

// A route open in the detail panel.
await page.setViewport({ width: 1440, height: 760, deviceScaleFactor: 2 });
await page.evaluate(() => window.tableApp.openRoute(window.tableApp.state.routes.find((x) => x.name.startsWith('17a')).id));
await page.evaluate(() => document.querySelector('[data-stop]') && [...document.querySelectorAll('.stop')][2]?.scrollIntoView({ block: 'center' }));
await shot('route-panel');

// The driver's phone for that route.
const link = await page.evaluate(async () => {
  const { driverLink } = await import('/src/lib/checkin.js');
  const s = window.tableApp.state;
  return driverLink(location.href, s.routes.find((x) => x.name.startsWith('17a')), { week: '2026-12-07', lookups: s.lookups });
});
const phone = await browser.newPage();
await phone.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }]);
await phone.setViewport({ width: 390, height: 760, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
await phone.goto(link, { waitUntil: 'networkidle0' });
await phone.evaluate(() => [...document.querySelectorAll('[role=tab]')].find((t) => /list/i.test(t.textContent))?.click());
await shot('driver-phone', phone);

await browser.close();
