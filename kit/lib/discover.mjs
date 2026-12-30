/**
 * Turns what kit/lib/discover.py reads inside the local copy's backend into the guide's two data
 * files, compares them with the previous ones, and answers questions about them (for <Fields>,
 * coverage and check). No Node imports: <Fields> uses it in the guide's build.
 *
 * Neither file holds people (users, emails) or content.
 *
 * src/data/site/model.json: everything an editor fills in, as the admin labels it.
 *
 *   pageTypes   { "app.Model": PageType }, every page type but Wagtail's own base Page
 *     label, labelPlural   the admin's names for it ("Article page", "Article pages")
 *     description          the page type's page_description, or ""
 *     parents              page types it can be added under; "wagtailcore.Page" means the top
 *                          of the page tree (the root), where only a site's home page usually goes
 *     children             page types that can be added under it (the "Add child page" choices)
 *     creatable            false when editors can't add new pages of this type
 *     maxCount             at most this many pages of the type in the whole site, or null
 *     maxCountPerParent    (when set) at most this many under one parent
 *     form                 true for form pages (Wagtail's form builder: fields, submissions)
 *     tabs                 [Tab] in the editor's order
 *   snippets    { "app.Model": Snippet }
 *     label, labelPlural   the model's names
 *     menuLabel            the name of its menu entry or listing
 *     menu                 (when found) where it is in the menu: ["Snippets", "People"]
 *     url                  its listing in the admin, e.g. /admin/snippets/pages/person/
 *     orderable            true when editors can drag its items into order
 *     supports             what its items have: drafts, revisions, locking, workflows,
 *                          preview, translations
 *     tabs                 [Tab]
 *   settings    { "app.Model": Setting }
 *     label                its name in Settings ("Tracking & consent")
 *     scope                "site" (one per site) or "generic" (one for the whole admin)
 *     menu, url, supports, tabs   as for snippets
 *   blockTypes  { key: BlockType }: every block an editor can add to a StreamField. The key is
 *               the block's name; when two different blocks share a name, the later ones get
 *               link_2, link_3…
 *     label, kind          "struct" (a group of fields), or any Field kind
 *     fields               [Field] of a struct (or of each row, for "rows")
 *     usedIn               where it is offered: ["page:pages.ArticlePage.body", …]
 *     and any other Field property (helpText, description, blockTypes, options…)
 *
 *   Tab:   { heading, fields: [Field], panels?: [Panel], hidden? }. heading is null when the
 *          form has no tabs (most snippets and settings). hidden: true when Wagtail shows no
 *          such tab because nothing in it is shown in place: the page editor's Settings tab,
 *          whose go-live and expiry dates are in the status panel's "Set publishing schedule"
 *          dialog. Its fields count as in no tab, but <Fields tab="Settings"> still finds them
 *          (as does group="Set publishing schedule").
 *   Panel: something in a tab that isn't a field: { type, heading?, group?, text? }, e.g.
 *          SearchPreviewPanel, FormSubmissionsPanel, CommentPanel, HelpPanel (text: its words).
 *
 *   Field:
 *     name         the field's name in the code (what <Fields> and coverage.json use)
 *     label        as the admin shows it
 *     kind         text, textarea, richText, blocks, image, document, page, snippet, integer,
 *                  number, boolean, date, datetime, time, url, email, choice, tags, slug,
 *                  rows (inline panels and lists), json, file; in blocks also struct (a
 *                  group of fields), embed, table and static (nothing to fill in)
 *     required     the admin won't save (or publish) without it
 *     helpText     the help the admin shows with the field
 *     maxLength    at most this many characters: the field's own limit, or one its form adds
 *                  (a validator, or the maxlength the browser gets), whichever is lower
 *     options      choices: [{ value, label }]
 *     multiple     more than one choice can be picked
 *     target       what a chooser picks: "wagtailimages.Image", "pages.Person", a page type
 *                  ("wagtailcore.Page" means any page), or a list of page types
 *     blockTypes   for blocks: the keys of the blocks offered
 *     minItems, maxItems   for blocks and rows
 *     fields       [Field] of each row (rows) or of the group (struct)
 *     features     rich text: the formatting offered (h2, bold, link, document-link, image…)
 *     group        the heading of the panel the field sits in ("Hero", "For search engines";
 *                  "Set publishing schedule" for the go-live and expiry dates, which Wagtail
 *                  shows in a dialog from the editor's status panel)
 *     default      the value a new page or item starts with
 *     permission   only people with this permission see the field
 *     readOnly     shown, but can't be changed here
 *
 * src/data/site/profile.json: everything else the guide depends on.
 *
 *   wagtail, django, python    versions the local copy runs
 *   starter                    the version in backend/pyproject.toml (the starter's), or null
 *   packages                   versions of other Wagtail packages: { "wagtail-headless-seo": "0.1.0" }
 *   siteCommit                 the website commit the local copy was made from
 *   siteTitle                  the default site's name in Settings › Sites
 *   adminTitle                 the name the admin shows for itself (WAGTAIL_SITE_NAME)
 *   languages                  null for one content language, or { default, all: [codes] }
 *   adminLanguages             null when people can pick any of Wagtail's languages for the
 *                              admin, or the codes they can pick from
 *   features                   what this admin has switched on: forms, redirects,
 *                              searchPromotions, workflows, comments, scheduledPublishing,
 *                              locking, collections, documents, headless (the starter's build
 *                              and preview), seo (wagtail-headless-seo)
 *   pageTypes, snippets, settings, formPages   keys from model.json
 *   groups                     [{ name, adminAccess, permissions: [names], pagePermissions:
 *                              [{ page, permissions }], collectionPermissions: [{ collection,
 *                              permissions }] }]; "Root" is the top of the tree
 *   workflows                  active workflows: [{ name, tasks: [names] }]
 *   uploads                    imageMaxBytes, imageMaxPixels, imageMaxSide (the starter's
 *                              IMAGE_UPLOAD_MAX_SIDE), imageResizeTool (IMAGE_RESIZE_TOOL_URL),
 *                              documentMaxBytes, imageFormats, documentFormats (null: any)
 *   limits                     limits the site sets in its settings: searchDescription (the
 *                              starter's SEARCH_DESCRIPTION_MAX_LENGTH, from 0.3.0: the most
 *                              characters a page's search description takes), null when unset.
 *                              The field's maxLength in model.json says the same
 *   richTextFeatures           every formatting option some rich text field offers
 *   signIn                     { passwordReset }: whether "Forgot password?" works
 *   adminMenu                  the main menu as an administrator sees it: [{ label, name, url,
 *                              origin } or { label, name, children }]. origin: "wagtail",
 *                              "snippet", "setting:app.Model", "external", or the module of
 *                              the view that isn't Wagtail's
 *   starterScreens             labels of menu entries from outside Wagtail that aren't snippet
 *                              listings: the starter's screens (Deployments, Go-live
 *                              checklist…) and the settings the starter, its packages or the
 *                              site add
 *   staging                    true while the local copy is in staging (Settings › Site status; the
 *                              kit sets it live, as after launch), null
 *                              without wagtail-headless-seo
 *   redirects, sites           how many there are
 */

/** Where the site's parts are in model.json, by the prefix of their coverage id. */
export const PARTS = {
  page: { collection: 'pageTypes', prop: 'pageType', what: 'page type' },
  snippet: { collection: 'snippets', prop: 'snippet', what: 'snippet' },
  setting: { collection: 'settings', prop: 'setting', what: 'setting' },
  block: { collection: 'blockTypes', prop: 'block', what: 'block type' },
};

/**
 * Every top-level field of a model.json entry, with the heading of its tab: null without tabs,
 * and for the fields of a tab Wagtail doesn't show, which carry that tab's heading as
 * `hiddenTab` instead.
 */
export function fieldsOf(entry) {
  if (!entry) return [];
  if (!entry.tabs) return (entry.fields ?? []).map((f) => ({ ...f, tab: null }));
  return entry.tabs.flatMap((t) => t.fields.map((f) => (t.hidden ? { ...f, tab: null, hiddenTab: t.heading ?? null } : { ...f, tab: t.heading ?? null })));
}

const signature = (f) => JSON.stringify([f.label, f.kind, f.tab ?? null]);

/**
 * The fields every page type has, with the same label and kind in the same tab: the title,
 * the Promote tab's fields and the publishing dates, in most sites. A <Fields pageType="*">
 * table shows them once for all page types.
 */
export function sharedPageFields(model) {
  const types = Object.values(model?.pageTypes ?? {});
  if (!types.length) return [];
  const [first, ...rest] = types.map(fieldsOf);
  return first.filter((f) => rest.every((fields) => fields.some((g) => g.name === f.name && signature(g) === signature(f))));
}

/** Calls fn(field) for every field in the model, rows and groups included, and every block type. */
export function eachField(model, fn) {
  const visit = (fields = []) => {
    for (const f of fields) {
      fn(f);
      visit(f.fields);
    }
  };
  for (const kind of ['pageTypes', 'snippets', 'settings']) for (const entry of Object.values(model?.[kind] ?? {})) visit(fieldsOf(entry));
  for (const b of Object.values(model?.blockTypes ?? {})) {
    fn(b);
    visit(b.fields);
  }
}

/** The props <Fields> takes. */
export const FIELD_TABLE_PROPS = ['pageType', 'snippet', 'setting', 'block', 'tab', 'group', 'rows', 'only', 'from', 'to', 'skip', 'notes', 'help'];

/**
 * The fields a <Fields> table shows, or an Error saying what's wrong with its props.
 * @returns {{ item: string, rows: string | null, fields: object[] }} item is the coverage id
 *   ("page:pages.ArticlePage", "page:*" for the fields every page type shares)
 */
export function fieldTable(model, props = {}) {
  const { pageType, snippet, setting, block, tab, group, rows, only, from, to, skip = [], notes = {} } = props;
  for (const name of Object.keys(props)) {
    if (!FIELD_TABLE_PROPS.includes(name)) throw new Error(`unknown prop "${name}": use pageType, snippet, setting or block, and tab, group, rows, only, from, to, skip, notes or help`);
  }
  const given = Object.entries({ page: pageType, snippet, setting, block }).filter(([, v]) => v);
  if (given.length !== 1) throw new Error('give exactly one of pageType, snippet, setting or block');
  const [prefix, key] = given[0];
  const part = PARTS[prefix];
  let item;
  let fields;
  if (prefix === 'page' && key === '*') {
    item = 'page:*';
    fields = sharedPageFields(model);
  } else {
    const entry = model?.[part.collection]?.[key];
    if (!entry) throw new Error(`no ${part.what} "${key}" in model.json (it has: ${Object.keys(model?.[part.collection] ?? {}).join(', ') || 'none'})`);
    item = `${prefix}:${key}`;
    fields = fieldsOf(entry);
  }
  const pick = (what, value, list, has) => {
    const options = [...new Set(list.filter(Boolean))];
    const match = options.find((o) => o.toLowerCase() === String(value).toLowerCase());
    if (!match) throw new Error(`${item} has no ${what} "${value}" (${options.length ? `it has: ${options.join(', ')}` : `it has no ${what}s`})`);
    return fields.filter((f) => has(f) === match);
  };
  // a tab Wagtail doesn't show (the publishing schedule's) is found by its heading too
  if (tab) fields = pick('tab', tab, fields.map((f) => f.tab ?? f.hiddenTab), (f) => f.tab ?? f.hiddenTab);
  if (group) fields = pick('group', group, fields.map((f) => f.group), (f) => f.group);
  if (rows) {
    const parent = fields.find((f) => f.name === rows);
    if (!parent?.fields) throw new Error(`"${rows}" is not a field of ${item} with rows or parts of its own`);
    fields = parent.fields.map((f) => ({ ...f, tab: null }));
  }
  const at = `${item}${rows ? `.${rows}` : ''}`;
  if (only) {
    fields = only.map((name) => {
      const f = fields.find((x) => x.name === name);
      if (!f) throw new Error(`no field "${name}" in ${at}${tab ? ` (${tab} tab)` : ''}`);
      return f;
    });
  }
  if (from || to) {
    const a = from ? fields.findIndex((f) => f.name === from) : 0;
    const b = to ? fields.findIndex((f) => f.name === to) : fields.length - 1;
    if (a < 0 || b < 0) throw new Error(`"${a < 0 ? from : to}" is not a field of ${at}`);
    fields = fields.slice(a, b + 1);
  }
  for (const name of skip) if (!fields.some((f) => f.name === name)) throw new Error(`skip names "${name}", which this table doesn't show`);
  fields = fields.filter((f) => !skip.includes(f.name));
  for (const name of Object.keys(notes)) if (!fields.some((f) => f.name === name)) throw new Error(`a note for "${name}", which this table doesn't show`);
  if (!fields.length) throw new Error(`the table for ${at} would be empty`);
  return { item, rows: rows ?? null, fields };
}

/** model.json from discover.py's output. */
export function buildModel(raw) {
  const tidyTabs = (tabs = []) =>
    tabs.map((t) => ({ heading: t.heading ?? null, ...(t.hidden ? { hidden: true } : {}), fields: t.fields ?? [], ...(t.panels?.length ? { panels: t.panels } : {}) }));
  const pageTypes = {};
  for (const [key, p] of Object.entries(raw.pageTypes ?? {})) {
    pageTypes[key] = {
      label: p.label,
      labelPlural: p.labelPlural ?? p.label,
      description: p.description ?? '',
      parents: p.parents ?? [],
      children: p.children ?? [],
      creatable: p.creatable !== false,
      maxCount: p.maxCount ?? null,
      ...(p.maxCountPerParent != null ? { maxCountPerParent: p.maxCountPerParent } : {}),
      form: Boolean(p.form),
      tabs: tidyTabs(p.tabs),
    };
  }
  const snippets = {};
  for (const [key, s] of Object.entries(raw.snippets ?? {})) {
    snippets[key] = {
      label: s.label,
      labelPlural: s.labelPlural ?? s.label,
      menuLabel: s.menuLabel ?? s.labelPlural ?? s.label,
      ...(s.menu ? { menu: s.menu } : {}),
      ...(s.url ? { url: s.url } : {}),
      orderable: Boolean(s.orderable),
      supports: s.supports ?? [],
      tabs: tidyTabs(s.tabs),
    };
  }
  const settings = {};
  for (const [key, s] of Object.entries(raw.settings ?? {})) {
    settings[key] = {
      label: s.label,
      scope: s.scope === 'site' ? 'site' : 'generic',
      ...(s.menu ? { menu: s.menu } : {}),
      ...(s.url ? { url: s.url } : {}),
      supports: s.supports ?? [],
      tabs: tidyTabs(s.tabs),
    };
  }
  const blockTypes = {};
  for (const [key, b] of Object.entries(raw.blockTypes ?? {})) blockTypes[key] = { ...b, usedIn: b.usedIn ?? [] };
  return { pageTypes, snippets, settings, blockTypes };
}

function menuHas(menu = [], name) {
  return menu.some((m) => m.name === name || menuHas(m.children, name));
}

/** What this admin has switched on, from discover.py's facts and the model. */
export function featuresOf(raw, model) {
  const apps = new Set(raw.config?.apps ?? []);
  const fields = [];
  for (const kind of ['pageTypes', 'snippets']) for (const entry of Object.values(model[kind] ?? {})) fields.push(...fieldsOf(entry));
  const formPages = Object.values(model.pageTypes ?? {}).some((p) => p.form);
  return {
    forms: apps.has('wagtail.contrib.forms') && formPages,
    redirects: apps.has('wagtail.contrib.redirects'),
    searchPromotions: apps.has('wagtail.contrib.search_promotions'),
    workflows: raw.config?.workflowsEnabled !== false,
    comments: raw.config?.commentsEnabled !== false,
    scheduledPublishing: fields.some((f) => f.name === 'go_live_at'),
    // every page can be locked; snippets only with LockableMixin
    locking: Object.keys(model.pageTypes ?? {}).length > 0 || Object.values(model.snippets ?? {}).some((s) => s.supports.includes('locking')),
    collections: menuHas(raw.adminMenu, 'collections'),
    documents: apps.has('wagtail.documents'),
    headless: apps.has('headless') || apps.has('wagtail_headless_preview'),
    seo: apps.has('wagtail_headless_seo'),
  };
}

/** profile.json from discover.py's output, the model built from it, and the website commit. */
export function buildProfile(raw, model, { commit = null } = {}) {
  const features = [];
  eachField(model, (f) => {
    for (const x of f.features ?? []) if (!features.includes(x)) features.push(x);
  });
  const v = raw.versions ?? {};
  const site = raw.site ?? {};
  const config = raw.config ?? {};
  const languages = config.languages?.all?.length ? { default: config.languages.default, all: config.languages.all } : null;
  return {
    wagtail: v.wagtail ?? null,
    django: v.django ?? null,
    python: v.python ?? null,
    starter: v.starter ?? null,
    packages: v.packages ?? {},
    siteCommit: commit,
    siteTitle: site.name || null,
    adminTitle: site.adminName || null,
    languages,
    adminLanguages: config.adminLanguages ?? null,
    features: featuresOf(raw, model),
    pageTypes: Object.keys(model.pageTypes),
    snippets: Object.keys(model.snippets),
    settings: Object.keys(model.settings),
    formPages: Object.entries(model.pageTypes).filter(([, p]) => p.form).map(([k]) => k),
    groups: raw.groups ?? [],
    workflows: raw.workflows ?? [],
    uploads: config.uploads ?? {},
    limits: { searchDescription: config.searchDescriptionMaxLength ?? null },
    richTextFeatures: features,
    signIn: { passwordReset: config.passwordReset !== false },
    adminMenu: raw.adminMenu ?? [],
    starterScreens: raw.starterScreens ?? [],
    staging: site.staging ?? null,
    redirects: site.redirects ?? 0,
    sites: site.sites ?? 1,
  };
}

// --- comparing two discoveries -------------------------------------------------------------

const PLACES = [
  ['pageTypes', 'page type', 'page'],
  ['snippets', 'snippet', 'snippet'],
  ['settings', 'setting', 'setting'],
];

const placeOf = (f) => [f.tab ? `${f.tab} tab` : null, f.group].filter(Boolean).join(' › ') || 'the form';

function compareFields(at, before = [], after = [], lines) {
  const a = new Map(before.map((f) => [f.name, f]));
  const b = new Map(after.map((f) => [f.name, f]));
  for (const [name, f] of b) if (!a.has(name)) lines.push(`+ field ${at}.${name} ("${f.label}"${f.tab ? `, ${f.tab} tab` : ''})`);
  for (const [name, f] of a) if (!b.has(name)) lines.push(`- field ${at}.${name} ("${f.label}")`);
  for (const [name, f] of b) {
    const old = a.get(name);
    if (!old) continue;
    const id = `${at}.${name}`;
    const json = (x) => JSON.stringify(x ?? null);
    if (old.label !== f.label) lines.push(`~ field ${id}: label "${old.label}" → "${f.label}"`);
    if (old.kind !== f.kind) lines.push(`~ field ${id}: kind ${old.kind} → ${f.kind}`);
    if (Boolean(old.required) !== Boolean(f.required)) lines.push(`~ field ${id}: ${f.required ? 'now required' : 'no longer required'}`);
    if ((old.tab ?? null) !== (f.tab ?? null) || (old.group ?? null) !== (f.group ?? null)) lines.push(`~ field ${id}: moved from ${placeOf(old)} to ${placeOf(f)}`);
    if ((old.helpText ?? '') !== (f.helpText ?? '')) lines.push(`~ field ${id}: help text changed`);
    if ((old.maxLength ?? null) !== (f.maxLength ?? null)) lines.push(`~ field ${id}: at most ${old.maxLength ?? 'any number of'} → ${f.maxLength ?? 'any number of'} characters`);
    if (json(old.options) !== json(f.options)) lines.push(`~ field ${id}: choices changed`);
    if (json(old.target) !== json(f.target)) lines.push(`~ field ${id}: chooses ${json(old.target)} → ${json(f.target)}`);
    if (json(old.default) !== json(f.default)) lines.push(`~ field ${id}: default ${json(old.default)} → ${json(f.default)}`);
    if ((old.minItems ?? null) !== (f.minItems ?? null) || (old.maxItems ?? null) !== (f.maxItems ?? null)) lines.push(`~ field ${id}: number of items allowed changed`);
    const added = (f.blockTypes ?? []).filter((x) => !(old.blockTypes ?? []).includes(x));
    const gone = (old.blockTypes ?? []).filter((x) => !(f.blockTypes ?? []).includes(x));
    if (added.length || gone.length) lines.push(`~ field ${id}: blocks offered ${[...added.map((x) => `+${x}`), ...gone.map((x) => `-${x}`)].join(' ')}`);
    if (json(old.features) !== json(f.features)) lines.push(`~ field ${id}: formatting options changed`);
    if (old.fields || f.fields) compareFields(`${id}[]`, old.fields, f.fields, lines);
  }
}

function compareNamed(what, before = [], after = [], lines) {
  const a = new Set(before);
  const b = new Set(after);
  for (const n of b) if (!a.has(n)) lines.push(`+ ${what} ${n}`);
  for (const n of a) if (!b.has(n)) lines.push(`- ${what} ${n}`);
}

/** What changed between two discoveries, as lines: + added, - removed, ~ changed. */
export function compareDiscoveries(old, next) {
  const lines = [];
  if (!old?.model || !old?.profile) return lines;
  const [om, nm, op, np] = [old.model, next.model, old.profile, next.profile];
  if (op.wagtail !== np.wagtail) lines.push(`~ Wagtail ${op.wagtail} → ${np.wagtail}`);
  if (op.starter !== np.starter) lines.push(`~ starter ${op.starter ?? '(none)'} → ${np.starter ?? '(none)'}`);
  if (op.siteCommit !== np.siteCommit) lines.push(`~ website commit ${String(op.siteCommit).slice(0, 12)} → ${String(np.siteCommit).slice(0, 12)}`);
  for (const [collection, what, prefix] of PLACES) {
    const before = om[collection] ?? {};
    const after = nm[collection] ?? {};
    for (const [key, entry] of Object.entries(after)) {
      const o = before[key];
      if (!o) {
        lines.push(`+ ${what} ${key} ("${entry.label}", ${fieldsOf(entry).length} fields)`);
        continue;
      }
      if (o.label !== entry.label) lines.push(`~ ${what} ${key}: label "${o.label}" → "${entry.label}"`);
      if (collection === 'pageTypes') {
        if (JSON.stringify(o.children) !== JSON.stringify(entry.children)) lines.push(`~ ${what} ${key}: the page types it can hold changed`);
        if (o.maxCount !== entry.maxCount) lines.push(`~ ${what} ${key}: at most ${o.maxCount ?? 'any number of'} → ${entry.maxCount ?? 'any number of'} pages`);
      }
      compareFields(`${prefix}:${key}`, fieldsOf(o), fieldsOf(entry), lines);
    }
    for (const [key, entry] of Object.entries(before)) if (!after[key]) lines.push(`- ${what} ${key} ("${entry.label}")`);
  }
  for (const [key, b] of Object.entries(nm.blockTypes ?? {})) {
    const o = om.blockTypes?.[key];
    if (!o) lines.push(`+ block type ${key} ("${b.label}")`);
    else {
      if (o.label !== b.label) lines.push(`~ block type ${key}: label "${o.label}" → "${b.label}"`);
      if (o.kind !== b.kind) lines.push(`~ block type ${key}: kind ${o.kind} → ${b.kind}`);
      compareFields(`block:${key}`, o.fields, b.fields, lines);
    }
  }
  for (const key of Object.keys(om.blockTypes ?? {})) if (!nm.blockTypes?.[key]) lines.push(`- block type ${key}`);
  compareNamed('admin screen', op.starterScreens, np.starterScreens, lines);
  for (const [name, on] of Object.entries(np.features ?? {})) {
    if (op.features && Boolean(op.features[name]) !== Boolean(on)) lines.push(`~ ${name}: ${on ? 'now on' : 'now off'}`);
  }
  if (JSON.stringify(op.languages) !== JSON.stringify(np.languages)) lines.push(`~ languages ${JSON.stringify(op.languages?.all ?? null)} → ${JSON.stringify(np.languages?.all ?? null)}`);
  if (op.staging !== np.staging) lines.push(`~ site status ${op.staging ? 'staging' : 'live'} → ${np.staging ? 'staging' : 'live'}`);
  compareNamed('group', (op.groups ?? []).map((g) => g.name), (np.groups ?? []).map((g) => g.name), lines);
  for (const group of ['uploads', 'limits']) {
    for (const [key, value] of Object.entries(np[group] ?? {})) {
      const old = op[group]?.[key] ?? null;
      if (JSON.stringify(old) !== JSON.stringify(value ?? null)) lines.push(`~ ${group} ${key}: ${JSON.stringify(old)} → ${JSON.stringify(value ?? null)}`);
    }
  }
  return lines;
}
