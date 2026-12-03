// Automated WCAG 2.2 AA scan (axe-core) of authenticated pages. Signs in through the real form per role.
// Env: QA_TOOLS (playwright-core, @sparticuz/chromium, axe-core), QA_OUT, QA_CAMPUS_ID, QA_ADMIN_EMAIL,
//      QA_ADMIN_PASSWORD, QA_SEED_PASSWORD (optional). Width defaults to 390 px (mobile) and 1280 px (desktop).
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const TOOLS = process.env.QA_TOOLS;
const OUT = process.env.QA_OUT ?? '/tmp/campusbus-qa/a11y';
const BASE = process.env.QA_BASE ?? 'https://qa-web.campusbus.test:4555';
const CAMPUS = process.env.QA_CAMPUS_ID;
const require = createRequire(join(TOOLS, 'package.json'));
const { chromium: playwright } = require('playwright-core');
const sparticuz = (await import(pathToFileURL(join(TOOLS, 'node_modules/@sparticuz/chromium/build/index.js')).href)).default;
const axeSource = readFileSync(join(TOOLS, 'node_modules/axe-core/axe.min.js'), 'utf8');

const accounts = {
  admin: { email: process.env.QA_ADMIN_EMAIL, password: process.env.QA_ADMIN_PASSWORD, pages: ['/admin', '/admin/fleet', '/admin/buses', '/admin/routes', '/admin/schedules', '/admin/directory', '/admin/assignments', '/admin/alerts'] },
  student: { email: 'student1@qa.campusbus.test', password: process.env.QA_SEED_PASSWORD ?? 'QaSeed-Student1!', pages: ['/student', '/student/routes', '/student/live', '/student/schedules', '/student/notifications'] },
  driver: { email: 'driver1@qa.campusbus.test', password: process.env.QA_SEED_PASSWORD ?? 'QaSeed-Driver1!', pages: ['/driver', '/driver/route', '/driver/history'] },
};
const publicPages = ['/', '/roles', '/login'];
const widths = [['mobile', 390, 844], ['desktop', 1280, 800]];

async function signIn(page, a) {
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
  await page.waitForSelector('#campus', { timeout: 15000 });
  await page.selectOption('#campus', CAMPUS);
  await page.fill('#email', a.email);
  await page.fill('#password', a.password);
  await page.click('button[type="submit"]');
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 20000 });
  await page.waitForLoadState('networkidle', { timeout: 30000 });
}

async function scan(page, role, path, vp) {
  if (new URL(page.url()).pathname !== path) await page.goto(`${BASE}${path}`, { waitUntil: 'networkidle', timeout: 30000 });
  await page.waitForTimeout(400);
  await page.addScriptTag({ content: axeSource });
  const result = await page.evaluate(async () => {
    const r = await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] } });
    return r.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.length, target: v.nodes[0]?.target?.join(' ').slice(0, 140) ?? '', summary: v.nodes[0]?.failureSummary?.slice(0, 220) ?? '' }));
  });
  return { role, path, viewport: vp[0], violations: result };
}

const browser = await playwright.launch({ executablePath: await sparticuz.executablePath(), args: sparticuz.args, headless: true });
const results = [];
try {
  for (const [vpName, width, height] of widths) {
    const vp = [vpName, width, height];
    const anonCtx = await browser.newContext({ viewport: { width, height }, ignoreHTTPSErrors: true, reducedMotion: 'reduce' });
    const anon = await anonCtx.newPage();
    for (const path of publicPages) {
      await anon.goto(`${BASE}${path}`, { waitUntil: 'networkidle', timeout: 30000 }).catch(() => {});
      results.push(await scan(anon, 'public', path, vp));
    }
    await anonCtx.close();
    for (const [role, a] of Object.entries(accounts)) {
      const ctx = await browser.newContext({ viewport: { width, height }, ignoreHTTPSErrors: true, reducedMotion: 'reduce' });
      const page = await ctx.newPage();
      try {
        await signIn(page, a);
        for (const path of a.pages) results.push(await scan(page, role, path, vp));
      } catch (e) {
        results.push({ role, path: '/login', viewport: vpName, error: e.message.slice(0, 160) });
      }
      await ctx.close();
    }
  }
} finally {
  await browser.close();
}
mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, 'axe-report.json'), JSON.stringify(results, null, 2));
const counts = {};
for (const r of results) for (const v of r.violations ?? []) counts[`${v.impact}:${v.id}`] = (counts[`${v.impact}:${v.id}`] ?? 0) + 1;
console.log(JSON.stringify({ pages: results.length, errors: results.filter((r) => r.error).length, violationsByRule: counts }, null, 1));
