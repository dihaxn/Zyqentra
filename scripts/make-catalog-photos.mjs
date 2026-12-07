// Renders the WhatsApp catalog pictures from live screenshots of our own projects.
// Each picture shows one real site in a browser window and a phone, with the service name below.
// Run from the repo root:  node scripts/make-catalog-photos.mjs
// Needs Google Chrome installed (or set CHROME_PATH). Writes assets/whatsapp/catalog/<file>.png (1080x1080).
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'assets', 'whatsapp', 'catalog');
const work = mkdtempSync(join(tmpdir(), 'zq-catalog-'));

const items = [
  { file: 'website-design-development', title: ['Website Design', '& Development'], site: 'https://edirisinghe-cushion-works.vercel.app', label: 'Edirisingha Cushion Works' },
  { file: 'custom-web-applications', title: ['Custom Web', 'Applications'], site: 'https://zyoraerp.com/features', label: 'ZyoraERP point of sale', scrollTo: 'The Terminal' },
  { file: 'ai-integration-chatbots', title: ['AI Integration', '& Chatbots'], site: 'https://zyoraerp.com', label: 'ZyoraERP support assistant', openChat: true },
  { file: 'business-process-automation', title: ['Business Process', 'Automation'], site: 'https://zyoraerp.com/features', label: 'ZyoraERP shop day, start to close', scrollTo: 'A day at the counter' },
  { file: 'ecommerce-websites', title: ['E-commerce', 'Websites'], site: 'https://sola-designs-web-store.vercel.app', label: 'Sola Designs online store' },
  { file: 'website-maintenance-support', title: ['Website Maintenance', '& Support'], site: 'https://vangart-web-store.vercel.app', label: 'AxionArt marketplace' },
];

const chromePaths = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
].filter(Boolean);
const executablePath = chromePaths.find((p) => existsSync(p));

const viewports = {
  desk: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 },
  mob: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
};

async function capture(browser, item, kind) {
  const ctx = await browser.newContext(viewports[kind]);
  const page = await ctx.newPage();
  await page.goto(item.site, { waitUntil: 'networkidle', timeout: 60000 });
  await page.waitForTimeout(2500);
  if (item.scrollTo) {
    await page.getByRole('heading', { name: item.scrollTo }).first()
      .evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 110));
    await page.waitForTimeout(1200);
  }
  if (item.openChat) {
    await page.getByRole('button', { name: 'Open help chat' }).click();
    await page.waitForTimeout(1500);
    await page.locator(':focus').evaluate((el) => el.blur()).catch(() => {});
  }
  const path = join(work, `${item.file}-${kind}.png`);
  await page.screenshot({ path });
  await ctx.close();
  return pathToFileURL(path).href;
}

const logo = 'data:image/png;base64,' + readFileSync(join(root, 'assets', 'facebook', 'profile-picture.png')).toString('base64');

function card(item, desk, mob) {
  const host = new URL(item.site).host;
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
  *{box-sizing:border-box;margin:0;padding:0}
  body{width:1080px;height:1080px;overflow:hidden;background:#0a0a0a;font-family:Bahnschrift,'Segoe UI',Arial,sans-serif;color:#f5f5f5;position:relative}
  .glow{position:absolute;inset:0;background:radial-gradient(circle at 70% 38%,rgba(234,88,12,.28),transparent 55%)}
  .corner{position:absolute;right:0;top:0;width:0;height:0;border-top:150px solid #ea580c;border-left:150px solid transparent}
  .brand{position:absolute;left:56px;top:34px;display:flex;align-items:center;gap:16px;font-size:26px;letter-spacing:.16em;font-weight:600}
  .brand img{width:62px;height:62px;border-radius:14px}
  .win{position:absolute;left:56px;top:126px;width:880px;border-radius:16px;overflow:hidden;background:#1c1c1e;box-shadow:0 30px 70px rgba(0,0,0,.65),0 0 0 1px rgba(255,255,255,.08)}
  .bar{height:38px;display:flex;align-items:center;gap:8px;padding:0 16px}
  .bar i{width:12px;height:12px;border-radius:50%;display:block}
  .url{margin-left:18px;flex:1;height:24px;border-radius:12px;background:#2c2c2e;color:#a3a3a3;font-size:15px;display:flex;align-items:center;padding-left:14px;font-family:'Segoe UI',Arial,sans-serif}
  .win img{display:block;width:880px;height:550px;object-fit:cover;object-position:top}
  .phone{position:absolute;left:790px;top:330px;width:246px;height:520px;border-radius:38px;background:#111;padding:9px;box-shadow:0 30px 60px rgba(0,0,0,.7),0 0 0 2px #3a3a3c}
  .phone img{width:100%;height:100%;border-radius:30px;object-fit:cover;object-position:top;display:block}
  .title{position:absolute;left:56px;top:744px;font-size:70px;line-height:1.08;font-weight:600}
  .rule{position:absolute;left:60px;top:916px;width:150px;height:10px;background:#ea580c}
  .label{position:absolute;left:56px;top:946px;font-size:30px;color:#a3a3a3}
  .foot{position:absolute;left:56px;top:1012px;font-size:28px;font-weight:600;color:#ea580c;letter-spacing:.06em}
  </style></head><body>
  <div class="glow"></div><div class="corner"></div>
  <div class="brand"><img src="${logo}">ZYQENTRA LABS</div>
  <div class="win"><div class="bar"><i style="background:#ff5f57"></i><i style="background:#febc2e"></i><i style="background:#28c840"></i><div class="url">${host}</div></div><img src="${desk}"></div>
  <div class="phone"><img src="${mob}"></div>
  <div class="title">${item.title.join('<br>')}</div>
  <div class="rule"></div>
  <div class="label">Our work: ${item.label}</div>
  <div class="foot">ZYQENTRA LABS &nbsp;|&nbsp; SRI LANKA</div>
  </body></html>`;
}

const browser = await chromium.launch(executablePath ? { executablePath } : { channel: 'chrome' });
mkdirSync(out, { recursive: true });
for (const item of items) {
  const desk = await capture(browser, item, 'desk');
  const mob = await capture(browser, item, 'mob');
  const html = join(work, `${item.file}.html`);
  writeFileSync(html, card(item, desk, mob));
  const ctx = await browser.newContext({ viewport: { width: 1080, height: 1080 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  await page.goto(pathToFileURL(html).href, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: join(out, `${item.file}.png`) });
  await ctx.close();
  console.log('wrote', `${item.file}.png`);
}
await browser.close();
