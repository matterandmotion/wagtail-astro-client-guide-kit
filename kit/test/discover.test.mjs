import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { djangoScriptArgs, readKitJson } from '../lib/backend.mjs';
import { buildModel, buildProfile, compareDiscoveries, eachField, fieldTable, fieldsOf, sharedPageFields } from '../lib/discover.mjs';
import { featureWords, KIND_WORDS, kindWords } from '../lib/field-kinds.mjs';

const promote = [
  { name: 'slug', label: 'Slug', kind: 'slug', required: true, group: 'For search engines' },
  { name: 'seo_title', label: 'Title tag', kind: 'text', required: false, group: 'For search engines' },
];
const settingsTab = { heading: 'Settings', hidden: true, fields: [{ name: 'go_live_at', label: 'Go live date/time', kind: 'datetime', required: false, group: 'Set publishing schedule' }], panels: [{ type: 'CommentPanel' }] };
const title = { name: 'title', label: 'Title', kind: 'text', required: true, maxLength: 255 };

/** A trimmed version of what discover.py prints for the starter. */
const raw = () => ({
  versions: { wagtail: '7.4.5', django: '5.2.20', python: '3.14.10', starter: '0.2.2', packages: { 'wagtail-headless-seo': '0.1.0' } },
  site: { name: 'Example Co', adminName: 'Website CMS', sites: 1, staging: true, redirects: 1 },
  config: {
    apps: ['wagtail.contrib.forms', 'wagtail.contrib.redirects', 'wagtail.documents', 'wagtail_headless_seo', 'headless'],
    workflowsEnabled: true,
    commentsEnabled: true,
    passwordReset: false,
    languages: null,
    adminLanguages: null,
    uploads: { imageMaxBytes: 20971520, imageMaxSide: 2560, imageResizeTool: 'https://resize.example/', documentMaxBytes: 52428800, imageFormats: ['jpg', 'png'] },
    searchDescriptionMaxLength: null,
  },
  pageTypes: {
    'pages.HomePage': {
      label: 'Home page', labelPlural: 'Home pages', description: '', parents: ['wagtailcore.Page'], children: ['pages.FormPage'], creatable: true, maxCount: 1, form: false,
      tabs: [
        { heading: 'Content', fields: [title, { name: 'hero_heading', label: 'Hero heading', kind: 'text', required: false, group: 'Hero' }, { name: 'body', label: 'Body', kind: 'blocks', required: false, blockTypes: ['heading', 'paragraph'] }] },
        { heading: 'Promote', fields: [...promote], panels: [{ type: 'SearchPreviewPanel', heading: 'Search result preview', group: 'For search engines' }] },
        settingsTab,
      ],
    },
    'pages.FormPage': {
      label: 'Form page', labelPlural: 'Form pages', parents: ['pages.HomePage'], children: [], creatable: true, maxCount: null, form: true,
      tabs: [
        {
          heading: 'Content',
          fields: [
            title,
            {
              name: 'form_fields', label: 'Form fields', kind: 'rows', required: true, minItems: 1,
              fields: [{ name: 'label', label: 'Label', kind: 'text', required: true }, { name: 'field_type', label: 'Field type', kind: 'choice', required: true, options: [{ value: 'email', label: 'Email' }] }],
            },
            { name: 'to_address', label: 'To address', kind: 'text', required: false, group: 'Email notification' },
          ],
          panels: [{ type: 'FormSubmissionsPanel', heading: 'Form page submissions' }],
        },
        { heading: 'Promote', fields: [...promote] },
        settingsTab,
      ],
    },
  },
  snippets: {
    'pages.Person': { label: 'Person', labelPlural: 'People', menuLabel: 'People', menu: ['Snippets', 'People'], url: '/admin/snippets/pages/person/', orderable: false, supports: [], tabs: [{ heading: null, fields: [{ name: 'name', label: 'Name', kind: 'text', required: true }] }] },
  },
  settings: {
    'site_settings.FooterSettings': { label: 'Footer', scope: 'generic', supports: [], tabs: [{ heading: null, fields: [{ name: 'text', label: 'Footer text', kind: 'richText', required: false, features: ['bold', 'link', 'document-link'] }] }] },
  },
  blockTypes: {
    heading: { label: 'Heading', kind: 'struct', required: false, fields: [{ name: 'text', label: 'Text', kind: 'text', required: true }, { name: 'level', label: 'Level', kind: 'choice', required: true, options: [{ value: '2', label: 'Heading 2' }], default: '2' }], usedIn: ['page:pages.HomePage.body'] },
    paragraph: { label: 'Paragraph', kind: 'struct', required: false, fields: [{ name: 'content', label: 'Content', kind: 'richText', required: true, features: ['h2', 'bold', 'italic'] }], usedIn: ['page:pages.HomePage.body'] },
  },
  groups: [{ name: 'Editors', adminAccess: true, permissions: ['Can access Wagtail admin'], pagePermissions: [{ page: 'Root', permissions: ['add', 'change'] }], collectionPermissions: [] }],
  workflows: [{ name: 'Moderators approval', tasks: ['Moderators approval'] }],
  adminMenu: [
    { label: 'Pages', name: 'explorer', url: '/admin/pages/', origin: 'wagtail' },
    { label: 'Deployments', name: 'deployments', url: '/admin/deployments/', origin: 'headless.admin_views' },
    { label: 'Settings', name: 'settings', children: [{ label: 'Collections', name: 'collections', url: '/admin/collections/', origin: 'wagtail' }, { label: 'Site status', name: 'site-status', url: '/admin/settings/x/y/', origin: 'setting:x.Y' }] },
  ],
  starterScreens: ['Deployments', 'Site status'],
  errors: [],
});

test('builds the model: page types with their tabs, snippets, settings and blocks', () => {
  const model = buildModel(raw());
  assert.deepEqual(Object.keys(model), ['pageTypes', 'snippets', 'settings', 'blockTypes']);
  const home = model.pageTypes['pages.HomePage'];
  assert.deepEqual(home.tabs.map((t) => t.heading), ['Content', 'Promote', 'Settings']);
  assert.equal(home.maxCount, 1);
  assert.equal(home.tabs[2].hidden, true, 'Wagtail shows no Settings tab: its fields are elsewhere');
  assert.equal(model.pageTypes['pages.FormPage'].description, '', 'a missing description is empty');
  assert.equal(model.pageTypes['pages.FormPage'].form, true);
  assert.equal(model.snippets['pages.Person'].tabs[0].heading, null, 'a form without tabs');
  assert.deepEqual(model.blockTypes.heading.usedIn, ['page:pages.HomePage.body']);
  assert.deepEqual(fieldsOf(home).map((f) => `${f.tab}/${f.name}`), ['Content/title', 'Content/hero_heading', 'Content/body', 'Promote/slug', 'Promote/seo_title', 'null/go_live_at']);
  assert.equal(fieldsOf(home).at(-1).hiddenTab, 'Settings', 'a field of a hidden tab keeps its heading apart');
  assert.equal(fieldsOf(home)[0].hiddenTab, undefined);
});

test('builds the profile: versions, what is switched on, and no people', () => {
  const model = buildModel(raw());
  const profile = buildProfile(raw(), model, { commit: 'abc123' });
  assert.equal(profile.wagtail, '7.4.5');
  assert.equal(profile.starter, '0.2.2');
  assert.equal(profile.siteCommit, 'abc123');
  assert.equal(profile.languages, null);
  assert.deepEqual(profile.features, {
    forms: true, redirects: true, searchPromotions: false, workflows: true, comments: true, scheduledPublishing: true,
    locking: true, collections: true, documents: true, headless: true, seo: true,
  });
  assert.deepEqual(profile.formPages, ['pages.FormPage']);
  assert.deepEqual(profile.richTextFeatures, ['bold', 'link', 'document-link', 'h2', 'italic']);
  assert.deepEqual(profile.starterScreens, ['Deployments', 'Site status']);
  assert.equal(profile.signIn.passwordReset, false);
  assert.equal(profile.staging, true);
  assert.equal(profile.redirects, 1);
  assert.deepEqual(profile.limits, { searchDescription: null }, 'a site without the setting (starter before 0.3.0)');
  assert.ok(!JSON.stringify(profile).includes('@'), 'no email addresses');
  const limited = raw();
  limited.config.searchDescriptionMaxLength = 160;
  assert.deepEqual(buildProfile(limited, buildModel(limited)).limits, { searchDescription: 160 });
  const older = raw();
  delete older.config.searchDescriptionMaxLength;
  assert.deepEqual(buildProfile(older, buildModel(older)).limits, { searchDescription: null }, 'discover.py from before the setting');

  const other = raw();
  other.config.apps = ['wagtail.documents'];
  other.config.commentsEnabled = false;
  other.config.languages = { default: 'en', all: ['en', 'bn'] };
  delete other.pageTypes['pages.FormPage'];
  const profile2 = buildProfile(other, buildModel(other));
  assert.equal(profile2.features.forms, false, 'no form pages, no forms');
  assert.equal(profile2.features.comments, false);
  assert.equal(profile2.features.seo, false);
  assert.deepEqual(profile2.languages, { default: 'en', all: ['en', 'bn'] });
});

test('every field, in rows and blocks too', () => {
  const names = [];
  eachField(buildModel(raw()), (f) => names.push(f.name ?? `block ${f.label}`));
  assert.ok(names.includes('field_type'), 'rows');
  assert.ok(names.includes('level'), 'block fields');
  assert.ok(names.includes('block Heading'), 'block types themselves');
});

test('the fields every page type shares', () => {
  const model = buildModel(raw());
  assert.deepEqual(sharedPageFields(model).map((f) => f.name), ['title', 'slug', 'seo_title', 'go_live_at']);
  model.pageTypes['pages.FormPage'].tabs[1].fields[1] = { ...promote[1], label: 'SEO title' };
  assert.ok(!sharedPageFields(model).some((f) => f.name === 'seo_title'), 'a different label: not shared');
});

test('field tables: by tab, group, rows, and a run of fields', () => {
  const model = buildModel(raw());
  const names = (props) => fieldTable(model, props).fields.map((f) => f.name);
  assert.equal(fieldTable(model, { pageType: 'pages.HomePage' }).item, 'page:pages.HomePage');
  assert.deepEqual(names({ pageType: 'pages.HomePage', tab: 'promote' }), ['slug', 'seo_title'], 'tabs match whatever the case');
  assert.deepEqual(names({ pageType: 'pages.HomePage', group: 'Hero' }), ['hero_heading']);
  assert.deepEqual(names({ pageType: 'pages.FormPage', rows: 'form_fields' }), ['label', 'field_type']);
  assert.deepEqual(names({ pageType: 'pages.HomePage', tab: 'Content', from: 'hero_heading' }), ['hero_heading', 'body']);
  assert.deepEqual(names({ pageType: 'pages.HomePage', only: ['body', 'title'] }), ['body', 'title']);
  assert.deepEqual(names({ pageType: 'pages.HomePage', tab: 'Content', skip: ['body'] }), ['title', 'hero_heading']);
  assert.deepEqual(names({ block: 'heading' }), ['text', 'level']);
  assert.deepEqual(names({ snippet: 'pages.Person' }), ['name']);
  assert.deepEqual(names({ setting: 'site_settings.FooterSettings' }), ['text']);
  const all = fieldTable(model, { pageType: '*', tab: 'Promote' });
  assert.equal(all.item, 'page:*');
  assert.deepEqual(all.fields.map((f) => f.name), ['slug', 'seo_title']);
  // the publishing schedule: in a tab Wagtail doesn't show, found by that tab or by its dialog
  assert.deepEqual(names({ pageType: 'pages.HomePage', tab: 'Settings' }), ['go_live_at']);
  assert.deepEqual(names({ pageType: '*', tab: 'settings' }), ['go_live_at']);
  assert.deepEqual(names({ pageType: '*', group: 'Set publishing schedule' }), ['go_live_at']);
  assert.ok(names({ pageType: 'pages.HomePage' }).includes('go_live_at'), 'a table of every field has them too');
});

test('field tables stop the build on anything the model lacks, saying what it has', () => {
  const model = buildModel(raw());
  assert.throws(() => fieldTable(model, { collection: 'projects' }), /unknown prop "collection"/);
  assert.throws(() => fieldTable(model, {}), /exactly one of/);
  assert.throws(() => fieldTable(model, { pageType: 'pages.HomePage', snippet: 'pages.Person' }), /exactly one of/);
  assert.throws(() => fieldTable(model, { pageType: 'pages.Nope' }), /no page type "pages.Nope".*pages\.HomePage, pages\.FormPage/);
  assert.throws(() => fieldTable(model, { pageType: 'pages.HomePage', tab: 'SEO' }), /no tab "SEO" \(it has: Content, Promote, Settings\)/);
  assert.throws(() => fieldTable(model, { snippet: 'pages.Person', tab: 'Content' }), /no tabs/);
  assert.throws(() => fieldTable(model, { pageType: 'pages.HomePage', rows: 'title' }), /not a field .* with rows/);
  assert.throws(() => fieldTable(model, { pageType: 'pages.HomePage', only: ['nope'] }), /no field "nope"/);
  assert.throws(() => fieldTable(model, { pageType: 'pages.HomePage', skip: ['nope'] }), /skip names "nope"/);
  assert.throws(() => fieldTable(model, { pageType: 'pages.HomePage', tab: 'Promote', notes: { title: 'x' } }), /a note for "title"/);
});

test('plain words for kinds and formatting', () => {
  assert.equal(kindWords({ kind: 'choice', multiple: true }), 'Choices');
  assert.equal(kindWords({ kind: 'richText' }), 'Rich text');
  assert.equal(kindWords({ kind: 'mystery' }), 'mystery');
  for (const kind of ['text', 'textarea', 'richText', 'blocks', 'image', 'document', 'page', 'snippet', 'integer', 'number', 'boolean', 'date', 'datetime', 'time', 'url', 'email', 'choice', 'tags', 'slug', 'rows', 'json', 'file']) {
    assert.ok(KIND_WORDS[kind], `words for ${kind}`);
  }
  assert.deepEqual(featureWords(['h2', 'document-link', 'odd']), ['Heading 2', 'Link to a document', 'odd']);
});

test('lists what changed between two discoveries', () => {
  const r1 = raw();
  const before = { model: buildModel(r1), profile: buildProfile(r1, buildModel(r1), { commit: 'a' }) };
  const r2 = raw();
  r2.versions.wagtail = '7.4.6';
  r2.versions.starter = '0.3.0';
  const home = r2.pageTypes['pages.HomePage'];
  home.tabs[0].fields[1] = { ...home.tabs[0].fields[1], label: 'Big heading' };
  home.tabs[0].fields[2] = { ...home.tabs[0].fields[2], blockTypes: ['heading', 'quote'] };
  home.tabs[0].fields.push({ name: 'subtitle', label: 'Subtitle', kind: 'text', required: false });
  r2.pageTypes['pages.FormPage'].tabs[0].fields[1].fields.pop();
  delete r2.snippets['pages.Person'];
  r2.blockTypes.quote = { label: 'Quote', kind: 'struct', fields: [], usedIn: [] };
  r2.starterScreens.push('Go-live checklist');
  r2.config.commentsEnabled = false;
  r2.site.staging = false;
  r2.config.uploads.imageMaxSide = 3000;
  r2.config.searchDescriptionMaxLength = 160;
  r2.pageTypes['pages.HomePage'].tabs[1].fields[1] = { ...promote[1], maxLength: 70 };
  const after = { model: buildModel(r2), profile: buildProfile(r2, buildModel(r2), { commit: 'b' }) };
  const lines = compareDiscoveries(before, after);
  for (const expected of [
    '~ Wagtail 7.4.5 → 7.4.6',
    '~ starter 0.2.2 → 0.3.0',
    '~ website commit a → b',
    '~ field page:pages.HomePage.hero_heading: label "Hero heading" → "Big heading"',
    '~ field page:pages.HomePage.body: blocks offered +quote -paragraph',
    '+ field page:pages.HomePage.subtitle ("Subtitle", Content tab)',
    '- field page:pages.FormPage.form_fields[].field_type ("Field type")',
    '- snippet pages.Person ("Person")',
    '+ block type quote ("Quote")',
    '+ admin screen Go-live checklist',
    '~ comments: now off',
    '~ site status staging → live',
    '~ uploads imageMaxSide: 2560 → 3000',
    '~ limits searchDescription: null → 160',
    '~ field page:pages.HomePage.seo_title: at most any number of → 70 characters',
  ]) assert.ok(lines.includes(expected), `missing: ${expected}\n${lines.join('\n')}`);
  assert.deepEqual(compareDiscoveries({ model: null, profile: null }, after), [], 'a first discovery has nothing to compare');
  assert.deepEqual(compareDiscoveries(before, before), [], 'nothing changed');
});

// Runs discover.py against a real backend when one is named, e.g.
//   KIT_TEST_BACKEND=.local-site/site/backend npm test
const backend = process.env.KIT_TEST_BACKEND;
test('discover.py reads a real backend', { skip: !backend && 'set KIT_TEST_BACKEND to a backend folder with its .venv' }, () => {
  const python = join(backend, '.venv', 'bin', 'python');
  assert.ok(existsSync(python), `no ${python}`);
  const script = new URL('../lib/discover.py', import.meta.url).pathname;
  const run = spawnSync(python, djangoScriptArgs(script), { cwd: backend, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: process.env.HOME, WORK_ENV: 'local' } });
  assert.equal(run.status, 0, run.stderr);
  const found = readKitJson(run.stdout);
  assert.deepEqual(found.errors, []);
  const model = buildModel(found);
  const profile = buildProfile(found, model);
  assert.ok(profile.pageTypes.length > 0);
  assert.ok(profile.wagtail);
  const kinds = new Set();
  eachField(model, (f) => kinds.add(f.kind));
  for (const kind of kinds) assert.ok(KIND_WORDS[kind], `no plain words for the kind "${kind}"`);
  assert.ok(!/@(?!example\.)/.test(JSON.stringify({ model, profile })), 'no email addresses');
  // a limit the form adds (starter 0.3.0's search description) shows on the field
  const limit = profile.limits.searchDescription;
  for (const p of Object.values(model.pageTypes)) {
    const field = fieldsOf(p).find((f) => f.name === 'search_description');
    if (field) assert.equal(field.maxLength ?? null, limit, 'the search description field has the limit the settings name');
  }
});
