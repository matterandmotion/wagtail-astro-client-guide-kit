/**
 * What a guide must cover, and whether it does. The kit's checklist (kit/checklist/*.json) lists
 * the parts of the Wagtail admin and of the starter; discovery adds the site's own parts (page
 * types, snippets, settings, block types, and admin screens no checklist item covers). The
 * guide's coverage.json says, for each, where it's documented or why it doesn't apply.
 */
import { linkedPage } from './built-site.mjs';
import { fieldsOf, sharedPageFields } from './discover.mjs';

/** -1, 0 or 1, comparing two versions like 7.4.5 (pre-release suffixes ignored). */
export function compareVersions(a, b) {
  const parts = (v) => String(v).split(/[-+]|(?<=\d)(?=[a-z])/i)[0].split('.').map((n) => Number.parseInt(n, 10) || 0);
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) < (y[i] ?? 0) ? -1 : 1;
  }
  return 0;
}

/**
 * Notes when the site runs a Wagtail, starter or wagtail-headless-seo release the kit's checklist
 * wasn't checked against (its verifiedAgainst), by major and minor version: the admin may differ
 * from what the items say, so their wording needs checking in the local copy.
 * @param {{ wagtail?: string[], starter?: string[], wagtailHeadlessSeo?: string[] }} verified
 */
export function unverifiedVersions(verified, profile) {
  const minor = (v) => String(v).split('.').slice(0, 2).join('.');
  const site = [
    ['wagtail', 'Wagtail', profile.wagtail],
    ['starter', 'starter', profile.starter],
    ['wagtailHeadlessSeo', 'wagtail-headless-seo', profile.packages?.['wagtail-headless-seo']],
  ];
  const notes = [];
  for (const [key, name, version] of site) {
    const list = verified?.[key] ?? [];
    if (!version || !list.length || list.some((v) => minor(v) === minor(version))) continue;
    notes.push(`the kit's checklist was checked against ${name} ${list.join(', ')}; this site has ${version}`);
  }
  return notes;
}

/** True when some field of the model (in rows and groups too, and in blocks) is of this kind. */
export function usesFieldKind(model, kind) {
  const inFields = (fields = []) => fields.some((f) => f.kind === kind || inFields(f.fields));
  const entries = ['pageTypes', 'snippets', 'settings'].flatMap((k) => Object.values(model?.[k] ?? {}));
  return entries.some((e) => inFields(fieldsOf(e))) || Object.values(model?.blockTypes ?? {}).some((b) => b.kind === kind || inFields(b.fields));
}

const HAS = {
  snippets: (model) => Object.keys(model.snippets ?? {}).length > 0,
  settings: (model) => Object.keys(model.settings ?? {}).length > 0,
  formPages: (model) => Object.values(model.pageTypes ?? {}).some((p) => p.form),
  blockTypes: (model) => Object.keys(model.blockTypes ?? {}).length > 0,
  redirects: (_model, profile) => (profile.redirects ?? 0) > 0,
  // something links to documents: a document chooser, or rich text that links to them
  documents: (model, profile) => profile.features?.documents !== false && (usesFieldKind(model, 'document') || (profile.richTextFeatures ?? []).includes('document-link')),
};

/**
 * Whether a checklist item applies to this site. Every condition given must hold:
 *   multilingual: true|false     more than one content language
 *   feature: "workflows"         that feature is switched on (a key of profile.features)
 *   has: "snippets"              the site has some: snippets, settings, formPages, blockTypes,
 *                                redirects, documents (something links to documents)
 *   fieldKind: "richText"        some field (in rows, groups and blocks too) is of that kind
 *   starterScreen: "Site status" the admin menu has that screen (profile.starterScreens)
 *   staging: true|false          the site is in staging (Settings › Site status)
 * and, outside appliesIf, since / until: the Wagtail version the item appeared in, or is gone in.
 */
export function applies(item, { model, profile }) {
  const conditions = item.appliesIf ?? {};
  for (const [key, value] of Object.entries(conditions)) {
    let ok;
    switch (key) {
      case 'multilingual':
        ok = ((profile.languages?.all?.length ?? 1) > 1) === value;
        break;
      case 'feature':
        if (!profile.features || !(value in profile.features)) throw new Error(`checklist item ${item.id}: unknown feature "${value}" (${Object.keys(profile.features ?? {}).join(', ')})`);
        ok = profile.features[value] === true;
        break;
      case 'has':
        if (!HAS[value]) throw new Error(`checklist item ${item.id}: unknown "has": ${value} (${Object.keys(HAS).join(', ')})`);
        ok = HAS[value](model, profile);
        break;
      case 'fieldKind':
        ok = usesFieldKind(model, value);
        break;
      case 'starterScreen':
        ok = (profile.starterScreens ?? []).includes(value);
        break;
      case 'staging':
        ok = (profile.staging === true) === value;
        break;
      default:
        throw new Error(`checklist item ${item.id}: unknown appliesIf condition "${key}"`);
    }
    if (!ok) return false;
  }
  if (item.since && profile.wagtail && compareVersions(profile.wagtail, item.since) < 0) return false;
  if (item.until && profile.wagtail && compareVersions(profile.wagtail, item.until) >= 0) return false;
  return true;
}

/** A stable id for an admin screen's label: "Form submissions to review" → form-submissions-to-review. */
export const screenId = (label) =>
  String(label)
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

/** Every item the guide must account for: checklist items that apply, then the site's own parts. */
export function requiredItems({ checklist, model, profile }) {
  const items = [];
  const covered = new Set();
  for (const item of checklist.items) {
    if (!applies(item, { model, profile })) continue;
    items.push({ id: item.id, title: item.title, area: item.area ?? 'Wagtail', from: 'checklist' });
    if (item.appliesIf?.starterScreen) covered.add(item.appliesIf.starterScreen);
  }
  for (const [key, p] of Object.entries(model.pageTypes ?? {})) items.push({ id: `page:${key}`, title: `Page type "${p.label}"`, area: 'This site', from: 'site' });
  for (const [key, s] of Object.entries(model.snippets ?? {})) items.push({ id: `snippet:${key}`, title: `Snippet "${s.labelPlural ?? s.label}"`, area: 'This site', from: 'site' });
  const settingLabels = new Set();
  for (const [key, s] of Object.entries(model.settings ?? {})) {
    settingLabels.add(s.label);
    items.push({ id: `setting:${key}`, title: `Setting "${s.label}"`, area: 'This site', from: 'site' });
  }
  for (const [key, b] of Object.entries(model.blockTypes ?? {})) items.push({ id: `block:${key}`, title: `Block "${b.label}"`, area: 'This site', from: 'site' });
  // screens of the starter or the site that no checklist item covers, and that aren't settings
  for (const label of profile.starterScreens ?? []) {
    if (covered.has(label) || settingLabels.has(label)) continue;
    items.push({ id: `screen:${screenId(label)}`, title: `Admin screen "${label}"`, area: 'This site', from: 'site' });
  }
  const unique = new Map();
  for (const item of items) if (!unique.has(item.id)) unique.set(item.id, item);
  return [...unique.values()];
}

/**
 * Each page type the guide documents, with the tabs its editor shows (hidden ones left out), for
 * the editing-screens item: one marked screenshot per tab. Page types coverage.json marks not
 * applicable are left out.
 * @returns {{ id: string, label: string, tabs: string[] }[]}
 */
export function pageTypeTabs(model, coverage) {
  return Object.entries(model.pageTypes ?? {})
    .filter(([key]) => coverage?.items?.[`page:${key}`]?.status !== 'not-applicable')
    .map(([key, p]) => ({ id: `page:${key}`, label: p.label, tabs: (p.tabs ?? []).filter((tab) => !tab.hidden && tab.heading).map((tab) => tab.heading) }));
}

/**
 * Lists a checklist item can ask `coverage --details` to print from the site's discovery
 * (its "siteList"), as lines.
 */
export const SITE_LISTS = {
  pageTypeTabs: (model, coverage) => pageTypeTabs(model, coverage).map((p) => `${p.label} (${p.id}): ${p.tabs.join(', ') || 'no tabs'}`),
};

/**
 * Each documented page type's own article shows its editor in a section near the top ("The
 * editor": how to open it, a screenshot of it on its first tab, its tabs, a link to its section
 * in the editing screens at a glance), and the editing screens at a glance link back to the
 * article. Read from the built guide, whatever the guide's language: the section is the first
 * one of the article that links to the editing screens at a glance, and it needs a screenshot.
 * Nothing is checked until the editing screens at a glance are documented in coverage.json.
 * @param {Map<string, { sections: { id: string, links: string[], screens: object[] }[] }>} pages
 *   the built guide, by address
 */
export function editorSectionProblems({ model, coverage, pages }) {
  const errors = [];
  const warnings = [];
  const items = coverage?.items ?? {};
  const index = items['editing-screens'];
  const indexHref = [].concat(index?.where ?? [])[0];
  if (index?.status !== 'documented' || !indexHref) return { errors, warnings };
  const indexPath = linkedPage(indexHref);
  const page = (path) => pages.get(`${path}/`) ?? pages.get(path || '/');
  const linksTo = (section, from, targets) => section.links.some((href) => targets.includes(linkedPage(href, `${from}/`)));
  const indexLinks = { links: (page(indexPath)?.sections ?? []).flatMap((s) => s.links) };

  for (const [key, type] of Object.entries(model.pageTypes ?? {})) {
    const id = `page:${key}`;
    const entry = items[id];
    if (entry?.status !== 'documented') continue;
    const label = type.label;
    const articles = [...new Set([].concat(entry.where ?? []).map((href) => linkedPage(href)))].filter((path) => path !== null && path !== indexPath);
    if (!articles.length) {
      errors.push(`${id}: documented only in ${indexPath}/, the editing screens at a glance, which is a picture index: document the ${label} in an article of its own, and show its editor there`);
      continue;
    }
    let found = null;
    for (const path of articles) {
      const sections = page(path)?.sections ?? [];
      const at = sections.findIndex((s) => linksTo(s, path, [indexPath]));
      if (at >= 0) {
        found = { path, section: sections[at], first: at === 0 };
        break;
      }
    }
    if (!found) {
      errors.push(
        `${id}: ${articles[0]}/ doesn't show the ${label}'s editor. Add a section "The editor" right after the introduction, before "What's where": how to open it, a screenshot of the editor on its first tab with that tab marked (the one in ${indexPath}/ will do), its tabs in one sentence, and a link to the ${label}'s editor in ${indexPath}/ (playbook 04, "A page of the website")`,
      );
    } else if (!found.section.screens.length) {
      errors.push(`${id}: ${found.path}/#${found.section.id} links to ${indexPath}/ but shows no screenshot of the ${label}'s editor: add one, on its first tab, with that tab marked`);
    } else if (!found.first) {
      warnings.push(`${id}: ${found.path}/#${found.section.id} shows the ${label}'s editor after other sections: move it up, right after the introduction`);
    }
    if (page(indexPath) && !linksTo(indexLinks, indexPath, articles)) {
      errors.push(`${id}: ${indexPath}/, the editing screens at a glance, doesn't link to ${articles[0]}/: give the ${label}'s editor a section there, with a marked screenshot of each tab, one line and a link to the article`);
    }
  }
  return { errors, warnings };
}

export const STATUSES = ['documented', 'not-applicable', 'deferred', 'todo'];

/**
 * Adds missing items to a coverage file as "todo" and lists those it has that no longer apply.
 * @returns {{ coverage: object, added: string[], stale: string[] }}
 */
export function syncCoverage(coverage, required) {
  const out = { $schema: './kit/schema/coverage.schema.json', items: {}, fields: {}, ...structuredClone(coverage ?? {}) };
  out.items ??= {};
  out.fields ??= {};
  const added = [];
  for (const item of required) {
    if (!out.items[item.id]) {
      out.items[item.id] = { status: 'todo', title: item.title };
      added.push(item.id);
    }
  }
  const ids = new Set(required.map((i) => i.id));
  const stale = Object.keys(out.items).filter((id) => !ids.has(id));
  return { coverage: out, added, stale };
}

/**
 * Checks a coverage file against the required items and the built site.
 * @param {{ coverage: object, required: object[], resolve: (href: string) => string | null }} input
 *   resolve(href) returns null when the link works, or what's wrong
 */
export function checkCoverage({ coverage, required, resolve }) {
  const errors = [];
  const warnings = [];
  const items = coverage?.items ?? {};
  for (const item of required) {
    const entry = items[item.id];
    if (!entry) {
      errors.push(`${item.id}: not in coverage.json (npm run coverage adds it)`);
      continue;
    }
    if (!STATUSES.includes(entry.status)) errors.push(`${item.id}: unknown status "${entry.status}" (${STATUSES.join(', ')})`);
    else if (entry.status === 'todo') errors.push(`${item.id}: still to do (${item.title})`);
    else if (entry.status === 'documented') {
      const where = Array.isArray(entry.where) ? entry.where : entry.where ? [entry.where] : [];
      if (!where.length) errors.push(`${item.id}: documented, but "where" doesn't say on which page`);
      for (const href of where) {
        const problem = resolve(href);
        if (problem) errors.push(`${item.id}: ${href}: ${problem}`);
      }
    } else if (!entry.reason?.trim()) errors.push(`${item.id}: ${entry.status} needs a "reason"`);
    if (entry.status === 'deferred') warnings.push(`${item.id}: deferred (${entry.reason ?? 'no reason'})`);
  }
  const ids = new Set(required.map((i) => i.id));
  for (const id of Object.keys(items)) if (!ids.has(id)) warnings.push(`${id}: in coverage.json but no longer applies to this site (remove it, or run npm run coverage)`);
  return { errors, warnings };
}

/**
 * Fields of documented page types, snippets, settings and block types that no <Fields> table
 * shows and that coverage.json doesn't excuse. Ids are the item's id, a dot and the field's name:
 * "page:pages.ArticlePage.excerpt", "block:heading.level". A field every page type shares counts
 * as shown for all of them when a <Fields pageType="*"> table shows it ("page:*.slug"), and can be
 * excused for all of them the same way.
 * @param {Set<string>} shown "<item id>.<field name>" pairs found in the built pages' tables
 */
export function fieldsNotShown({ model, coverage, shown }) {
  const items = coverage?.items ?? {};
  const excused = coverage?.fields ?? {};
  const shared = new Set(sharedPageFields(model).map((f) => f.name));
  const missing = [];
  const consider = (id, fields, { page = false } = {}) => {
    if (items[id]?.status !== 'documented') return;
    for (const f of fields) {
      const key = `${id}.${f.name}`;
      if (shown.has(key) || excused[key]) continue;
      if (page && shared.has(f.name) && (shown.has(`page:*.${f.name}`) || excused[`page:*.${f.name}`])) continue;
      missing.push(key);
    }
  };
  for (const [key, p] of Object.entries(model.pageTypes ?? {})) consider(`page:${key}`, fieldsOf(p), { page: true });
  for (const [key, s] of Object.entries(model.snippets ?? {})) consider(`snippet:${key}`, fieldsOf(s));
  for (const [key, s] of Object.entries(model.settings ?? {})) consider(`setting:${key}`, fieldsOf(s));
  for (const [key, b] of Object.entries(model.blockTypes ?? {})) consider(`block:${key}`, b.fields ?? []);
  return missing;
}
