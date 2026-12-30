/**
 * `kit shots`: takes the guide's screenshots from the local copy of the website, so they can all
 * be taken again when the admin or the site changes.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { readKitJson } from '../lib/backend.mjs';
import { KitError, loadConfig, ROOT } from '../lib/config.mjs';
import { assertLocal } from '../lib/local.mjs';
import { ensureSite, publicHosts, runDjangoScript } from '../lib/local-site.mjs';
import { HIDE_DEV_TOOLBAR, hideFloating, loadWholePage, mark, markedRect, markPart, postPreview, preparePanel, ringAround, settled, sidePanelsOf, tabsOf } from '../lib/shots-browser.mjs';

export const summary = 'Take the screenshots listed in shots/*.mjs from the local copy.';
export const usage = `Usage: npm run shots [-- <group>[:<prefix>] ...] [--list]

Takes the screenshots listed in shots/<group>.mjs from the local copy of the website (npm run
site; started if it isn't running) into src/assets/screens/<name>.webp, and records in
src/assets/screens/screens.json which Wagtail version and website commit each was taken from.

  npm run shots                    every shot
  npm run shots -- home pages      only shots/home.mjs and shots/pages.mjs
  npm run shots -- home:admin-     only shots in home.mjs whose name starts with admin-
  npm run shots -- --list          list the shots without taking them

Shots never change anything. The browser signs in to the admin once, as the local administrator
(.local-site/login.json); after that every request that isn't a plain read is blocked (saving,
publishing, deleting, autosave), except Wagtail's preview check in preview shots, which reads the
form to show the preview and never saves it. Nothing outside this machine is reached either: the
website's public domains, Wagtail's update check, Turnstile, web fonts and trackers are blocked.

A shot list (shots/<group>.mjs) exports an array of shots:

  export default [
    { name: 'home/page', kind: 'site', path: '/' },
    { name: 'home/admin-hero', page: '/', fields: ['hero_heading', 'hero_image'] },
  ];

  name      the file, relative to src/assets/screens, without .webp
  kind      "admin" (the default) or "site" (the default with preview)

  Admin shots, where to go (one of; the dashboard when none is given):
    path      an admin path, e.g. "/admin/images/"
    page      a page's editor, by its address on the website ("/about/") or its id
    pageType  the editor of the first page of a type, e.g. "pages.ArticlePage"
    add       the form for a new page of a type, under the first page that can hold one, or
              under the page you name: "pages.ArticlePage" or ["pages.ArticlePage", "/journal/"].
              Shown, never saved
    snippet   a snippet's editor: ["pages.Person", 3] (its id) or ["pages.Person", "first"]
    setting   a settings form, e.g. "site_settings.FooterSettings"
    list      a listing: "pages" or ["pages", "/journal/"] (the pages under one), "images",
              "documents", "forms" or ["forms", "/contact/"] (that form's submissions), or a
              snippet such as "pages.Person"
    tab       open this tab of the editor first, e.g. "Promote"
  Admin shots, what to capture (default: the window):
    fields    [first, last]: the form's fields from first to last, by field name (as in
              src/data/site/model.json), with their labels. On another tab, it opens that tab
    field     one field, by name
    row       [field, n]: the nth row (from 0) of an inline panel, or the nth block of a
              StreamField, e.g. ['form_fields', 0] or ['body', 2]
    panel     a side panel of the editor: "Status", "Preview", "Checks" or "Comments"; or a
              section of the form, by its heading, e.g. "Hero"
    selector  any CSS or Playwright selector (e.g. "main", "text=Collapse all")
    signedOut true: as someone not signed in sees the admin: the sign-in page, or the path you
              give (with a selector, wait, actions and the window size only)
  Site shots:
    path      a page, e.g. "/about/"
    preview   a page's preview, as editors see it from the admin (Preview, then "Preview in new
              tab"): its latest draft, with the preview badge. By its address or id, e.g. "/about/"
    selector  the part of the page to capture (default: the window), with pad around it; the
              site's fixed header and floating bars are hidden for it
  Both:
    wait      a CSS selector to wait for first
    actions   steps before the shot: ['click', sel], ['hover', sel], ['press', key],
              ['scroll', sel], ['select', sel, value], ['select-label', sel, text],
              ['wait', ms], ['top'], ['to', sel, offset?] (scroll sel near the top)
    mark      draw an orange ring around what readers should click, after the actions: a
              selector as for actions, or a list of them, e.g. 'role=tab[name="Promote"]'.
              The ring sits over the page (nothing moves); a mark that finds nothing visible
              fails the shot. For "where to click" shots only, not every shot
    width, height  the window (default 1280 × 820)
    pad       space around a part (default 12, 0 for a side panel). An admin part taken with
              only a selector is captured as it is, without pad
    maxh      cut the shot to at most this height, from the top
    grow      with selector: grow the window until the element fits; block: "start" (default)
              or "center" says where it's scrolled to first

The admin's sticky header and action bar are hidden while a part of it (fields, a row, a
section, a selector with grow) is captured. Screenshots are taken at twice their size on the
page, and stored as WebP at most 1600 px wide. Fonts are loaded, animations are stopped, and
times show in the website's time zone (UTC if it has none).`;

const SCREENS = join(ROOT, 'src', 'assets', 'screens');
const RECORD = join(SCREENS, 'screens.json');
const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '..', 'lib', 'shots.py');
const MAX_WIDTH = 1600;
const ACTION_TIMEOUT = 10_000;
const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]'];
// Wagtail shows users' pictures from Gravatar; the shots show its own default picture instead
const GRAVATAR = /(^|\.)gravatar\.com$/;
// Wagtail's editor tells the server every few seconds who is editing; blocked like every write,
// but not worth a line each
const ROUTINE = /\/editing-sessions\//;

const WHERE = ['path', 'page', 'pageType', 'add', 'snippet', 'setting', 'list'];
const WHAT = ['fields', 'field', 'row', 'panel', 'selector'];
const COMMON = ['name', 'kind', 'wait', 'actions', 'mark', 'width', 'height', 'pad', 'maxh', 'grow', 'block'];
const KEYS = { admin: [...COMMON, ...WHERE, ...WHAT, 'tab', 'signedOut'], site: [...COMMON, 'path', 'preview', 'selector'] };
// what EmDash shot lists said, and what to write instead
const RENAMED = { entry: 'page, pageType or snippet', signedIn: 'preview (a page as editors preview it)', editMode: 'preview', locale: 'page (by the address of that language)' };

/** A shot's kind: "site" for preview shots unless it says otherwise, else "admin". */
export const kindOf = (shot) => shot.kind ?? (shot.preview !== undefined ? 'site' : 'admin');

/** Whether a shot needs Wagtail's preview check (the one write shots let through). */
// the Checks panel runs its checks on the preview, so it needs Wagtail's preview check too
export const usesPreview = (shot) => (kindOf(shot) === 'site' ? shot.preview !== undefined : typeof shot.panel === 'string' && ['preview', 'checks'].includes(shot.panel.trim().toLowerCase()));

const isRef = (v) => (typeof v === 'string' && v.startsWith('/')) || Number.isInteger(v) || (typeof v === 'string' && /^\d+$/.test(v));
const isModel = (v) => typeof v === 'string' && /^[\w]+\.[\w]+$/.test(v);

/** What's wrong with a shot as written, in words, or null. */
export function shotProblem(shot) {
  const kind = kindOf(shot);
  if (!['admin', 'site'].includes(kind)) return `kind is "admin" or "site", not ${JSON.stringify(shot.kind)}`;
  const unknown = Object.keys(shot).filter((k) => !KEYS[kind].includes(k));
  if (unknown.length) {
    const hints = unknown.filter((k) => RENAMED[k]).map((k) => `instead of ${k}, use ${RENAMED[k]}`);
    return `${kind} shots don't take ${unknown.join(', ')}${hints.length ? ` (${hints.join('; ')})` : ''}`;
  }
  if (shot.path !== undefined && (typeof shot.path !== 'string' || !shot.path.startsWith('/'))) return `path starts with /, e.g. "${kind === 'site' ? '/about/' : '/admin/images/'}"`;
  if (shot.mark !== undefined) {
    const marks = [].concat(shot.mark);
    if (!marks.length || !marks.every((m) => typeof m === 'string' && m.trim())) return 'mark is a selector, or a list of selectors, e.g. \'role=tab[name="Promote"]\'';
  }
  if (kind === 'site') {
    if (shot.path !== undefined && shot.preview !== undefined) return 'a site shot takes a path or a preview, not both';
    if (shot.preview !== undefined && !isRef(shot.preview)) return 'preview is a page\'s address on the website ("/about/") or its id';
    return null;
  }
  const where = WHERE.filter((k) => shot[k] !== undefined);
  const what = WHAT.filter((k) => shot[k] !== undefined);
  if (where.length > 1) return `say where to go with one of ${WHERE.join(', ')}, not ${where.join(' and ')}`;
  if (what.length > 1) return `capture one thing: ${what.join(' or ')}`;
  if (shot.signedOut) {
    if (where.some((k) => k !== 'path') || what.some((k) => k !== 'selector') || shot.tab) return 'signedOut shots take a path (the sign-in page by default) and a selector, not an editor or a listing';
    return null;
  }
  if (shot.page !== undefined && !isRef(shot.page)) return 'page is a page\'s address on the website ("/about/") or its id';
  if (shot.pageType !== undefined && !isModel(shot.pageType)) return 'pageType is written app.Model, e.g. "pages.ArticlePage"';
  if (shot.add !== undefined && !(isModel([].concat(shot.add)[0]) && (!Array.isArray(shot.add) || shot.add[1] === undefined || isRef(shot.add[1])))) {
    return 'add is a page type, "pages.ArticlePage", or a page type and the page to add it under, ["pages.ArticlePage", "/journal/"]';
  }
  if (shot.snippet !== undefined && !isModel([].concat(shot.snippet)[0])) return 'snippet is ["app.Model", id or "first"], e.g. ["pages.Person", "first"]';
  if (shot.setting !== undefined && !isModel(shot.setting)) return 'setting is written app.Model, e.g. "site_settings.FooterSettings"';
  if (shot.list !== undefined) {
    const [list, at] = [].concat(shot.list);
    if (!(['pages', 'images', 'documents', 'forms'].includes(list) || isModel(list))) return 'list is "pages", "images", "documents", "forms" or a snippet such as "pages.Person"';
    if (at !== undefined && !(['pages', 'forms'].includes(list) && isRef(at))) return 'list takes a page only for "pages" and "forms": ["forms", "/contact/"]';
  }
  const needsEditor = ['fields', 'field', 'row', 'tab'].filter((k) => shot[k] !== undefined);
  if (needsEditor.length && (where.length === 0 || shot.list !== undefined)) return `${needsEditor.join(' and ')} need an editor: page, pageType, add, snippet or setting (or a path to one)`;
  if (shot.fields !== undefined && !(Array.isArray(shot.fields) && shot.fields.length === 2 && shot.fields.every((f) => typeof f === 'string'))) return 'fields is [first, last]: two field names';
  if (shot.row !== undefined && !(Array.isArray(shot.row) && typeof shot.row[0] === 'string' && Number.isInteger(shot.row[1] ?? 0) && (shot.row[1] ?? 0) >= 0)) return 'row is [field name, n], with n counting from 0';
  return null;
}

/** The admin screen a shot goes to, as kit/lib/shots.py takes it; null for a path or the dashboard. */
export function targetOf(shot) {
  if (shot.preview !== undefined) return { preview: shot.preview };
  if (shot.page !== undefined) return { page: shot.page };
  if (shot.pageType !== undefined) return { pageType: shot.pageType };
  if (shot.add !== undefined) {
    const [add, parent = null] = [].concat(shot.add);
    return { add, parent };
  }
  if (shot.snippet !== undefined) {
    const [snippet, id = 'first'] = [].concat(shot.snippet);
    return { snippet, id };
  }
  if (shot.setting !== undefined) return { setting: shot.setting };
  if (shot.list !== undefined) {
    const [list, at = null] = [].concat(shot.list);
    return { list, at };
  }
  return null;
}

/** A blocked write as the report shows it: ids become <id>, so repeats count as one. */
export const writeLabel = (method, url) => `${method} ${new URL(url).pathname.replace(/\/\d+(?=\/|$)/g, '/<id>')}`;

/** Which step of a shot's actions failed, and why, in words an agent can act on. */
export function actionError(index, count, action, err) {
  const first = String(err?.message ?? err).split('\n')[0];
  const why = /Timeout \d+ms exceeded/.test(first)
    ? `nothing on the page matched ${JSON.stringify(action[1])} within ${ACTION_TIMEOUT / 1000} s, or it stayed hidden or covered. Check the selector on the page, or add a wait step before it`
    : first;
  return `action ${index + 1} of ${count}, ${JSON.stringify(action)}: ${why}`;
}

/** Why a shot's `mark` failed: nothing visible matched it. */
export const markError = (selector) =>
  `mark: nothing on the page matched ${JSON.stringify(selector)} within ${ACTION_TIMEOUT / 1000} s, or it stayed hidden. Check the selector on the page, or open what holds it with actions first (a menu, a tab, a collapsed section)`;

const noMatch = (selector) => `selector: nothing on the page matched ${JSON.stringify(selector)} within ${ACTION_TIMEOUT / 1000} s. Check it on the page, or wait for it first (wait: '<selector>')`;

/** Waits for a shot's `selector`, and says so plainly when nothing on the page matches it. */
async function findSelector(page, selector) {
  if (!selector) return;
  await page.locator(selector).first().waitFor({ state: 'attached', timeout: ACTION_TIMEOUT }).catch(() => {
    throw new KitError(noMatch(selector));
  });
}

/** The screenshots in `dir`, as names: "pages/pricing" for pages/pricing.webp. */
function imagesIn(dir, prefix = '') {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.isDirectory()) return imagesIn(join(dir, entry.name), `${prefix}${entry.name}/`);
    return entry.name.endsWith('.webp') ? [`${prefix}${entry.name.slice(0, -5)}`] : [];
  }).sort();
}

/** The shot lists in shots/, filtered by "group" or "group:prefix" arguments. */
export async function loadShots(selectors = [], dir = join(ROOT, 'shots')) {
  if (!existsSync(dir)) return [];
  const wanted = new Map();
  for (const s of selectors) {
    const [group, prefix = ''] = s.split(':');
    if (!wanted.has(group)) wanted.set(group, []);
    wanted.get(group).push(prefix);
  }
  const files = readdirSync(dir).filter((f) => f.endsWith('.mjs')).sort();
  for (const group of wanted.keys()) if (!files.includes(`${group}.mjs`)) throw new KitError(`No shot list shots/${group}.mjs`);
  const out = [];
  for (const file of files) {
    const group = file.replace(/\.mjs$/, '');
    if (wanted.size && !wanted.has(group)) continue;
    const mod = await import(pathToFileURL(join(dir, file)).href);
    const list = mod.default ?? mod.shots;
    if (!Array.isArray(list)) throw new KitError(`shots/${file} must export an array of shots (export default [...])`);
    const prefixes = wanted.get(group) ?? [''];
    for (const shot of list) {
      if (!shot?.name) throw new KitError(`shots/${file}: every shot needs a name`);
      const short = shot.name.split('/').at(-1);
      if (prefixes.some((p) => shot.name.startsWith(p) || short.startsWith(p))) out.push({ group, shot });
    }
  }
  const names = new Map();
  for (const { group, shot } of out) {
    if (names.has(shot.name)) throw new KitError(`Two shots are named ${shot.name} (shots/${names.get(shot.name)}.mjs and shots/${group}.mjs)`);
    names.set(shot.name, group);
  }
  return out;
}

/** A time zone the browser knows, or null. */
function knownZone(zone) {
  if (!zone) return null;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
    return zone;
  } catch {
    return null;
  }
}

async function launch(chromium) {
  const options = { headless: true };
  if (process.env.KIT_CHROME) return chromium.launch({ ...options, executablePath: process.env.KIT_CHROME });
  try {
    return await chromium.launch(options);
  } catch (err) {
    try {
      return await chromium.launch({ ...options, channel: 'chrome' });
    } catch {
      throw new KitError(`No browser for screenshots. Install Playwright's: npx playwright install chromium\n(or point KIT_CHROME at a Chrome or Chromium executable)\n${err.message.split('\n')[0]}`);
    }
  }
}

export async function run(args) {
  const { positionals, values } = parseArgs({ args, allowPositionals: true, options: { list: { type: 'boolean' } } });
  const config = loadConfig();
  const shots = await loadShots(positionals);
  if (values.list) {
    for (const { group, shot } of shots) console.log(`${group.padEnd(12)} ${shot.name}`);
    console.log(`${shots.length} shots`);
    return 0;
  }
  if (!shots.length) throw new KitError(positionals.length ? 'No shots matched.' : 'No shots yet: add a shot list in shots/<group>.mjs (npm run kit -- help shots shows the format).');
  const problems = shots.flatMap(({ group, shot }) => {
    const problem = shotProblem(shot);
    return problem ? [`shots/${group}.mjs, ${shot.name}: ${problem}`] : [];
  });
  if (problems.length) throw new KitError(`These shots can't be taken as written:\n${problems.map((p) => `  ${p}`).join('\n')}\n(npm run kit -- help shots lists what each shot takes)`);

  const site = await ensureSite(config);
  const profileFile = join(ROOT, 'src', 'data', 'site', 'profile.json');
  const discovered = existsSync(profileFile) ? JSON.parse(readFileSync(profileFile, 'utf8')).siteCommit : null;
  if (discovered && site.commit && discovered !== site.commit) {
    console.warn(`warning: discovery describes the website at ${discovered.slice(0, 12)}, but these shots come from ${site.commit.slice(0, 12)}. Run npm run discover, or set site.ref back to the commit the guide documents.`);
  }
  const backend = new URL(site.backendUrl).origin;
  const frontend = new URL(site.frontendUrl).origin;
  assertLocal(backend);
  assertLocal(frontend);
  if (!site.login?.email || !site.login?.password) throw new KitError('The local admin user is missing (.local-site/login.json). Run: npm run site -- reset');
  const ports = new Set([config.site.port, config.site.backendPort]);
  const ownHosts = new Set([...publicHosts(), ...[config.site.url, config.site.admin].filter(Boolean).map((u) => new URL(u).hostname)]);

  // the admin screens the shots go to, from the backend's own URL names
  const targets = new Map();
  for (const { shot } of shots) {
    const target = targetOf(shot);
    if (target) targets.set(shot.name, target);
  }
  const answer = readKitJson(
    await runDjangoScript(config, SCRIPT, [JSON.stringify({ user: site.login.email, targets: [...targets.values()] })], { timeoutMs: 120_000 }),
    'shots.py',
  );
  [...targets.keys()].forEach((name, i) => targets.set(name, answer.targets[i]));
  if (answer.noticesSeen?.length) console.log(`The local admin has now seen the admin menu's notices (${answer.noticesSeen.join(', ')}), as the website's editors have.`);

  let playwright;
  try {
    playwright = await import('playwright');
  } catch {
    throw new KitError('Playwright is missing: npm install');
  }
  let sharp;
  try {
    sharp = (await import('sharp')).default;
  } catch {
    throw new KitError('sharp is missing: npm install');
  }

  // dates and times in the admin show in the browser's time zone: use the website's own, so the
  // shots match what its editors see and don't give away where they were taken
  const timezoneId = knownZone(answer.timeZone) ?? 'UTC';
  console.log(`Times in the screenshots are in the website's time zone, ${timezoneId}.`);
  const browser = await launch(playwright.chromium);
  const common = { deviceScaleFactor: 2, colorScheme: 'light', reducedMotion: 'reduce', timezoneId, locale: config.language === 'en' ? 'en-US' : config.language, viewport: { width: 1280, height: 820 } };
  const outside = new Map();
  const writes = new Map();
  const count = (map, key) => map.set(key, (map.get(key) ?? 0) + 1).get(key);
  let avatar;
  async function defaultAvatar() {
    if (avatar === undefined) {
      const url = backend + answer.avatar;
      assertLocal(url);
      const response = await fetch(url).catch(() => null);
      avatar = response?.ok ? Buffer.from(await response.arrayBuffer()) : null;
    }
    return avatar;
  }
  // Every request goes through this: only the local copy's two servers answer, and only reads
  // reach them, but for the exceptions `allow` makes (signing in, the preview check).
  const guard = (allow = () => false) => async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    if (!LOCAL_HOSTS.includes(url.hostname) || !ports.has(Number(url.port))) {
      if (GRAVATAR.test(url.hostname) && (await defaultAvatar())) return route.fulfill({ status: 200, contentType: 'image/png', body: avatar });
      count(outside, url.host);
      return route.abort('blockedbyclient');
    }
    if (method === 'GET' || method === 'HEAD' || allow(method, url)) return route.continue();
    const label = writeLabel(method, request.url());
    if (count(writes, label) === 1 && !ROUTINE.test(url.pathname)) console.log(`     blocked ${label}`);
    return route.abort('blockedbyclient');
  };

  // sign in once, in a context of its own: the only place the sign-in form may be sent
  let signingIn = true;
  const signInContext = await browser.newContext(common);
  await signInContext.route('**/*', guard((method, url) => signingIn && method === 'POST' && url.origin === backend && url.pathname === answer.login));
  const signInPage = await signInContext.newPage();
  await signInPage.goto(backend + answer.login, { timeout: 120_000 });
  await signInPage.fill('input[name="username"]', answer.signIn);
  await signInPage.fill('input[name="password"]', site.login.password);
  await Promise.all([
    signInPage.waitForURL((u) => !u.pathname.startsWith(answer.login), { timeout: 60_000 }).catch(() => {}),
    signInPage.click('button[type="submit"], input[type="submit"]'),
  ]);
  signingIn = false;
  const signedIn = !new URL(signInPage.url()).pathname.startsWith(answer.login);
  const storageState = await signInContext.storageState();
  await signInContext.close();
  if (!signedIn) {
    await browser.close();
    throw new KitError(`Couldn't sign in to the local admin as ${site.login.email}. Run: npm run site -- reset`);
  }

  // the admin, signed in, read-only but for the preview check in preview shots
  let previewing = false;
  const admin = await browser.newContext({ ...common, storageState });
  await admin.addInitScript(HIDE_DEV_TOOLBAR);
  // every screen starts as Wagtail first shows it: it remembers in the browser which side panel
  // was open and how wide it was, which an earlier shot would otherwise leave behind
  await admin.addInitScript((origin) => {
    if (location.origin === origin) localStorage.clear();
  }, backend);
  await admin.route('**/*', guard((method, url) => previewing && method === 'POST' && url.origin === backend && url.pathname.startsWith(answer.admin) && url.pathname.endsWith('/preview/')));
  // the website, as a visitor sees it
  const visitor = await browser.newContext(common);
  await visitor.addInitScript(HIDE_DEV_TOOLBAR);
  await visitor.route('**/*', guard());
  // the admin without signing in; made when a shot needs it
  let signedOut;
  async function signedOutContext() {
    if (!signedOut) {
      signedOut = await browser.newContext(common);
      await signedOut.addInitScript(HIDE_DEV_TOOLBAR);
      await signedOut.route('**/*', guard());
    }
    return signedOut;
  }

  async function act(page, actions = []) {
    for (const [i, action] of actions.entries()) {
      const [op, a, b] = action;
      // an action on something that isn't there fails after ACTION_TIMEOUT, not Playwright's 30 s
      const timeout = ACTION_TIMEOUT;
      try {
        if (op === 'click') await page.locator(a).first().click({ timeout });
        else if (op === 'hover') await page.locator(a).first().hover({ timeout });
        else if (op === 'press') await page.keyboard.press(a);
        else if (op === 'scroll') await page.locator(a).first().scrollIntoViewIfNeeded({ timeout });
        else if (op === 'select') await page.locator(a).first().selectOption(b, { timeout });
        else if (op === 'select-label') await page.locator(a).first().selectOption({ label: b }, { timeout });
        else if (op === 'top') {
          // the window and whatever scrolls inside it (the admin's main area)
          await page.evaluate(() => {
            for (const el of [document.scrollingElement, ...document.querySelectorAll('body *')]) if (el?.scrollTop) el.scrollTo({ top: 0, behavior: 'instant' });
          });
        }
        else if (op === 'to') {
          await page.locator(a).first().evaluate((el, offset) => {
            // the nearest ancestor that scrolls (a side panel, a dialog), or the window
            let box = el.parentElement;
            while (box && !(box.scrollHeight > box.clientHeight && /(auto|scroll)/.test(getComputedStyle(box).overflowY))) box = box.parentElement;
            if (box) box.scrollBy({ top: el.getBoundingClientRect().top - box.getBoundingClientRect().top - offset, behavior: 'instant' });
            else scrollTo({ top: el.getBoundingClientRect().top + scrollY - offset, behavior: 'instant' });
          }, b ?? 80, { timeout });
        } else if (op === 'wait') await page.waitForTimeout(a);
        else throw new KitError(`unknown action ${op}`);
      } catch (err) {
        if (err instanceof KitError) throw err;
        throw new KitError(actionError(i, actions.length, action, err));
      }
      await page.waitForTimeout(250);
    }
    // the pointer stays where the last click left it, and its hover style would show in the
    // shot; move it away, unless the shot means to show a hover (a hover, then only waits)
    const last = actions.findLast(([op]) => op !== 'wait');
    if (last && last[0] !== 'hover') {
      await page.mouse.move(0, 0);
      await page.waitForTimeout(200);
    }
  }

  const shoot = (page, options = {}) => page.screenshot({ animations: 'disabled', ...options });

  /** Rings what the shot marks, to show where to click; a mark that finds nothing fails the shot. */
  async function drawMarks(page, marks) {
    for (const selector of [].concat(marks ?? [])) {
      const el = page.locator(selector).first();
      await el.waitFor({ state: 'visible', timeout: ACTION_TIMEOUT }).catch(() => {
        throw new KitError(markError(selector));
      });
      await el.evaluate(ringAround);
    }
  }

  /** The marked part, with pad around it, growing the window until it fits. */
  async function clip(page, { pad, width, height, maxh, block = 'start', panel = false }) {
    await page.evaluate(hideFloating);
    let r;
    let h;
    for (h of [height, ...[1600, 2600, 4000].filter((x) => x > height)]) {
      await page.setViewportSize({ width, height: h });
      await page.waitForTimeout(350);
      if (panel) {
        await page.evaluate(preparePanel);
        await page.waitForTimeout(250);
      }
      // measured again until it stays put: images and fonts can still move it
      for (let tries = 0, last = null; tries < 5; tries++) {
        r = await page.evaluate(markedRect, { pad, block, panel });
        if (r.error) throw new KitError(r.error);
        if (last && JSON.stringify(r) === last) break;
        last = JSON.stringify(r);
        await page.evaluate(settled);
        await page.waitForTimeout(150);
      }
      // a side panel reaches down to the window's bottom: it fits when nothing in it scrolls
      if ((panel ? r.fits !== false : r.b + pad <= h - 4) || h >= 4000) break;
    }
    const x = Math.max(r.x - pad, 0);
    const y = Math.max(r.y - pad, 0);
    const tall = Math.min(r.b + pad, h) - y;
    return shoot(page, { clip: { x, y, width: Math.min(r.r + pad, width) - x, height: maxh ? Math.min(tall, maxh) : tall } });
  }

  /** Opens an admin screen and waits until it's still. */
  async function openAdmin(page, path) {
    const response = await page.goto(backend + path, { waitUntil: 'load', timeout: 120_000 });
    if (new URL(page.url()).pathname.startsWith(answer.login)) throw new KitError(`${path} showed the sign-in page: the local admin's session ended. Run npm run shots again`);
    const status = response?.status() ?? 200;
    if (status >= 400) throw new KitError(`${path} answered ${status}${status === 404 ? ': there is no such admin screen' : ''}`);
    await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {});
    await page.evaluate(settled, { all: true });
    await page.waitForTimeout(400);
  }

  async function openTab(page, name) {
    const tabs = await page.evaluate(tabsOf);
    const i = tabs.findIndex((t) => t.label.toLowerCase() === String(name).trim().toLowerCase());
    if (i < 0) throw new KitError(`tab: no tab "${name}" on this screen${tabs.length ? `. Its tabs: ${tabs.map((t) => t.label).join(', ')}` : ' (it has no tabs)'}`);
    await page.locator('[role=tab]').nth(i).click({ timeout: ACTION_TIMEOUT });
    await page.waitForTimeout(400);
  }

  /** Opens a side panel by its title and returns its key, or null when there's no such panel. */
  async function openSidePanel(page, name) {
    const panels = await page.evaluate(sidePanelsOf);
    const wanted = String(name).trim().toLowerCase();
    const panel = panels.find((p) => p.title.toLowerCase() === wanted || p.key === wanted);
    if (!panel) return null;
    if (!panel.open) await page.locator(`[data-side-panel-toggle="${panel.key}"]`).first().click({ timeout: ACTION_TIMEOUT });
    await page.locator(`[data-side-panel="${panel.key}"]`).waitFor({ state: 'visible', timeout: ACTION_TIMEOUT });
    await page.waitForTimeout(600);
    return panel.key;
  }

  /** Waits for the website's preview inside the admin's Preview panel. */
  async function previewShown(page) {
    await page.waitForLoadState('networkidle', { timeout: 30_000 }).catch(() => {});
    const frame = page.frames().find((f) => f.url().startsWith(frontend));
    if (!frame) throw new KitError("panel: the Preview panel didn't show the website's preview. Is the local copy's frontend running? (npm run site)");
    await frame.waitForLoadState('load').catch(() => {});
    await frame.evaluate(settled).catch(() => {});
    await page.waitForTimeout(1500);
  }

  /** A page of the website (or its preview), already open in `page`. */
  async function siteShot(page, shot, { width, height, pad }) {
    // The first page can keep the dev server busy compiling its modules; once they're compiled,
    // the same page loads in seconds: load it again rather than wait on a cold cache.
    const idle = await page.waitForLoadState('networkidle', { timeout: 60_000 }).then(() => true, () => false);
    if (!idle) await page.reload({ waitUntil: 'networkidle', timeout: 120_000 });
    await page.evaluate(loadWholePage);
    await page.evaluate(settled);
    await page.waitForTimeout(800);
    if (shot.wait) await page.waitForSelector(shot.wait, { timeout: 60_000 });
    await act(page, shot.actions);
    await findSelector(page, shot.selector);
    await drawMarks(page, shot.mark);
    if (!shot.selector) return shoot(page);
    const el = page.locator(shot.selector).first();
    await el.evaluate(mark);
    // a part of the page: the site's fixed header and floating bars would cover it
    if (shot.grow) return clip(page, { pad, width, height, maxh: shot.maxh, block: shot.block });
    await page.evaluate(hideFloating);
    // with room around it when it fits in the window, as tall as it is when it doesn't
    const r = await el.evaluate((node, p) => {
      node.scrollIntoView({ block: 'start', behavior: 'instant' });
      scrollBy({ top: -p, behavior: 'instant' });
      const b = node.getBoundingClientRect();
      return { x: b.left, y: b.top, r: b.right, b: b.bottom };
    }, pad);
    await page.waitForTimeout(500);
    if (r.b - r.y + 2 * pad > height) return el.screenshot({ animations: 'disabled' });
    const x = Math.max(r.x - pad, 0);
    const y = Math.max(r.y - pad, 0);
    return shoot(page, { clip: { x, y, width: Math.min(r.r + pad, width) - x, height: Math.min(r.b + pad, height) - y } });
  }

  async function take(shot, target) {
    if (target?.error) throw new KitError(target.error);
    const width = shot.width ?? 1280;
    const height = shot.height ?? 820;
    if (kindOf(shot) === 'site') {
      const pad = shot.pad ?? 12;
      let page;
      if (shot.preview !== undefined) {
        // as the admin makes a preview: it checks the editor's form, then sends the browser to
        // the website's preview of it
        page = await admin.newPage();
        await page.setViewportSize({ width, height });
        await openAdmin(page, target.url);
        const check = await page.evaluate(postPreview, target.preview);
        if (check.error) throw new KitError(`preview: ${check.error}`);
        if (!check.is_valid) throw new KitError("preview: Wagtail won't preview this page because its form has errors. Open it in the local admin to see them.");
        await page.goto(`${backend}${target.preview}?mode=${encodeURIComponent(target.mode ?? '')}`, { waitUntil: 'load', timeout: 120_000 });
        if (new URL(page.url()).origin !== frontend) throw new KitError(`preview: Wagtail showed ${new URL(page.url()).pathname} instead of the website's preview`);
      } else {
        page = await visitor.newPage();
        await page.setViewportSize({ width, height });
        await page.goto(frontend + (shot.path ?? '/'), { waitUntil: 'load', timeout: 120_000 });
      }
      const image = await siteShot(page, shot, { width, height, pad });
      await page.close();
      return image;
    }

    if (shot.signedOut) {
      const page = await (await signedOutContext()).newPage();
      await page.setViewportSize({ width, height });
      await page.goto(backend + (shot.path ?? answer.login), { waitUntil: 'load', timeout: 120_000 });
      await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {});
      await page.evaluate(settled);
      if (shot.wait) await page.waitForSelector(shot.wait, { timeout: 60_000 });
      await act(page, shot.actions);
      await findSelector(page, shot.selector);
      await drawMarks(page, shot.mark);
      const image = shot.selector ? await page.locator(shot.selector).first().screenshot({ animations: 'disabled' }) : await shoot(page);
      await page.close();
      return image;
    }

    const page = await admin.newPage();
    await page.setViewportSize({ width, height });
    await openAdmin(page, target?.url ?? shot.path ?? answer.admin);
    if (shot.tab) await openTab(page, shot.tab);
    const side = shot.panel ? await openSidePanel(page, shot.panel) : null;
    if (shot.wait) await page.waitForSelector(shot.wait, { timeout: 60_000 });
    await act(page, shot.actions);
    if (side === 'preview') await previewShown(page);
    await findSelector(page, shot.selector);
    await page.evaluate(settled);
    await drawMarks(page, shot.mark);

    let part = null;
    if (shot.fields) part = { fields: shot.fields };
    else if (shot.field) part = { fields: [shot.field, shot.field] };
    else if (shot.row) part = { row: [shot.row[0], shot.row[1] ?? 0] };
    else if (shot.panel && !side) part = { section: shot.panel };
    let image;
    if (part) {
      let found = await page.evaluate(markPart, part);
      if (found.tab) {
        await page.locator(`[id="${found.tab}"]`).click({ timeout: ACTION_TIMEOUT });
        await page.waitForTimeout(400);
        found = await page.evaluate(markPart, part);
      }
      if (found.error) {
        const panels = shot.panel ? (await page.evaluate(sidePanelsOf)).map((p) => p.title) : [];
        throw new KitError(`${found.error}${panels.length ? `. Its side panels: ${panels.join(', ')}` : ''}`);
      }
      image = await clip(page, { pad: shot.pad ?? 12, width, height, maxh: shot.maxh, block: shot.block });
    } else if (side) {
      await page.locator(`[data-side-panel="${side}"]`).evaluate(mark);
      image = await clip(page, { pad: shot.pad ?? 0, width, height, maxh: shot.maxh, panel: true });
    } else if (shot.selector) {
      await page.locator(shot.selector).first().evaluate(mark);
      if (shot.grow) image = await clip(page, { pad: shot.pad ?? 12, width, height, maxh: shot.maxh, block: shot.block });
      else {
        await page.evaluate(hideFloating);
        image = await page.locator(shot.selector).first().screenshot({ animations: 'disabled' });
      }
    } else image = await shoot(page);
    await page.close();
    return image;
  }

  const record = existsSync(RECORD) ? JSON.parse(readFileSync(RECORD, 'utf8')) : {};
  let failed = 0;
  for (const { group, shot } of shots) {
    previewing = usesPreview(shot);
    try {
      const png = await take(shot, targets.get(shot.name));
      const file = join(SCREENS, `${shot.name}.webp`);
      mkdirSync(dirname(file), { recursive: true });
      const meta = await sharp(png).metadata();
      let image = sharp(png);
      // maxh for every kind of shot: parts are clipped to it already
      const maxPx = shot.maxh ? Math.round(shot.maxh * common.deviceScaleFactor) : 0;
      if (maxPx && meta.height > maxPx) image = image.extract({ left: 0, top: 0, width: meta.width, height: maxPx });
      if (meta.width > MAX_WIDTH) image = image.resize({ width: MAX_WIDTH });
      await image.webp({ quality: 90 }).toFile(file);
      record[shot.name] = { wagtail: site.wagtail, siteCommit: site.commit };
      console.log(`ok   ${group}: ${shot.name}`);
    } catch (err) {
      failed++;
      console.log(`FAIL ${group}: ${shot.name}: ${err.message.split('\n')[0]}`);
    }
  }
  previewing = false;
  await browser.close();
  mkdirSync(SCREENS, { recursive: true });
  // a renamed or removed shot leaves its entry behind: drop entries without an image, and list
  // the images no shot list names any more
  for (const name of Object.keys(record)) if (!existsSync(join(SCREENS, `${name}.webp`))) delete record[name];
  const listed = new Set((await loadShots()).map(({ shot }) => shot.name));
  const unlisted = imagesIn(SCREENS).filter((name) => !listed.has(name));
  const sorted = Object.fromEntries(Object.keys(record).sort().map((k) => [k, record[k]]));
  writeFileSync(RECORD, `${JSON.stringify(sorted, null, 2)}\n`);

  if (writes.size) {
    const list = [...writes].map(([label, n]) => `${label}${n > 1 ? ` (${n})` : ''}`).join(', ');
    console.log(`\nBlocked ${[...writes.values()].reduce((a, b) => a + b, 0)} requests that would have changed something: ${list}`);
    if ([...writes.keys()].some((label) => ROUTINE.test(label))) console.log("(Wagtail's editor reports every few seconds who is editing; those reports are blocked too.)");
  }
  if (outside.size) {
    const hosts = [...outside.keys()].sort().map((host) => (ownHosts.has(host.split(':')[0]) ? `${host} (the website's own)` : host));
    console.log(`Blocked ${[...outside.values()].reduce((a, b) => a + b, 0)} requests to outside this machine: ${hosts.join(', ')}`);
  }
  if (unlisted.length) {
    console.log(`\nNo shot list names these images any more (renamed or removed?). Delete the ones no article uses:\n${unlisted.map((n) => `  ${relative(ROOT, SCREENS)}/${n}.webp`).join('\n')}`);
  }
  console.log(`\n${shots.length - failed} of ${shots.length} shots taken into ${relative(ROOT, SCREENS)}/. Look at each one before using it.`);
  return failed ? 1 : 0;
}
