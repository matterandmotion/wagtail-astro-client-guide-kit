import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { parsePage, privacyProblems, resolveLink } from '../lib/built-site.mjs';
import { applies, checkCoverage, compareVersions, fieldsNotShown, pageTypeTabs, requiredItems, screenId, SITE_LISTS, syncCoverage, unverifiedVersions, usesFieldKind } from '../lib/coverage.mjs';
import { hasChange, loadChecklist } from '../commands/coverage.mjs';
import { hiddenTabHint } from '../commands/check.mjs';

// kit/checklist/wagtail-admin.json is written separately; check it once it's there
const CHECKLIST = new URL('../checklist/wagtail-admin.json', import.meta.url);

const field = (name, extra = {}) => ({ name, label: name, kind: 'text', required: false, ...extra });
const model = {
  pageTypes: {
    'pages.HomePage': {
      label: 'Home page', form: false,
      tabs: [
        { heading: 'Content', fields: [field('title'), field('hero', { kind: 'image' })] },
        { heading: 'Promote', fields: [field('slug', { kind: 'slug' })] },
      ],
    },
    'pages.FormPage': {
      label: 'Form page', form: true,
      tabs: [
        { heading: 'Content', fields: [field('title'), field('form_fields', { kind: 'rows', fields: [field('choices', { kind: 'textarea' })] })] },
        { heading: 'Promote', fields: [field('slug', { kind: 'slug' })] },
      ],
    },
  },
  snippets: { 'pages.Person': { label: 'Person', labelPlural: 'People', tabs: [{ heading: null, fields: [field('name')] }] } },
  settings: { 'site_settings.FooterSettings': { label: 'Footer', tabs: [{ heading: null, fields: [field('text', { kind: 'richText' })] }] } },
  blockTypes: { heading: { label: 'Heading', kind: 'struct', fields: [field('level', { kind: 'choice' })] } },
};
const profile = {
  wagtail: '7.4.5', starter: '0.2.2', siteCommit: 'abc', languages: null, staging: true, redirects: 0,
  features: { forms: true, redirects: true, searchPromotions: false, workflows: true, comments: false, documents: true },
  richTextFeatures: ['bold', 'document-link'],
  starterScreens: ['Deployments', 'Site status', 'Footer', 'Form submissions to review'],
};
const site = { model, profile };

test('compares versions', () => {
  assert.equal(compareVersions('7.4.5', '7.4.4'), 1);
  assert.equal(compareVersions('7.10.0', '7.9.0'), 1);
  assert.equal(compareVersions('7.4', '7.4.0'), 0);
  assert.equal(compareVersions('7.4rc1', '7.4'), 0);
  assert.equal(compareVersions('1.5.0-beta.1', '1.5.0'), 0);
});

test('checklist conditions follow the site', () => {
  assert.equal(applies({ appliesIf: { multilingual: false } }, site), true);
  assert.equal(applies({ appliesIf: { multilingual: true } }, { model, profile: { ...profile, languages: { default: 'en', all: ['en', 'bn'] } } }), true);
  assert.equal(applies({ appliesIf: { feature: 'workflows' } }, site), true);
  assert.equal(applies({ appliesIf: { feature: 'comments' } }, site), false);
  assert.throws(() => applies({ id: 'x', appliesIf: { feature: 'nonsense' } }, site), /unknown feature "nonsense"/);
  for (const [what, expected] of Object.entries({ snippets: true, settings: true, formPages: true, blockTypes: true, redirects: false, documents: true })) {
    assert.equal(applies({ appliesIf: { has: what } }, site), expected, `has: ${what}`);
  }
  assert.equal(applies({ appliesIf: { has: 'documents' } }, { model, profile: { ...profile, richTextFeatures: ['bold'] } }), false, 'nothing links to documents');
  assert.throws(() => applies({ id: 'x', appliesIf: { has: 'menus' } }, site), /unknown "has": menus/);
  assert.equal(applies({ appliesIf: { fieldKind: 'textarea' } }, site), true, 'kinds inside rows count');
  assert.equal(applies({ appliesIf: { fieldKind: 'choice' } }, site), true, 'kinds inside blocks count');
  assert.equal(applies({ appliesIf: { fieldKind: 'tags' } }, site), false);
  assert.equal(applies({ appliesIf: { starterScreen: 'Site status' } }, site), true);
  assert.equal(applies({ appliesIf: { starterScreen: 'Go-live checklist' } }, site), false);
  assert.equal(applies({ appliesIf: { staging: true } }, site), true);
  assert.equal(applies({ appliesIf: { staging: false } }, site), false);
  assert.equal(applies({ appliesIf: { staging: true, feature: 'comments' } }, site), false, 'every condition must hold');
  assert.equal(applies({ since: '7.5.0' }, site), false, 'newer than the site');
  assert.equal(applies({ since: '7.4.0' }, site), true);
  assert.equal(applies({ until: '7.4.0' }, site), false, 'gone in this version');
  assert.throws(() => applies({ id: 'x', appliesIf: { adminArea: 'menus' } }, site), /unknown appliesIf/);
});

test('kinds anywhere in the model', () => {
  assert.equal(usesFieldKind(model, 'image'), true);
  assert.equal(usesFieldKind(model, 'struct'), true, 'a block type itself');
  assert.equal(usesFieldKind(model, 'embed'), false);
});

test("required items: checklist items that apply, then the site's own parts", () => {
  const checklist = {
    items: [
      { id: 'workflows', title: 'W', appliesIf: { feature: 'workflows' } },
      { id: 'comments', title: 'C', appliesIf: { feature: 'comments' } },
      { id: 'deployments', title: 'D', area: 'Starter', appliesIf: { starterScreen: 'Deployments' } },
    ],
  };
  const items = requiredItems({ checklist, model, profile });
  assert.deepEqual(items.map((i) => i.id), [
    'workflows',
    'deployments',
    'page:pages.HomePage',
    'page:pages.FormPage',
    'snippet:pages.Person',
    'setting:site_settings.FooterSettings',
    'block:heading',
    // Deployments has a checklist item and Footer is a setting: neither becomes a screen item
    'screen:site-status',
    'screen:form-submissions-to-review',
  ]);
  assert.equal(items[0].area, 'Wagtail', 'the default area');
  assert.equal(items[1].area, 'Starter');
  assert.equal(screenId('Tracking & consent'), 'tracking-and-consent');
});

test("the editing screens list each documented page type's tabs, without hidden ones", () => {
  const withHidden = structuredClone(model);
  withHidden.pageTypes['pages.HomePage'].tabs.push({ heading: 'Settings', hidden: true, fields: [field('go_live_at', { kind: 'date' })] });
  const coverage = { items: { 'page:pages.FormPage': { status: 'not-applicable', reason: 'no forms here' } } };
  assert.deepEqual(pageTypeTabs(withHidden, coverage), [{ id: 'page:pages.HomePage', label: 'Home page', tabs: ['Content', 'Promote'] }]);
  assert.deepEqual(pageTypeTabs(withHidden, { items: {} }).map((p) => p.id), ['page:pages.HomePage', 'page:pages.FormPage']);
  assert.deepEqual(SITE_LISTS.pageTypeTabs(withHidden, coverage), ['Home page (page:pages.HomePage): Content, Promote']);
});

test('every guide must account for the editing screens at a glance', { skip: !existsSync(CHECKLIST) && 'no kit/checklist/wagtail-admin.json yet' }, () => {
  const checklist = loadChecklist();
  const item = checklist.items.find((i) => i.id === 'editing-screens');
  assert.ok(item, 'the checklist has an editing-screens item');
  assert.equal(item.area, 'Getting started');
  assert.equal(item.appliesIf, undefined, 'it applies to every site');
  // the smallest site there is still needs it: nothing switched on, no page types
  const names = ['forms', 'redirects', 'searchPromotions', 'workflows', 'comments', 'scheduledPublishing', 'locking', 'collections', 'documents', 'headless', 'seo'];
  const bare = { model: { pageTypes: {} }, profile: { wagtail: '7.4.5', features: Object.fromEntries(names.map((n) => [n, false])) } };
  const required = requiredItems({ checklist, ...bare });
  assert.ok(required.some((i) => i.id === 'editing-screens'));
  const { errors } = checkCoverage({ coverage: { items: {} }, required, resolve: () => null });
  assert.ok(errors.includes('editing-screens: not in coverage.json (npm run coverage adds it)'));
});

test('syncs and checks coverage', () => {
  const required = [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }, { id: 'c', title: 'C' }, { id: 'd', title: 'D' }];
  const { coverage, added, stale } = syncCoverage({ items: { a: { status: 'documented', where: '/start/#ok' }, old: { status: 'todo' } } }, required);
  assert.deepEqual(added, ['b', 'c', 'd']);
  assert.deepEqual(stale, ['old']);
  coverage.items.b = { status: 'not-applicable' };
  coverage.items.c = { status: 'documented', where: '/start/#gone' };
  const resolve = (href) => (href.endsWith('#ok') ? null : 'no heading or anchor');
  const { errors, warnings } = checkCoverage({ coverage, required, resolve });
  assert.ok(errors.some((e) => e.startsWith('b: not-applicable needs a "reason"')));
  assert.ok(errors.some((e) => e.startsWith('c: /start/#gone')));
  assert.ok(errors.some((e) => e.startsWith('d: still to do')));
  assert.ok(!errors.some((e) => e.startsWith('a:')));
  assert.ok(warnings.some((w) => w.startsWith('old:')));
});

test('fields of documented parts must be shown or excused', () => {
  const coverage = {
    items: { 'page:pages.HomePage': { status: 'documented' }, 'page:pages.FormPage': { status: 'not-applicable' }, 'block:heading': { status: 'documented' }, 'setting:site_settings.FooterSettings': { status: 'documented' } },
    fields: { 'page:pages.HomePage.hero': 'never shown on the site' },
  };
  assert.deepEqual(fieldsNotShown({ model, coverage, shown: new Set() }), ['page:pages.HomePage.title', 'page:pages.HomePage.slug', 'setting:site_settings.FooterSettings.text', 'block:heading.level']);
  const shown = new Set(['page:pages.HomePage.title', 'page:*.slug', 'setting:site_settings.FooterSettings.text', 'block:heading.level']);
  assert.deepEqual(fieldsNotShown({ model, coverage, shown }), [], 'a field every page type shares counts once shown for all of them');
  assert.deepEqual(fieldsNotShown({ model, coverage: { ...coverage, fields: { ...coverage.fields, 'page:*.slug': 'the Promote article covers it' } }, shown: new Set([...shown].filter((s) => s !== 'page:*.slug')) }), [], 'or once excused for all of them');
  assert.deepEqual(fieldsNotShown({ model, coverage, shown: new Set([...shown, 'page:*.hero'].filter((s) => s !== 'page:pages.HomePage.title')) }), ['page:pages.HomePage.title']);
});

test('says how to table the publishing dates, which sit in a tab Wagtail does not show', () => {
  const schedule = { heading: 'Settings', hidden: true, fields: [field('go_live_at', { kind: 'datetime', group: 'Set publishing schedule' }), field('expire_at', { kind: 'datetime', group: 'Set publishing schedule' })] };
  const withSchedule = structuredClone(model);
  for (const p of Object.values(withSchedule.pageTypes)) p.tabs.push(structuredClone(schedule));
  assert.equal(
    hiddenTabHint(withSchedule, ['page:pages.HomePage.title', 'page:pages.HomePage.go_live_at', 'page:pages.FormPage.go_live_at', 'page:pages.HomePage.expire_at']),
    '. go_live_at, expire_at are in the "Set publishing schedule" dialog, not a tab: <Fields pageType="*" tab="Settings" /> tables them for every page type',
  );
  assert.match(hiddenTabHint(withSchedule, ['page:pages.FormPage.expire_at']), /expire_at is in .* tables it for/);
  assert.equal(hiddenTabHint(withSchedule, ['page:pages.HomePage.title']), '', 'nothing to say for other fields');
  assert.equal(hiddenTabHint(model, ['page:pages.HomePage.title']), '');
});

test('a change in the checklist is on the site by Wagtail version, or by starter version', () => {
  assert.equal(hasChange({ version: '7.4.0' }, profile), true);
  assert.equal(hasChange({ version: '7.5.0' }, profile), false);
  assert.equal(hasChange({ starter: '0.2.0' }, profile), true);
  assert.equal(hasChange({ starter: '0.3.0' }, profile), false);
  assert.equal(hasChange({ starter: '0.1.0' }, { ...profile, starter: null }), false);
});

test("notes versions the kit's checklist wasn't checked against, by major and minor version", () => {
  const verified = { wagtail: ['7.4.5'], starter: ['0.2.2'], wagtailHeadlessSeo: ['0.1.0'] };
  assert.deepEqual(unverifiedVersions(verified, { ...profile, wagtail: '7.4.6', packages: { 'wagtail-headless-seo': '0.1.3' } }), [], 'patch releases are fine');
  assert.deepEqual(unverifiedVersions(verified, { ...profile, wagtail: '7.5.0', starter: '0.3.0', packages: { 'wagtail-headless-seo': '0.2.0' } }), [
    "the kit's checklist was checked against Wagtail 7.4.5; this site has 7.5.0",
    "the kit's checklist was checked against starter 0.2.2; this site has 0.3.0",
    "the kit's checklist was checked against wagtail-headless-seo 0.1.0; this site has 0.2.0",
  ]);
  assert.deepEqual(unverifiedVersions(verified, { ...profile, starter: null }), [], 'not a starter site: nothing to say');
  assert.ok(Array.isArray(loadChecklist().verified.wagtail), "the kit's own checklist says what it was checked against");
});

test('reads field tables, screenshots, anchors and text from a built page', () => {
  const html = `<html><body><main><h2 id="publish">Publish</h2><a href="/start/#publish">x</a>
    <table class="kit-fields" data-item="page:pages.HomePage"><tbody><tr data-field="title"><td>Title</td></tr></tbody></table>
    <table class="kit-fields" data-item="page:pages.HomePage" data-rows="gallery"><tr data-field="image"></tr></table>
    <img src="/a.webp" class="kit-screen" data-screen="home/page" alt="x"><div class="kit-screen-missing" role="img" data-screen="home/later"></div>
    <p>Write to office@client.de or jane@example.com. HEADLESS_BUILD_TOKEN=Zk3vQ9pLm2xR7tYw. FORMS_SIGNING_SECRET=replace-me. Open http://localhost:4381/admin</p>
    <script>const hidden = "secret@client.de";</script></main></body></html>`;
  const page = parsePage(html);
  assert.ok(page.ids.has('publish'));
  assert.deepEqual(page.tables.map((t) => [t.item, t.rows, t.fields]), [['page:pages.HomePage', null, ['title']], ['page:pages.HomePage', 'gallery', ['image']]]);
  assert.deepEqual(page.screens, [{ name: 'home/page', missing: false }, { name: 'home/later', missing: true }]);
  const pages = new Map([['/start/', page]]);
  assert.equal(resolveLink(pages, '/start/#publish'), null);
  assert.equal(resolveLink(pages, '/start#publish'), null);
  assert.match(resolveLink(pages, '/start/#nope'), /no heading/);
  assert.equal(resolveLink(pages, '/nowhere/'), 'no such page');
  assert.equal(resolveLink(pages, 'https://example.com/x'), null);
  assert.equal(resolveLink(pages, '#publish', '/start/'), null);
  const problems = privacyProblems(pages, []);
  assert.ok(problems.some((p) => p.includes('office@client.de')));
  assert.ok(!problems.some((p) => p.includes('jane@example.com')), 'example.com is always fine');
  assert.ok(!problems.some((p) => p.includes('secret@client.de')), 'script contents are not page text');
  assert.ok(problems.some((p) => p.includes('local address')));
  assert.ok(problems.some((p) => p.includes('HEADLESS_BUILD_TOKEN')), 'a secret setting with a value');
  assert.ok(!problems.some((p) => p.includes('FORMS_SIGNING_SECRET')), 'the example files\' placeholder is no secret');
  assert.ok(!privacyProblems(pages, ['office@client.de']).some((p) => p.includes('office@client.de')));
});

test("the kit's checklist is well formed", { skip: !existsSync(CHECKLIST) && 'no kit/checklist/wagtail-admin.json yet' }, () => {
  const list = JSON.parse(readFileSync(CHECKLIST, 'utf8'));
  const ids = new Set();
  const fullProfile = { ...profile, features: { forms: true, redirects: true, searchPromotions: true, workflows: true, comments: true, scheduledPublishing: true, locking: true, collections: true, documents: true, headless: true, seo: true } };
  for (const item of list.items) {
    assert.match(item.id, /^[a-z0-9-]+$/, item.id);
    assert.ok(!ids.has(item.id), `duplicate ${item.id}`);
    ids.add(item.id);
    assert.ok(item.title && item.area && Array.isArray(item.cover) && item.cover.length, item.id);
    for (const c of item.changes ?? []) assert.match(c.version ?? c.starter, /^\d+\.\d+(\.\d+)?$/, `${item.id}: ${c.version ?? c.starter}`);
    if (item.siteList) assert.ok(SITE_LISTS[item.siteList], `${item.id}: no list "${item.siteList}" in SITE_LISTS`);
    assert.doesNotThrow(() => applies(item, { model, profile: fullProfile }), item.id);
  }
});
