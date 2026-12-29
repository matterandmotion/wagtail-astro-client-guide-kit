/**
 * `kit admin-map`: records what each screen of the local copy's admin shows, so articles can use
 * the exact labels of this site's Wagtail version.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { readKitJson } from '../lib/backend.mjs';
import { KitError, loadConfig, ROOT } from '../lib/config.mjs';
import { assertLocal } from '../lib/local.mjs';
import { ensureSite, PATHS, runDjangoScript } from '../lib/local-site.mjs';

export const summary = "Record every admin screen's headings, buttons, tabs and labels (read-only).";
export const usage = `Usage: npm run kit -- admin-map [--only <text>]

Starts the local copy if it isn't running, signs in to its admin as the local administrator
(.local-site/login.json) and visits, read-only, every screen: the dashboard, every entry of
the main menu and its submenus (settings, reports, users and groups…), the page explorer, the
"add a page" choices, one page's editor for each page type (or its "add" form when there's no
such page yet), each snippet's listing and one item's editor, an image's and a document's
details, and your account. Writes what each shows (headings, buttons, tabs, labels, the
actions in its menus) to .local-site/admin-map.json, and prints a short version. Use it to
write the admin's labels exactly as this site's Wagtail version shows them. The file holds
content titles, so it stays in .local-site/ and is never committed.

Nothing is changed: after signing in, every request that isn't a plain read is blocked, and
nothing outside this machine is reached.

--only  only the screens whose name contains this text, e.g. --only "page type"`;

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '..', 'lib', 'discover.py');
export const FILE = join(PATHS.dir, 'admin-map.json');
const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]'];

/** What a screen shows: runs in the page. */
function snapshot() {
  const visible = (e) => {
    const r = e.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const words = (e) => (e.innerText || e.textContent || e.getAttribute('aria-label') || e.getAttribute('title') || '').replace(/\s+/g, ' ').trim();
  const texts = (selector, { root = document, all = false, max = 120 } = {}) => [
    ...new Set(
      [...root.querySelectorAll(selector)]
        .filter((e) => all || visible(e))
        .map(words)
        .filter((t) => t && t.length < 90),
    ),
  ].slice(0, max);
  const main = document.querySelector('main') ?? document.body;
  return {
    title: document.title,
    breadcrumbs: texts('[aria-label="Breadcrumb"] a, [aria-label="Breadcrumb"] span, .w-breadcrumbs a'),
    headings: texts('h1, h2, h3, h4', { root: main }),
    tabs: texts('[role=tab]'),
    buttons: texts('button, [role=button], a.button', { root: main }),
    // the actions hidden in dropdowns: the editor's "more actions", a listing row's "…"
    menus: texts('[data-w-dropdown-target="content"] a, [data-w-dropdown-target="content"] button, [role=menu] a, [role=menu] button', { all: true }),
    labels: texts('label, legend', { root: main }),
    links: texts('a', { root: main, max: 80 }),
    messages: texts('.messages li, .help-block, .w-help-text, [role=alert], .w-message', { all: true, max: 40 }),
  };
}

const leaves = (menu = [], trail = []) =>
  menu.flatMap((m) => (m.children ? leaves(m.children, [...trail, m.label]) : [{ ...m, path: [...trail, m.label] }]));

export async function run(args) {
  const { values } = parseArgs({ args, options: { only: { type: 'string' } } });
  const config = loadConfig();
  const site = await ensureSite(config, { quiet: true });
  assertLocal(site.adminUrl);
  if (!site.login?.email || !site.login?.password) throw new KitError('The local admin user is missing (.local-site/login.json). Run: npm run site -- reset');
  const admin = new URL(site.adminUrl);
  const origin = admin.origin;
  const loginPath = `${admin.pathname}login/`;

  const raw = readKitJson(await runDjangoScript(config, SCRIPT, [], { timeoutMs: 180_000 }), 'discover.py');
  const ids = readKitJson(await runDjangoScript(config, SCRIPT, ['ids'], { timeoutMs: 120_000 }), 'discover.py ids');

  // every screen to visit, by name
  const targets = new Map([['dashboard', admin.pathname]]);
  for (const leaf of leaves(raw.adminMenu)) {
    if (leaf.url?.startsWith(admin.pathname)) targets.set(`menu: ${leaf.path.join(' › ')}`, leaf.url);
  }
  targets.set('page explorer: top', `${admin.pathname}pages/`);
  if (ids.home) {
    targets.set('page explorer: home page', `${admin.pathname}pages/${ids.home}/`);
    targets.set('add a page under the home page', `${admin.pathname}pages/${ids.home}/add_subpage/`);
  }
  for (const [key, where] of Object.entries(ids.pages ?? {})) {
    if (where.edit) targets.set(`page type: ${key} (editor)`, `${admin.pathname}pages/${where.edit}/edit/`);
    else if (where.add) targets.set(`page type: ${key} (new page)`, `${admin.pathname}pages/add/${where.add.join('/')}/`);
  }
  for (const [key, s] of Object.entries(raw.snippets ?? {})) {
    if (!s.url) continue;
    targets.set(`snippet: ${key} (listing)`, s.url);
    if (ids.snippets?.[key] !== undefined) targets.set(`snippet: ${key} (editor)`, `${s.url}edit/${ids.snippets[key]}/`);
  }
  if (ids.image) targets.set('image (details)', `${admin.pathname}images/${ids.image}/`);
  if (ids.document) targets.set('document (details)', `${admin.pathname}documents/edit/${ids.document}/`);
  targets.set('account', `${admin.pathname}account/`);
  const selected = [...targets].filter(([name]) => !values.only || name.toLowerCase().includes(values.only.toLowerCase()));
  if (!selected.length) throw new KitError(`No screen's name contains "${values.only}". Names look like: ${[...targets.keys()].slice(0, 6).join('; ')}`);

  let playwright;
  try {
    playwright = await import('playwright');
  } catch {
    throw new KitError('Playwright is missing: npm install');
  }
  const browser = await playwright.chromium.launch({ headless: true }).catch(() => playwright.chromium.launch({ headless: true, channel: 'chrome' }));
  const map = { wagtail: raw.versions?.wagtail ?? site.wagtail, starter: raw.versions?.starter ?? null, siteCommit: site.commit, menu: raw.adminMenu, screens: {}, blocked: [] };
  const blocked = new Set();
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: 'en-US' });
    let signingIn = true;
    // read-only, and only this machine: the one request allowed to change anything is signing in
    await context.route('**/*', (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (!LOCAL_HOSTS.includes(url.hostname)) return route.abort();
      const method = request.method();
      if (method === 'GET' || method === 'HEAD') return route.continue();
      if (signingIn && method === 'POST' && url.origin === origin && url.pathname === loginPath) return route.continue();
      blocked.add(`${method} ${url.pathname.replace(/\/\d+(?=\/|$)/g, '/<id>')}`);
      return route.abort();
    });
    const page = await context.newPage();
    await page.goto(`${origin}${loginPath}`, { timeout: 60_000 });
    await page.fill('input[name="username"]', site.login.email);
    await page.fill('input[name="password"]', site.login.password);
    await Promise.all([page.waitForURL((u) => !u.pathname.startsWith(loginPath), { timeout: 60_000 }).catch(() => {}), page.click('button[type="submit"], input[type="submit"]')]);
    signingIn = false;
    if (new URL(page.url()).pathname.startsWith(loginPath)) throw new KitError(`Couldn't sign in to the local admin as ${site.login.email}. Run: npm run site -- reset`);

    for (const [name, path] of selected) {
      try {
        const response = await page.goto(origin + path, { timeout: 60_000, waitUntil: 'load' });
        await page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => {});
        const status = response?.status() ?? 0;
        map.screens[name] = { path, ...(status >= 400 ? { status } : {}), ...(await page.evaluate(snapshot)) };
      } catch (err) {
        map.screens[name] = { path, error: err.message.split('\n')[0] };
      }
    }
  } finally {
    await browser.close();
  }
  map.blocked = [...blocked].sort();

  mkdirSync(dirname(FILE), { recursive: true });
  writeFileSync(FILE, `${JSON.stringify(map, null, 2)}\n`);
  const failed = Object.entries(map.screens).filter(([, s]) => s.error || s.status);
  console.log(`Wagtail ${map.wagtail}: ${Object.keys(map.screens).length} screens`);
  console.log(`Main menu: ${(raw.adminMenu ?? []).map((m) => m.label).join(' · ')}`);
  for (const m of raw.adminMenu ?? []) if (m.children?.length) console.log(`${m.label}: ${m.children.map((c) => c.label).join(' · ')}`);
  if (failed.length) console.log(`Couldn't read: ${failed.map(([name, s]) => `${name} (${s.error ?? `answered ${s.status}`})`).join('; ')}`);
  if (map.blocked.length) console.log(`Blocked (the admin tried to change something, which is fine): ${map.blocked.join(', ')}`);
  console.log("This is an administrator's view: other groups see less (see profile.json → groups).");
  console.log(`Wrote ${relative(ROOT, FILE)} (headings, buttons, tabs, labels and menus of each screen). It isn't committed.`);
  return 0;
}
