// Captures the look spike (spike/look) from a running dev server and writes art/spike/<tag>/.
// Usage: node scripts/look-shots.js [baseUrl] [tag] [extraQuery]
//   e.g. node scripts/look-shots.js http://localhost:5173 r1 "spot=900&env=0.22"
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const baseUrl = process.argv[2] ?? 'http://localhost:5173';
const tag = process.argv[3] ?? 'r1';
const extra = process.argv[4] ?? '';
const outDir = new URL(`../art/spike/${tag}/`, import.meta.url);
const executablePath =
  process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const SHOTS = (process.env.SHOTS ?? 'game,hero,side,wide,swatches').split(',');

await mkdir(outDir, { recursive: true });
const browser = await chromium.launch({ executablePath });
const info = {};
for (const shot of SHOTS) {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 720 },
    deviceScaleFactor: 1,
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(`${baseUrl}/spike/look/?shot=${shot}${extra ? `&${extra}` : ''}`);
  await page.waitForFunction(() => window.__ready, null, { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(300);
  await page.screenshot({ path: new URL(`${shot}.png`, outDir).pathname });
  info[shot] = { ...(await page.evaluate(() => window.__info)), errors };
  await page.close();
}
await writeFile(new URL('info.json', outDir), JSON.stringify(info, null, 2));
await browser.close();
console.log(JSON.stringify(info));
