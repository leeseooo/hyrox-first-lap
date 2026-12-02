// Checks that renderer.info.memory (textures, geometries, shader programs) stops growing while the
// player moves between stages again and again (docs/art-bible.md, section 7).
//
// Usage: node scripts/memory-check.js [url] [--rounds=4] [--json=path]
//   url  dev server with ?art=v2 (the dev build exposes window.__three). Default http://localhost:5176/?art=v2
// Each round visits all 16 phases, walking a moment in each, then samples the counters.
import { writeFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const args = process.argv.slice(2);
const opt = (name, fallback) =>
  args.find((a) => a.startsWith(`--${name}=`))?.split('=')[1] ?? fallback;
const url = args.find((a) => !a.startsWith('--')) ?? 'http://localhost:5176/?art=v2';
const rounds = Number(opt('rounds', 4));
const jsonOut = opt('json', null);
const executablePath =
  process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const browser = await chromium.launch({ executablePath });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'ko-KR' });
await page.addInitScript(() => localStorage.setItem('first-lap-language', 'ko'));
await page.goto(url);
await page.waitForFunction(() => window.__three && window.hyrox?.getState);
await page.locator('#experience').scrollIntoViewIfNeeded();
await page.waitForTimeout(6000);
const sample = () =>
  page.evaluate(() => {
    const { memory, programs } = window.__three.renderer.info;
    return { textures: memory.textures, geometries: memory.geometries, programs: programs.length };
  });
const rows = [{ round: 'start', ...(await sample()) }];
for (let round = 1; round <= rounds; round++) {
  for (let p = 0; p < 16; p++) {
    await page.evaluate((n) => window.hyrox.selectPhase(n), p);
    await page.evaluate(() => document.activeElement?.blur());
    await page.keyboard.down('Space');
    await page.waitForTimeout(700);
    await page.keyboard.up('Space');
  }
  rows.push({ round, ...(await sample()) });
}
console.log('round   textures  geometries  programs');
for (const r of rows)
  console.log(
    `${String(r.round).padEnd(6)} ${String(r.textures).padStart(9)} ${String(r.geometries).padStart(11)} ${String(r.programs).padStart(9)}`,
  );
if (jsonOut) await writeFile(jsonOut, JSON.stringify({ url, rounds, rows }, null, 2));
await browser.close();
