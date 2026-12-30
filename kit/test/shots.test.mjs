import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { djangoScriptArgs, readKitJson } from '../lib/backend.mjs';
import { actionError, kindOf, loadShots, markError, shotProblem, targetOf, usesPreview, writeLabel } from '../commands/shots.mjs';
import { hideFloating, markedRect, markPart, ringAround, sidePanelsOf, tabsOf } from '../lib/shots-browser.mjs';

test('a failed action names its step and says what to check', () => {
  const action = ['click', 'text=Enter'];
  const timeout = new Error('locator.click: Timeout 10000ms exceeded.\nCall log:\n  - waiting for locator');
  assert.equal(
    actionError(2, 4, action, timeout),
    'action 3 of 4, ["click","text=Enter"]: nothing on the page matched "text=Enter" within 10 s, or it stayed hidden or covered. Check the selector on the page, or add a wait step before it',
  );
  const other = new Error('locator.selectOption: Error: Element is not a <select> element\nCall log: …');
  assert.equal(actionError(0, 1, ['select', 'div', 'a'], other), 'action 1 of 1, ["select","div","a"]: locator.selectOption: Error: Element is not a <select> element');
});

test('a mark that finds nothing says what to check', () => {
  assert.equal(
    markError('role=tab[name="Works grid"]'),
    'mark: nothing on the page matched "role=tab[name=\\"Works grid\\"]" within 10 s, or it stayed hidden. Check the selector on the page, or open what holds it with actions first (a menu, a tab, a collapsed section)',
  );
});

test('shots that can be taken pass as written', () => {
  const good = [
    { name: 'a' },
    { name: 'a', path: '/admin/images/' },
    { name: 'a', page: '/', fields: ['hero_heading', 'hero_image'] },
    { name: 'a', page: 6, field: 'title', pad: 0 },
    { name: 'a', page: '6', panel: 'Status' },
    { name: 'a', pageType: 'pages.ArticlePage', tab: 'Promote', height: 1000 },
    { name: 'a', add: 'pages.ArticlePage' },
    { name: 'a', add: ['pages.ArticlePage', '/journal/'], field: 'date' },
    { name: 'a', snippet: ['pages.Person', 'first'], row: ['links', 1] },
    { name: 'a', snippet: 'pages.Person' },
    { name: 'a', setting: 'site_settings.FooterSettings', panel: 'Social profiles' },
    { name: 'a', list: 'pages' },
    { name: 'a', list: ['pages', '/journal/'] },
    { name: 'a', list: ['forms', '/contact/'], selector: 'main', grow: true, block: 'center' },
    { name: 'a', list: 'pages.Person' },
    { name: 'a', signedOut: true },
    { name: 'a', signedOut: true, path: '/admin/password_reset/', selector: 'form' },
    { name: 'a', kind: 'site', path: '/about/', selector: 'header', actions: [['click', 'text=Menu']], wait: 'nav' },
    { name: 'a', preview: '/about/' },
    { name: 'a', kind: 'site', preview: 6, maxh: 600 },
    { name: 'a', page: '/', tab: 'Works grid', mark: 'role=tab[name="Works grid"]' },
    { name: 'a', list: ['pages', '/'], mark: ['role=button[name="Add child page"]', 'text=Home'] },
    { name: 'a', kind: 'site', path: '/', mark: '#works-button' },
    { name: 'a', signedOut: true, mark: 'text=Forgotten password?' },
  ];
  for (const shot of good) assert.equal(shotProblem(shot), null, JSON.stringify(shot));
});

test("shots that can't be taken say why", () => {
  const cases = [
    [{ name: 'a', kind: 'page' }, /kind is "admin" or "site"/],
    [{ name: 'a', entry: ['projects', 'x'] }, /don't take entry \(instead of entry, use page, pageType or snippet\)/],
    [{ name: 'a', kind: 'site', path: '/', signedIn: true }, /site shots don't take signedIn \(instead of signedIn, use preview/],
    [{ name: 'a', kind: 'site', path: '/', fields: ['a', 'b'] }, /site shots don't take fields/],
    [{ name: 'a', path: 'admin/images/' }, /path starts with \//],
    [{ name: 'a', kind: 'site', path: '/', preview: '/' }, /path or a preview, not both/],
    [{ name: 'a', preview: 'about' }, /preview is a page's address/],
    [{ name: 'a', page: '/', pageType: 'pages.HomePage' }, /one of path, page, .*not page and pageType/],
    [{ name: 'a', page: '/', field: 'title', panel: 'Status' }, /capture one thing: field or panel/],
    [{ name: 'a', signedOut: true, page: '/' }, /signedOut shots take a path/],
    [{ name: 'a', page: 'about' }, /page is a page's address/],
    [{ name: 'a', pageType: 'ArticlePage' }, /app\.Model/],
    [{ name: 'a', add: ['pages.ArticlePage', 'journal'] }, /add is a page type/],
    [{ name: 'a', snippet: ['Person', 1] }, /snippet is \["app\.Model"/],
    [{ name: 'a', setting: 'FooterSettings' }, /setting is written app\.Model/],
    [{ name: 'a', list: 'people' }, /list is "pages", "images"/],
    [{ name: 'a', list: ['images', '/x/'] }, /takes a page only for "pages" and "forms"/],
    [{ name: 'a', fields: ['a', 'b'] }, /fields need an editor/],
    [{ name: 'a', list: 'images', tab: 'Promote' }, /tab need an editor/],
    [{ name: 'a', page: '/', fields: ['title'] }, /fields is \[first, last\]/],
    [{ name: 'a', page: '/', row: ['body', -1] }, /row is \[field name, n\]/],
    [{ name: 'a', mark: '' }, /mark is a selector, or a list of selectors/],
    [{ name: 'a', mark: [] }, /mark is a selector, or a list of selectors/],
    [{ name: 'a', kind: 'site', path: '/', mark: ['#menu', 3] }, /mark is a selector, or a list of selectors/],
  ];
  for (const [shot, why] of cases) assert.match(shotProblem(shot) ?? 'no problem', why, JSON.stringify(shot));
});

test('a shot goes to the admin screen its keys name', () => {
  assert.equal(targetOf({ name: 'a' }), null);
  assert.equal(targetOf({ name: 'a', path: '/admin/images/' }), null);
  assert.equal(targetOf({ name: 'a', kind: 'site', path: '/' }), null);
  assert.deepEqual(targetOf({ name: 'a', page: '/about/' }), { page: '/about/' });
  assert.deepEqual(targetOf({ name: 'a', pageType: 'pages.ArticlePage' }), { pageType: 'pages.ArticlePage' });
  assert.deepEqual(targetOf({ name: 'a', add: 'pages.ArticlePage' }), { add: 'pages.ArticlePage', parent: null });
  assert.deepEqual(targetOf({ name: 'a', add: ['pages.ArticlePage', '/journal/'] }), { add: 'pages.ArticlePage', parent: '/journal/' });
  assert.deepEqual(targetOf({ name: 'a', snippet: 'pages.Person' }), { snippet: 'pages.Person', id: 'first' });
  assert.deepEqual(targetOf({ name: 'a', snippet: ['pages.Person', 3] }), { snippet: 'pages.Person', id: 3 });
  assert.deepEqual(targetOf({ name: 'a', setting: 'site_settings.FooterSettings' }), { setting: 'site_settings.FooterSettings' });
  assert.deepEqual(targetOf({ name: 'a', list: 'images' }), { list: 'images', at: null });
  assert.deepEqual(targetOf({ name: 'a', list: ['forms', '/contact/'] }), { list: 'forms', at: '/contact/' });
  assert.deepEqual(targetOf({ name: 'a', preview: '/about/' }), { preview: '/about/' });
});

test('preview shots are site shots, and the only ones the preview check is let through for', () => {
  assert.equal(kindOf({ name: 'a', preview: '/' }), 'site');
  assert.equal(kindOf({ name: 'a', page: '/' }), 'admin');
  assert.equal(kindOf({ name: 'a', kind: 'site', path: '/' }), 'site');
  assert.ok(usesPreview({ name: 'a', preview: '/' }));
  assert.ok(usesPreview({ name: 'a', page: '/', panel: 'Preview' }));
  assert.ok(!usesPreview({ name: 'a', page: '/', panel: 'Status' }));
  assert.ok(!usesPreview({ name: 'a', kind: 'site', path: '/' }));
  assert.equal(writeLabel('POST', 'http://127.0.0.1:4341/admin/pages/12/edit/?next=1'), 'POST /admin/pages/<id>/edit/');
  assert.equal(writeLabel('PATCH', 'http://127.0.0.1:4341/admin/dismissibles/'), 'PATCH /admin/dismissibles/');
});

test('shot lists are read by group, and by group:prefix', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kit-shots-'));
  try {
    writeFileSync(join(dir, 'start.mjs'), "export default [{ name: 'start/dashboard' }, { name: 'start/admin-sidebar', selector: '.sidebar' }];\n");
    writeFileSync(join(dir, 'pages.mjs'), "export default [{ name: 'pages/admin-home', page: '/' }];\n");
    assert.deepEqual((await loadShots([], dir)).map(({ group, shot }) => `${group} ${shot.name}`), ['pages pages/admin-home', 'start start/dashboard', 'start start/admin-sidebar']);
    assert.deepEqual((await loadShots(['start:admin-'], dir)).map(({ shot }) => shot.name), ['start/admin-sidebar']);
    await assert.rejects(loadShots(['nope'], dir), /No shot list shots\/nope\.mjs/);
    writeFileSync(join(dir, 'twice.mjs'), "export default [{ name: 'pages/admin-home' }];\n");
    await assert.rejects(loadShots([], dir), /Two shots are named pages\/admin-home/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// The parts of the Wagtail 7.4 editor the page scripts find, in the admin's own markup (trimmed).
const EDITOR = `<!doctype html><html><body><main><form data-edit-form>
<div role="tablist">
  <a id="tab-label-content" role="tab" aria-controls="tab-content">Content <div hidden>0</div></a>
  <a id="tab-label-promote" role="tab" aria-controls="tab-promote">Promote</a>
</div>
<section id="tab-content" role="tabpanel"><div class="w-form-width">
  <section class="w-panel title" id="panel-title">
    <div class="w-panel__header"><h2><label><span data-panel-heading-text>Title</span></label></h2></div>
    <div class="w-panel__content"><div data-field-wrapper id="title-wrapper"><div data-field data-contentpath="title"><input name="title" value="Home"></div></div></div>
  </section>
  <section class="w-panel" id="panel-hero">
    <div class="w-panel__header"><h2><span data-panel-heading-text>Hero</span></h2></div>
    <div class="w-panel__content">
      <div class="w-panel__wrapper" id="heading-box"><label>Hero heading</label><div data-field-wrapper><div data-field data-contentpath="hero_heading"><input></div></div></div>
      <div class="w-panel__wrapper" id="text-box"><label>Hero text</label><div data-field-wrapper><div data-field data-contentpath="hero_text"><textarea></textarea></div></div></div>
    </div>
  </section>
  <section class="w-panel" id="panel-body">
    <div class="w-panel__header"><h2><span data-panel-heading-text>Body</span></h2></div>
    <div class="w-panel__content"><div data-field-wrapper><div data-field data-contentpath="body"><div data-streamfield-stream-container>
      <div data-streamfield-child data-contentpath="b1"><section class="w-panel" id="block-1"><div class="w-panel__header"><h2><span data-panel-heading-text>Our studio</span></h2></div>
        <div data-contentpath="title"><div data-field-wrapper><div data-field><input></div></div></div></section></div>
      <div data-streamfield-child data-contentpath="b2"><section class="w-panel" id="block-2"><p>Paragraph</p></section></div>
    </div></div></div></div>
  </section>
  <section class="w-panel" id="panel-fields">
    <div class="w-panel__header"><h2><span data-panel-heading-text>Form fields</span></h2></div>
    <div class="w-panel__content"><div id="id_form_fields-FORMS">
      <div data-inline-panel-child id="row-0"><section class="w-panel" id="row-0-panel"><div data-field-wrapper><div data-field data-contentpath="label"><input></div></div></section></div>
      <div data-inline-panel-child id="row-1" class="deleted" style="display: none"><section class="w-panel"></section></div>
      <div data-inline-panel-child id="row-2"><section class="w-panel" id="row-2-panel"><p>Email</p></section></div>
    </div></div>
  </section>
</div></section>
<section id="tab-promote" role="tabpanel" hidden><div class="w-form-width">
  <section class="w-panel" id="panel-search">
    <div class="w-panel__header"><h2><span data-panel-heading-text>For search engines</span></h2></div>
    <div class="w-panel__content"><div class="w-panel__wrapper" id="seo-box"><label>Title tag</label><div data-field-wrapper><div data-field data-contentpath="seo_title"><input></div></div></div>
      <div class="w-panel__wrapper"><label>Meta description</label><div data-field-wrapper><div data-field data-contentpath="search_description"><textarea></textarea></div></div></div></div>
  </section>
</div></section>
</form></main>
<aside data-form-side><div data-side-panel="status" hidden><h2>Status</h2><p>Live</p></div><div data-side-panel="preview" hidden><h2>Preview</h2></div></aside>
</body></html>`;

async function chromium() {
  try {
    const { chromium: browserType } = await import('playwright');
    return await browserType.launch({ headless: true });
  } catch {
    return null;
  }
}
const browser = await chromium();

test('the page scripts find fields, rows, sections, tabs and side panels in the editor', { skip: !browser && "no Playwright Chromium here (npx playwright install chromium)" }, async () => {
  const page = await browser.newPage();
  try {
    await page.setContent(EDITOR);
    const marked = () => page.evaluate(() => [...document.querySelectorAll('[data-kit-target]')].map((el) => el.id || el.className));
    // a field and its label: the whole section when it holds only that field, else the field's own box
    assert.deepEqual(await page.evaluate(markPart, { fields: ['title', 'title'] }), { tab: null });
    assert.deepEqual(await marked(), ['panel-title']);
    await page.evaluate(markPart, { fields: ['hero_heading', 'hero_text'] });
    assert.deepEqual(await marked(), ['heading-box', 'text-box']);
    // the model's own field, not a block's or a row's field with the same name
    await page.evaluate(markPart, { fields: ['title', 'title'] });
    assert.deepEqual(await marked(), ['panel-title']);
    // a field on a tab that isn't showing: the tab to open
    assert.deepEqual(await page.evaluate(markPart, { fields: ['seo_title', 'seo_title'] }), { tab: 'tab-label-promote' });
    assert.deepEqual(await marked(), ['seo-box']);
    assert.match((await page.evaluate(markPart, { fields: ['nope', 'title'] })).error, /no field "nope"\. Its fields: title, hero_heading, hero_text, body, seo_title, search_description/);
    // rows: StreamField blocks, and inline panel rows without the deleted ones
    await page.evaluate(markPart, { row: ['body', 1] });
    assert.deepEqual(await marked(), ['block-2']);
    await page.evaluate(markPart, { row: ['form_fields', 1] });
    assert.deepEqual(await marked(), ['row-2-panel']);
    assert.match((await page.evaluate(markPart, { row: ['form_fields', 2] })).error, /has 2 rows, so there is no row 2/);
    assert.match((await page.evaluate(markPart, { row: ['title', 0] })).error, /neither an inline panel nor a StreamField/);
    // sections by heading, whatever the case
    await page.evaluate(markPart, { section: 'hero' });
    assert.deepEqual(await marked(), ['panel-hero']);
    assert.match((await page.evaluate(markPart, { section: 'Nope' })).error, /no side panel or section "Nope".*Its sections: Title, Hero, Body, Form fields, For search engines/);
    assert.deepEqual(await page.evaluate(tabsOf), [{ id: 'tab-label-content', label: 'Content' }, { id: 'tab-label-promote', label: 'Promote' }]);
    assert.deepEqual(await page.evaluate(sidePanelsOf), [{ key: 'status', title: 'Status', open: false }, { key: 'preview', title: 'Preview', open: false }]);
    // the rectangle around what's marked
    await page.evaluate(markPart, { fields: ['hero_heading', 'hero_text'] });
    const r = await page.evaluate(markedRect, { pad: 12 });
    assert.ok(r.b > r.y && r.r > r.x, JSON.stringify(r));
  } finally {
    await page.close();
  }
});

test('a mark rings its element over the page, follows it, and hides with it', { skip: !browser && "no Playwright Chromium here (npx playwright install chromium)" }, async () => {
  const page = await browser.newPage({ viewport: { width: 800, height: 400 } });
  try {
    await page.setContent(`<!doctype html><html><body style="margin: 0">
      <nav id="sidebar" style="position: fixed; left: 0; top: 0; width: 120px; height: 100%"><a id="side-item" style="display: block; height: 40px">Settings</a></nav>
      <main style="margin-left: 120px; height: 2000px"><div style="height: 100px"></div>
        <a id="tab" role="tab" style="display: inline-block; margin-left: 50px; width: 100px; height: 30px">Works grid</a></main>
    </body></html>`);
    const box = (sel) => page.evaluate((s) => {
      const r = document.querySelector(s).getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    }, sel);
    const before = await box('#tab');
    assert.equal(await page.locator('#tab').evaluate(ringAround), 1);
    assert.equal(await page.locator('#side-item').evaluate(ringAround), 2);
    // nothing on the page moved; the ring sits 4 px out from the element, 3 px wide
    assert.deepEqual(await box('#tab'), before);
    const ring = '[data-kit-mark-layer] > div:nth-child(1)';
    assert.deepEqual(await box(ring), { left: before.left - 7, top: before.top - 7, right: before.right + 7, bottom: before.bottom + 7 });
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('[data-kit-mark-layer]')).pointerEvents), 'none');
    // a ring at the window's edge is kept inside it
    assert.equal((await box('[data-kit-mark-layer] > div:nth-child(2)')).left, 1);
    // it follows its element when the page scrolls
    await page.evaluate(() => scrollTo({ top: 60, behavior: 'instant' }));
    await page.waitForTimeout(100);
    assert.equal((await box(ring)).top, before.top - 60 - 7);
    // hiding the floating parts keeps the rings, but a ring hides with its element
    await page.locator('#tab').evaluate((el) => el.setAttribute('data-kit-target', ''));
    await page.evaluate(hideFloating);
    await page.waitForTimeout(100);
    const shown = (n) => page.evaluate((i) => getComputedStyle(document.querySelector(`[data-kit-mark-layer] > div:nth-child(${i})`)).display !== 'none', n);
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('[data-kit-mark-layer]')).visibility), 'visible');
    assert.equal(await shown(1), true);
    assert.equal(await shown(2), false, 'the hidden sidebar\'s item has no ring');
  } finally {
    await page.close();
  }
});

test.after(() => browser?.close());

// Runs shots.py against a real backend when one is named, e.g.
//   KIT_TEST_BACKEND=.local-site/site/backend npm test
// It needs the starter's demo content and the local admin (npm run site).
const backend = process.env.KIT_TEST_BACKEND;
test("shots.py finds the starter's admin screens", { skip: !backend && 'set KIT_TEST_BACKEND to a backend folder with its .venv' }, () => {
  const python = join(backend, '.venv', 'bin', 'python');
  assert.ok(existsSync(python), `no ${python}`);
  const { email } = JSON.parse(readFileSync(join(backend, '..', '..', 'login.json'), 'utf8'));
  const targets = [
    { page: '/' },
    { page: '/about/' },
    { pageType: 'pages.ArticlePage' },
    { add: 'pages.ArticlePage', parent: null },
    { add: 'pages.HomePage', parent: null },
    { snippet: 'pages.Person', id: 'first' },
    { setting: 'site_settings.FooterSettings' },
    { list: 'images', at: null },
    { list: 'forms', at: '/contact/' },
    { list: 'forms', at: '/about/' },
    { list: 'pages', at: '/journal/' },
    { list: 'pages.Person', at: null },
    { preview: '/about/' },
    { page: '/nowhere/' },
  ];
  const script = new URL('../lib/shots.py', import.meta.url).pathname;
  const run = spawnSync(python, djangoScriptArgs(script, [JSON.stringify({ user: email, targets })]), { cwd: backend, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: process.env.HOME, WORK_ENV: 'local' } });
  assert.equal(run.status, 0, run.stderr);
  const found = readKitJson(run.stdout);
  assert.equal(found.admin, '/admin/');
  assert.equal(found.login, '/admin/login/');
  assert.equal(found.signIn, email);
  const [home, about, article, add, addHome, person, footer, images, submissions, notForm, journal, people, preview, nowhere] = found.targets;
  assert.match(home.url, /^\/admin\/pages\/\d+\/edit\/$/);
  assert.notEqual(home.url, about.url);
  assert.match(article.url, /^\/admin\/pages\/\d+\/edit\/$/);
  assert.match(add.url, /^\/admin\/pages\/add\/pages\/articlepage\/\d+\/$/);
  assert.match(addHome.error, /no page can take a new home page/);
  assert.match(person.url, /^\/admin\/snippets\/pages\/person\/edit\/\d+\/$/);
  assert.equal(footer.url, '/admin/settings/site_settings/footersettings/');
  assert.equal(images.url, '/admin/images/');
  assert.match(submissions.url, /^\/admin\/forms\/submissions\/\d+\/$/);
  assert.match(notForm.error, /is not a form page/);
  assert.match(journal.url, /^\/admin\/pages\/\d+\/$/);
  assert.equal(people.url, '/admin/snippets/pages/person/');
  assert.equal(preview.url, about.url);
  assert.equal(preview.preview, about.url.replace(/edit\/$/, 'edit/preview/'));
  assert.match(nowhere.error, /no page at "\/nowhere\/"/);
});
