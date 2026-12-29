/**
 * `kit discover`: reads the local copy's admin from inside its backend (kit/lib/discover.py) and
 * writes src/data/site/model.json and profile.json, then says what changed since the last time.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { readKitJson } from '../lib/backend.mjs';
import { KitError, loadConfig, ROOT } from '../lib/config.mjs';
import { buildModel, buildProfile, compareDiscoveries, fieldsOf } from '../lib/discover.mjs';
import { runDjangoScript, siteState } from '../lib/local-site.mjs';

export const summary = "Read the local copy's admin into src/data/site/ and say what changed.";
export const usage = `Usage: npm run discover [-- --json]

Reads the local copy of the website (make it with npm run site; it needn't be running) from
inside its backend, and writes:

  src/data/site/model.json    every page type, snippet, setting and block type, with each tab
                              and field as the admin shows it: label, kind, required, help
                              text, choices, rows, what a chooser picks, the blocks offered
  src/data/site/profile.json  the Wagtail, Django and starter versions, the website commit,
                              languages, what the admin has switched on (forms, workflows,
                              comments, redirects…), groups and their permissions, upload
                              limits, the admin menu and the starter's screens, staging or live

Then lists what changed since the files were last written (+ added, - removed, ~ changed), so
the articles that describe those parts can be updated. Never stores people or content.

--json  print the changes as JSON instead`;

export const DATA_DIR = join(ROOT, 'src', 'data', 'site');
const FILES = { model: join(DATA_DIR, 'model.json'), profile: join(DATA_DIR, 'profile.json') };
const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '..', 'lib', 'discover.py');

const readJson = (file) => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null);
const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export async function run(args) {
  const { values } = parseArgs({ args, options: { json: { type: 'boolean' } } });
  const config = loadConfig();
  const state = siteState(config);
  if (!state?.ready) throw new KitError("There's no local copy of the website yet, or its setup didn't finish. Make it with: npm run site");

  const raw = readKitJson(await runDjangoScript(config, SCRIPT, [], { timeoutMs: 180_000 }), 'discover.py');
  const model = buildModel(raw);
  const profile = buildProfile(raw, model, { commit: state.commit ?? null });
  const before = { model: readJson(FILES.model), profile: readJson(FILES.profile) };
  const changes = compareDiscoveries(before, { model, profile });

  mkdirSync(DATA_DIR, { recursive: true });
  writeFileSync(FILES.model, `${JSON.stringify(model, null, 2)}\n`);
  writeFileSync(FILES.profile, `${JSON.stringify(profile, null, 2)}\n`);
  const problems = (raw.errors ?? []).map((e) => `couldn't read the edit form of ${e}`);

  if (values.json) {
    console.log(JSON.stringify({ first: !before.model, changes, problems }, null, 2));
    return problems.length ? 1 : 0;
  }
  const fields = (collection) => Object.values(model[collection]).reduce((n, entry) => n + fieldsOf(entry).length, 0);
  console.log(`Wagtail ${profile.wagtail}${profile.starter ? ` (starter ${profile.starter})` : ''}, website ${String(profile.siteCommit).slice(0, 12)}`);
  console.log(
    `${count(profile.pageTypes.length, 'page type')} (${fields('pageTypes')} fields), ${count(profile.snippets.length, 'snippet')}, ` +
      `${count(profile.settings.length, 'setting')}, ${count(Object.keys(model.blockTypes).length, 'block type')}`,
  );
  const on = Object.entries(profile.features).filter(([, v]) => v).map(([k]) => k);
  console.log(`Languages: ${profile.languages ? profile.languages.all.join(', ') : 'one'}; status: ${profile.staging === null ? 'unknown' : profile.staging ? 'staging' : 'live'}`);
  console.log(`Switched on: ${on.join(', ') || 'nothing'}`);
  if (profile.starterScreens.length) console.log(`Screens from the starter or the site: ${profile.starterScreens.join(', ')}`);
  console.log(`Wrote ${relative(ROOT, FILES.model)} and ${relative(ROOT, FILES.profile)}`);
  if (!before.model) console.log('First discovery: nothing to compare with.');
  else if (!changes.length) console.log('No changes since the last discovery.');
  else console.log(`\nChanges since the last discovery:\n${changes.map((l) => `  ${l}`).join('\n')}`);

  const { documented } = config;
  if (documented.wagtail && documented.wagtail !== profile.wagtail) console.log(`\nnote: the guide describes Wagtail ${documented.wagtail}; the local copy runs ${profile.wagtail}.`);
  if (documented.starter && documented.starter !== profile.starter) console.log(`note: the guide describes starter ${documented.starter}; the local copy has ${profile.starter ?? 'none'}.`);
  if (problems.length) {
    console.log(`\nSome parts couldn't be read, so their fields are missing from model.json:\n${problems.map((p) => `  ${p}`).join('\n')}`);
    console.log("Tell the developer: it's an unusual edit form the kit doesn't understand yet.");
    return 1;
  }
  return 0;
}
