/**
 * `kit check`: builds the guide and checks it covers what it must, matches the admin, and
 * publishes nothing private.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { parseArgs } from 'node:util';
import { KitError, loadConfig, ROOT } from '../lib/config.mjs';
import { articleProblems } from '../lib/articles.mjs';
import { privacyProblems, readBuiltSite, resolveLink } from '../lib/built-site.mjs';
import { checkCoverage, editorSectionProblems, fieldsNotShown, requiredItems, unverifiedVersions } from '../lib/coverage.mjs';
import { fieldsOf } from '../lib/discover.mjs';
import { FILE as COVERAGE, loadChecklist, loadDiscovery } from './coverage.mjs';

export const summary = 'Build the guide and check coverage, fields, screenshots, links and privacy.';
export const usage = `Usage: npm run check [-- --no-build]

First reads the articles for mistakes the build reports badly: components used without an
import, frontmatter YAML can't read, and <Fields> tables that name a page type, snippet,
setting, block, tab or field the website doesn't have. Then builds the guide (npm run build),
and checks:
  coverage     every item in coverage.json for this site is documented (on a page that
               exists) or has a reason; nothing is left "todo"   (npm run coverage)
  editor       the article of each documented page type shows its editor in a section near
               the top that links to the editing screens at a glance, and they link back to
               it; warns when that section comes after others
  fields       every field of a documented page type, snippet, setting or block is in a
               <Fields> table, or listed under "fields" in coverage.json with a reason
  screenshots  none still to take; warns about ones taken from another Wagtail version or
               website commit than discovery found
  links        every link inside the guide reaches a page and anchor that exist
  privacy      no email address (except guide.config.json's contact and privacy.allow), API
               token, private key or localhost address on any page
  versions     warns when guide.config.json's "documented" differs from what discovery found

Exits with 1 when anything fails. --no-build checks the last build in dist/.`;

const DIST = join(ROOT, 'dist');

/** The guide's own Astro, from its node_modules. */
function astroBin() {
  const pkg = join(ROOT, 'node_modules', 'astro', 'package.json');
  if (!existsSync(pkg)) throw new KitError("The guide's packages aren't installed. Run: npm install");
  const { bin } = JSON.parse(readFileSync(pkg, 'utf8'));
  return join(dirname(pkg), typeof bin === 'string' ? bin : bin.astro);
}

/**
 * How to table the missing fields that sit in a page tab Wagtail doesn't show (the go-live and
 * expiry dates, in the Status panel's dialog), which a <Fields tab="…"> for the visible tabs
 * never includes. Empty when none is missing.
 */
export function hiddenTabHint(model, missing) {
  const hidden = new Map();
  for (const p of Object.values(model?.pageTypes ?? {})) for (const f of fieldsOf(p)) if (f.hiddenTab && !hidden.has(f.name)) hidden.set(f.name, f);
  const names = [...new Set(missing.map((key) => key.split('.').at(-1)))].filter((name) => hidden.has(name));
  if (!names.length) return '';
  const { hiddenTab, group } = hidden.get(names[0]);
  const where = group ? `the "${group}" dialog` : 'a dialog';
  return `. ${names.join(', ')} ${names.length === 1 ? 'is' : 'are'} in ${where}, not a tab: <Fields pageType="*" tab="${hiddenTab}" /> tables ${names.length === 1 ? 'it' : 'them'} for every page type`;
}

export async function run(args) {
  const { values } = parseArgs({ args, options: { 'no-build': { type: 'boolean' } } });
  const config = loadConfig();
  const errors = [];
  const warnings = [];
  const report = (group, list, into) => list.forEach((line) => into.push(`${group}: ${line}`));

  const { model, profile } = loadDiscovery();
  const sourceProblems = articleProblems(ROOT, model);
  if (sourceProblems.length) {
    console.log(`The articles won't build:\n${sourceProblems.map((p) => `  ${p}`).join('\n')}`);
    return 1;
  }

  if (!values['no-build']) {
    console.log('Building the guide…');
    const result = spawnSync(process.execPath, [astroBin(), 'build'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 256 << 20 });
    const output = `${result.stdout}\n${result.stderr}`;
    if (result.status !== 0) {
      const tail = output.split('\n').filter((l) => !/^\s+at /.test(l)).slice(-15).join('\n');
      console.log(`\nThe build failed:\n${tail}`);
      return 1;
    }
  }
  const pages = readBuiltSite(DIST);
  if (!pages) {
    console.log('No dist/ to check: run without --no-build.');
    return 1;
  }

  const checklist = loadChecklist();
  const required = requiredItems({ checklist, model, profile });
  report('versions', unverifiedVersions(checklist.verified, profile), warnings);
  const coverage = existsSync(COVERAGE) ? JSON.parse(readFileSync(COVERAGE, 'utf8')) : null;
  if (!coverage) errors.push('coverage: no coverage.json yet (npm run coverage makes it)');
  else {
    const result = checkCoverage({ coverage, required, resolve: (href) => resolveLink(pages, href) });
    report('coverage', result.errors, errors);
    report('coverage', result.warnings, warnings);
    const editor = editorSectionProblems({ model, coverage, pages });
    report('editor', editor.errors, errors);
    report('editor', editor.warnings, warnings);
  }

  // <Fields> tables carry the coverage id of what they show (data-item); row tables don't count
  const shown = new Set();
  for (const page of pages.values()) {
    for (const t of page.tables) {
      if (t.rows || !t.item) continue;
      for (const f of t.fields) shown.add(`${t.item}.${f}`);
    }
  }
  if (coverage) {
    const missing = fieldsNotShown({ model, coverage, shown });
    if (missing.length) {
      errors.push(
        `fields: ${missing.length} fields of documented parts are in no <Fields> table and not excused under "fields" in coverage.json: ${missing.slice(0, 12).join(', ')}${missing.length > 12 ? ', …' : ''}${hiddenTabHint(model, missing)}`,
      );
    }
  }

  const record = existsSync(join(ROOT, 'src', 'assets', 'screens', 'screens.json')) ? JSON.parse(readFileSync(join(ROOT, 'src', 'assets', 'screens', 'screens.json'), 'utf8')) : {};
  const missingShots = new Set();
  const oldShots = new Set();
  for (const [route, page] of pages) {
    for (const s of page.screens) {
      if (s.missing) missingShots.add(`${s.name} (on ${route})`);
      else {
        const r = record[s.name];
        if (r && (r.wagtail !== profile.wagtail || r.siteCommit !== profile.siteCommit)) oldShots.add(`${s.name} (Wagtail ${r.wagtail}, ${String(r.siteCommit).slice(0, 7)})`);
      }
    }
  }
  report('screenshots', [...missingShots].map((s) => `still to take: ${s}`), errors);
  if (oldShots.size) {
    warnings.push(
      `screenshots: ${oldShots.size} taken from another version than Wagtail ${profile.wagtail} at ${String(profile.siteCommit).slice(0, 7)}: ${[...oldShots].slice(0, 6).join(', ')}${oldShots.size > 6 ? ', …' : ''} (npm run shots)`,
    );
  }

  const broken = new Set();
  for (const [route, page] of pages) {
    for (const href of page.links) {
      const problem = resolveLink(pages, href, route);
      if (problem) broken.add(`${route} → ${href}: ${problem}`);
    }
  }
  report('links', [...broken], errors);

  const allow = [...config.privacy.allow, ...(/@/.test(config.contact) ? [config.contact] : [])];
  report('privacy', privacyProblems(pages, allow), errors);

  const { documented } = config;
  if (documented.wagtail !== profile.wagtail || documented.siteCommit !== profile.siteCommit || (documented.starter ?? null) !== (profile.starter ?? null)) {
    const says = `Wagtail ${documented.wagtail ?? '(not set)'}, starter ${documented.starter ?? '(not set)'}, at ${documented.siteCommit?.slice(0, 7) ?? '(not set)'}`;
    const found = `Wagtail ${profile.wagtail}, starter ${profile.starter ?? '(none)'}, at ${String(profile.siteCommit).slice(0, 7)}`;
    warnings.push(`versions: guide.config.json says the guide documents ${says}; discovery found ${found}. Set "documented" once the guide describes it.`);
  }

  for (const w of warnings) console.log(`warning  ${w}`);
  for (const e of errors) console.log(`FAIL     ${e}`);
  console.log(
    errors.length
      ? `\n${errors.length} problems, ${warnings.length} warnings. The guide isn't ready.`
      : `\nAll checks pass (${pages.size} pages, ${required.length} coverage items)${warnings.length ? `, with ${warnings.length} warnings` : ''}.`,
  );
  return errors.length ? 1 : 0;
}
