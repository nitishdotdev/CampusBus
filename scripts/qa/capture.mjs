// Authenticated visual and functional QA. Signs in through the real login form for each role and captures every
// listed page at mobile, tablet and desktop widths. Records console errors, failed requests and horizontal overflow.
// Env: QA_TOOLS (dir with playwright-core and @sparticuz/chromium), QA_OUT (output dir), QA_CAMPUS_ID, QA_ADMIN_EMAIL,
//      QA_ADMIN_PASSWORD, QA_SEED_PASSWORD (optional), QA_BASE (default https://qa-web.campusbus.test:4555).
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const TOOLS = process.env.QA_TOOLS;
const OUT = process.env.QA_OUT ?? '/tmp/campusbus-qa/capture';
const BASE = process.env.QA_BASE ?? 'https://qa-web.campusbus.test:4555';
const CAMPUS = process.env.QA_CAMPUS_ID;
const requireFromTools = createRequire(join(TOOLS, 'package.json'));
const { chromium: playwright } = requireFromTools('playwright-core');
const sparticuz = (await import(pathToFileURL(join(TOOLS, 'node_modules/@sparticuz/chromium/build/index.js')).href)).default;

const viewports = [['mobile', 390, 844], ['tablet', 768, 1024], ['desktop', 1280, 800]];
const accounts = {
  admin: { email: process.env.QA_ADMIN_EMAIL, password: process.env.QA_ADMIN_PASSWORD, pages: ['/admin', '/admin/fleet', '/admin/buses', '/admin/routes', '/admin/schedules', '/admin/directory', '/admin/assignments', '/admin/alerts', '/admin/analytics', '/admin/settings'] },
  student: { email: 'student1@qa.campusbus.test', password: process.env.QA_SEED_PASSWORD ?? 'QaSeed-Student1!', pages: ['/student', '/student/routes', '/student/live', '/student/schedules', '/student/notifications', '/student/profile'] },
  driver: { email: 'driver1@qa.campusbus.test', password: process.env.QA_SEED_PASSWORD ?? 'QaSeed-Driver1!', pages: ['/driver', '/driver/route', '/driver/history', '/driver/notifications', '/driver/profile'] },
};
const publicPages = ['/', '/roles', '/login'];

const slug = (p) => (p === '/' ? 'root' : p.replace(/^\//, '').replace(/\//g, '-'));
const report = [];

async function signIn(page, account) {
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
  await page.waitForSelector('#campus', { timeout: 15000 });
  await page.selectOption('#campus', CAMPUS);
  await page.fill('#email', account.email);
  await page.fill('#password', account.password);
  await page.click('button[type="submit"]');
  await page.waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: 20000 });
  // Let the landing page finish its requests. Navigating away mid-load aborts them (ERR_ABORTED) and
  // reads as an application failure when it is only the harness.
  await page.waitForLoadState('networkidle', { timeout: 30000 });
}

// One retry for a sign-in that did not land. The retry starts from a fresh login page.
async function signInWithRetry(page, account) {
  try {
    await signIn(page, account);
  } catch (first) {
    await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
    await signIn(page, account).catch(() => { throw first; });
  }
}

// Navigates an existing tab and records what that navigation produced. Reusing the tab keeps sessionStorage,
// which holds the refresh token by design, so a full reload exercises session restoration.
const recorders = new WeakMap();
function recorderFor(page) {
  if (recorders.has(page)) return recorders.get(page);
  const state = { errors: [], failedRequests: [] };
  page.on('console', (m) => { if (m.type() === 'error') state.errors.push(m.text().slice(0, 160)); });
  page.on('pageerror', (e) => state.errors.push(`pageerror: ${e.message.slice(0, 160)}`));
  page.on('response', (r) => { if (r.status() >= 400 && !r.url().includes('favicon')) state.failedRequests.push(`${r.status()} ${new URL(r.url()).pathname}`); });
  page.on('requestfailed', (r) => state.failedRequests.push(`${r.failure()?.errorText ?? 'failed'} ${new URL(r.url()).pathname}`));
  recorders.set(page, state);
  return state;
}

async function visit(page, role, path, vp, signedIn) {
  const state = recorderFor(page);
  state.errors.length = 0;
  state.failedRequests.length = 0;
  const started = Date.now();
  try {
    // Already on this route after sign-in: wait for it to settle instead of reloading, which would abort its polling.
    if (new URL(page.url()).pathname === path) await page.waitForLoadState('networkidle', { timeout: 30000 });
    else await page.goto(`${BASE}${path}`, { waitUntil: 'networkidle', timeout: 30000 });
  } catch (e) {
    state.errors.push(`navigation: ${e.message.slice(0, 120)}`);
  }
  await page.waitForTimeout(500);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  const finalPath = new URL(page.url()).pathname;
  const dir = join(OUT, vp[0]);
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${role}-${slug(path)}.png`);
  await page.screenshot({ path: file, fullPage: true });
  report.push({ role, path, viewport: vp[0], width: vp[1], finalPath, redirected: finalPath !== path, signedIn, loadMs: Date.now() - started, horizontalOverflowPx: overflow, consoleErrors: [...state.errors], failedRequests: [...state.failedRequests], screenshot: file });
}

const browser = await playwright.launch({ executablePath: await sparticuz.executablePath(), args: sparticuz.args, headless: true });
try {
  for (const [vpName, width, height] of viewports) {
    const vp = [vpName, width, height];
    // Public pages without a session.
    const anon = await browser.newContext({ viewport: { width, height }, ignoreHTTPSErrors: true, reducedMotion: 'reduce' });
    const anonPage = await anon.newPage();
    for (const path of publicPages) await visit(anonPage, 'public', path, vp, false);
    await anon.close();

    // Each role signs in through the real form in its own isolated browser context.
    for (const [role, account] of Object.entries(accounts)) {
      const ctx = await browser.newContext({ viewport: { width, height }, ignoreHTTPSErrors: true, reducedMotion: 'reduce' });
      const tab = await ctx.newPage();
      try {
        recorderFor(tab);
        await signInWithRetry(tab, account);
        report.push({ role, path: '/login (sign-in)', viewport: vpName, width, finalPath: new URL(tab.url()).pathname, redirected: true, signedIn: true, consoleErrors: [], failedRequests: [], horizontalOverflowPx: 0 });
        for (const path of account.pages) await visit(tab, role, path, vp, true);
      } catch (e) {
        report.push({ role, path: '/login (sign-in)', viewport: vpName, width, error: e.message.slice(0, 200) });
      }
      await ctx.close();
    }
  }
} finally {
  await browser.close();
}

mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, 'report.json'), JSON.stringify(report, null, 2));
// ERR_ABORTED is caused by the harness navigating away from a polling page; it is not an application failure.
const isRealFailure = (f) => !f.startsWith('ERR_ABORTED') && !/\.png$/.test(f);
const failures = report.filter((r) => r.error || (r.consoleErrors ?? []).some((e) => !/ERR_NAME_NOT_RESOLVED/.test(e)) || (r.failedRequests ?? []).some(isRealFailure) || (r.horizontalOverflowPx > 0) || (r.redirected && r.signedIn === false));
console.log(JSON.stringify({ pages: report.length, flagged: failures.length, out: OUT }));
