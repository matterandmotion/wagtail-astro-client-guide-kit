/**
 * `kit sample export`: makes the guide's sample content (sample/content.json and sample/media/)
 * from the developer's local database of the website, so the screenshots show the client's real
 * content. The database is never written: a SQLite file is copied with SQLite's backup API (one
 * read-only read) and the copy is read; a PostgreSQL database is read in a read-only transaction.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { KitError, loadConfig, ROOT } from '../lib/config.mjs';
import { errorTail, pythonOf, readKitJson, runPython } from '../lib/backend.mjs';
import { PATHS, backendEnv, ensureSite, siteState } from '../lib/local-site.mjs';
import {
  DATABASE_ENV,
  PEOPLE_WORDS,
  backupSqlite,
  databaseCandidates,
  databaseSource,
  exportBootstrap,
  fileFacts,
  findMedia,
  imageFields,
  isSqliteFile,
  personalData,
  reviewHints,
  safeMediaName,
  shrinkImage,
  updateRecords,
} from '../lib/sample.mjs';
import { samplePaths } from '../lib/seed.mjs';
import { checkRepo, resolveCommit } from '../lib/site-repo.mjs';

const EXPORT_SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '..', 'lib', 'sample-export.py');

export const summary = 'export: sample/content.json from a local database of the website (npm run sample:export).';
export const usage = `Usage: npm run sample:export -- [options]

Makes the guide's sample content from the developer's local database of the website, so
screenshots show the client's real content. The website's own code (the local copy's backend, at
site.ref) reads it. Writes sample/content.json (Django fixtures: content only) and sample/media/
(the files it uses, images made smaller), replacing both; sample/local-data.py stays. Then run
npm run site, which rebuilds the local copy with it.

Options:
  --database <db>    the database to read:
                     - a SQLite file, relative to the website repo or absolute (the starter's
                       local database is backend/db.sqlite3). It's copied first, with SQLite's
                       backup API in one read-only read, so the copy is whole even while the
                       website's server writes to it; only the copy is read (and migrated, when
                       it's behind the website's code).
                     - a PostgreSQL database on this machine: postgresql://localhost/<name>
                       (user, password and port in the address if it needs them). It's read in
                       a read-only transaction.
                     Without it, the kit only lists the SQLite files it finds and changes
                     nothing: ask the developer which database to use, and whether it holds
                     data copied from the live site.
  --skip <a,b>       leave these out: app.Model labels (pages.Person) or whole apps
  --include <a,b>    keep models the kit leaves out because their names look like people's
                     data (submissions, orders, messages, bookings…), after checking they
                     hold none
  --uploads <dir>    a folder holding the media files (relative to the website repo, or
                     absolute), when they aren't all in its backend/media/: a copy of the
                     site's R2 bucket, say. Files are looked for there first.
  --limit <n>        keep at most n pages of each page type, n of each snippet and n images
                     (plus their translations, their pages' parents and everything they use)
  --max-size <px>    the longest side of images in sample/media (default 1600: screenshots
                     are taken at twice an 800 px column)
  --keep-drafts      keep unpublished pages and snippets too (default: published only)

Always left out: users, groups, sessions, form submissions, revisions, log entries, comments,
workflows and their states, page subscriptions, locks, privacy settings, renditions, embeds,
the search and reference indexes, and the starter's snapshots and deployments. Links to them
are emptied (a page's owner, an image's uploader). Pages below a page that's left out go with it.
Documents come along only when kept content uses them.
Check the review list at the end: anything personal must come out of sample/content.json.`;

const log = (line) => console.log(line);
const mb = (bytes) => `${(bytes / 1e6).toFixed(1)} MB`;
const list = (value) => (value ?? '').split(',').map((s) => s.trim()).filter(Boolean);
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The local copy's backend at the guide's site.ref: the website's own code reads the database. */
async function ensureBackend(config, commit) {
  const state = siteState(config);
  if (state?.commit === commit && existsSync(join(PATHS.backend, 'manage.py')) && existsSync(pythonOf(PATHS.backend))) return;
  log("The export runs with the website's own code: setting up the local copy first (as npm run site does)");
  await ensureSite(config);
}

/** Lists the SQLite files in the website repo, and how to choose. Changes nothing. */
function listCandidates(repo) {
  const candidates = databaseCandidates(repo);
  const rows = candidates.map((c) => `  ${c.rel}  (${mb(c.size)}, changed ${c.mtime.toISOString().slice(0, 16).replace('T', ' ')} UTC)`).join('\n');
  log(
    candidates.length
      ? `SQLite databases in the website repo, newest first:\n${rows}\n`
      : 'Found no SQLite database in the website repo (the starter keeps its local one in backend/db.sqlite3).\n',
  );
  log(
    "Ask the developer which database holds the site's content, and whether it holds data copied from the live site (users, form submissions). Then run:\n" +
      '  npm run sample:export -- --database <file>\n' +
      'or, for a PostgreSQL database on this machine:\n' +
      '  npm run sample:export -- --database postgresql://localhost/<name>',
  );
}

/** Explains what the export script answered instead of a sample. */
function exportError(result, source, ref) {
  if (result.error === 'not-wagtail') return new KitError(`${source} isn't a database of a Wagtail site (it has no pages table). Ask the developer which database the website uses locally.`);
  if (result.error === 'behind') {
    const names = result.behind.slice(0, 5).join(', ') + (result.behind.length > 5 ? '…' : '');
    return new KitError(
      `${source} is ${plural(result.behind.length, 'migration')} behind the website at site.ref (${ref}): ${names}. ` +
        "The kit doesn't migrate a PostgreSQL database. Ask the developer to run manage.py migrate on it, or set site.ref in guide.config.json to the commit the database matches.",
    );
  }
  return new KitError(result.message ?? `sample-export.py answered: ${JSON.stringify(result)}`);
}

export async function run(args) {
  const { positionals, values } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      database: { type: 'string' },
      uploads: { type: 'string' },
      limit: { type: 'string' },
      'max-size': { type: 'string' },
      'keep-drafts': { type: 'boolean' },
      skip: { type: 'string' },
      include: { type: 'string' },
    },
  });
  if ((positionals[0] ?? 'export') !== 'export') throw new KitError(`Unknown action "${positionals[0]}". ${usage}`);
  const limit = values.limit === undefined ? undefined : Number(values.limit);
  if (limit !== undefined && !(Number.isInteger(limit) && limit > 0)) throw new KitError('--limit must be a whole number above 0.');
  const maxSize = values['max-size'] === undefined ? 1600 : Number(values['max-size']);
  if (!(Number.isInteger(maxSize) && maxSize >= 200)) throw new KitError('--max-size must be a whole number of pixels, 200 or more.');

  const config = loadConfig();
  const { repo } = config.site;
  checkRepo(repo);
  const commit = resolveCommit(repo, config.site.ref);

  // 1. the database to read: never chosen for the developer, never written
  if (!values.database) {
    listCandidates(repo);
    return 0;
  }
  const source = databaseSource(values.database, repo);
  const work = join(PATHS.dir, 'export');
  rmSync(work, { recursive: true, force: true });
  mkdirSync(work, { recursive: true });
  try {
    const written = await exportSample({ config, repo, commit, source, work, values, limit, maxSize });
    // 5. what was written, and what to review
    report({ ...written, maxSize, limit, values, ref: config.site.ref });
  } finally {
    // the copy of the developer's database goes, whatever happened
    rmSync(work, { recursive: true, force: true });
  }
  return 0;
}

/** Steps 1 to 4: reads the database, writes sample/; returns what the report needs. */
async function exportSample({ config, repo, commit, source, work, values, limit, maxSize }) {
  let database;
  let shown;
  if (source.kind === 'sqlite') {
    if (!existsSync(source.file)) throw new KitError(`No database at ${source.file}.`);
    if (!isSqliteFile(source.file)) throw new KitError(`${source.file} isn't a SQLite database.`);
    shown = relative(repo, source.file).startsWith('..') ? source.file : relative(repo, source.file);
  } else shown = source.shown;

  // 2. read it with the website's own models, after copying a SQLite file with the local
  // copy's Python
  await ensureBackend(config, commit);
  if (source.kind === 'sqlite') {
    const copy = join(work, basename(source.file));
    const { bytes, ms } = await backupSqlite({ backendDir: PATHS.backend, env: backendEnv(config), file: source.file, target: copy });
    log(`Copied ${shown} (${mb(bytes)}) with SQLite's backup API, in one ${ms} ms read; reading the copy`);
    database = { ENGINE: 'django.db.backends.sqlite3', NAME: copy };
  } else {
    log(`Reading ${shown} in a read-only transaction`);
    database = source.settings;
  }
  const optionsFile = join(work, 'options.json');
  const recordsFile = join(work, 'records.json');
  writeFileSync(
    optionsFile,
    JSON.stringify({ keepDrafts: Boolean(values['keep-drafts']), limit: limit ?? null, skip: list(values.skip), include: list(values.include), peopleWords: [...PEOPLE_WORDS], migrate: source.kind === 'sqlite' }),
  );
  const { stdout, stderr, code } = await runPython({
    backendDir: PATHS.backend,
    env: { ...backendEnv(config), [DATABASE_ENV]: JSON.stringify(database) },
    args: ['-c', exportBootstrap(), EXPORT_SCRIPT, optionsFile, recordsFile],
    timeoutMs: 1_800_000,
  });
  if (code !== 0) {
    const tail = errorTail(`${stdout}\n${stderr}`);
    const hint = /no such (table|column)|does not exist|UndefinedTable|UndefinedColumn/.test(tail)
      ? `\nThe database doesn't match the website at site.ref (${config.site.ref}). Set site.ref in guide.config.json to the commit the database matches, or ask the developer to migrate it.`
      : /password authentication|connection refused|could not connect|role .* does not exist/i.test(tail)
        ? '\nCheck the address: user, password, port and database name.'
        : '';
    throw new KitError(`Reading ${shown} failed:\n${tail}${hint}`);
  }
  const result = readKitJson(stdout, 'sample-export.py');
  if (result.error) throw exportError(result, shown, config.site.ref);
  const records = JSON.parse(readFileSync(recordsFile, 'utf8'));

  // 3. the files kept content uses, images made smaller
  let sharp = null;
  try {
    sharp = (await import('sharp')).default;
  } catch {
    log('note: sharp is not installed (npm install); images are copied at full size.');
  }
  const mediaRoot = isAbsolute(result.mediaRoot) ? result.mediaRoot : join(repo, 'backend', result.mediaRoot);
  const dirs = [...(values.uploads ? [resolve(repo, values.uploads)] : []), mediaRoot];
  const stage = join(work, 'sample');
  const written = new Map();
  const missing = [];
  const updates = [];
  let before = 0;
  let after = 0;
  for (const file of result.files) {
    const name = safeMediaName(file.name);
    const from = name && findMedia(name, dirs);
    if (!from) {
      missing.push(file);
      continue;
    }
    if (!written.has(name)) {
      const target = join(stage, 'media', name);
      mkdirSync(dirname(target), { recursive: true });
      const facts = file.kind === 'image' ? await shrinkImage(sharp, from, target, maxSize) : { ...copyAs(from, target), width: null, height: null };
      before += statSync(from).size;
      after += facts.size;
      written.set(name, facts);
    }
    if (file.kind === 'image') updates.push({ model: file.model, pk: file.pk, fields: imageFields(file, written.get(name)) });
  }
  const missingImages = missing.filter((f) => f.kind === 'image');
  if (missingImages.length) {
    const names = missingImages.slice(0, 8).map((f) => `  ${f.title ? `"${f.title}" ` : ''}${f.name}`).join('\n');
    throw new KitError(
      `${plural(missingImages.length, "image's file wasn't", "images' files weren't")} found in ${dirs.join(' or ')}:\n${names}${missingImages.length > 8 ? '\n  …' : ''}\n` +
        'An image without its file breaks the admin and the website in the local copy. Ask the developer for the files: point --uploads at a folder that holds them ' +
        '(the site\'s media folder, or a copy of its R2 bucket), or have them deleted from that database. Nothing was written.',
    );
  }
  updateRecords(records, updates);

  // 4. sample/content.json and sample/media/, replaced together
  writeFileSync(join(stage, 'content.json'), `${JSON.stringify(records, null, 2)}\n`);
  const paths = samplePaths(ROOT);
  mkdirSync(paths.dir, { recursive: true });
  rmSync(paths.media, { recursive: true, force: true });
  rmSync(paths.content, { force: true });
  renameSync(join(stage, 'content.json'), paths.content);
  if (existsSync(join(stage, 'media'))) renameSync(join(stage, 'media'), paths.media);
  return { result, records, written, missing, before, after, sharp };
}

/** Copies a file as it is; returns its size and SHA-1. */
function copyAs(from, target) {
  copyFileSync(from, target);
  return fileFacts(target);
}

const KIND_WORDS = [
  ['page', 'page'],
  ['snippet', 'snippet'],
  ['setting', 'setting'],
  ['image', 'image'],
  ['document', 'document'],
  ['collection', 'collection'],
  ['tag', 'tag'],
  ['locale', 'locale'],
  ['site', 'site'],
  ['redirect', 'redirect'],
  ['other', 'other row'],
];

function report({ result, records, written, missing, before, after, maxSize, limit, values, ref, sharp }) {
  const kinds = KIND_WORDS.filter(([k]) => result.kinds[k]).map(([k, word]) => plural(result.kinds[k], word)).join(', ');
  log(`\nWrote sample/content.json: ${kinds || 'no content'} (${plural(result.records, 'record')})`);
  if (result.migrated) log(`  the copy was ${plural(result.migrated, 'migration')} behind the website at ${ref}: migrated the copy (the developer's database is unchanged)`);
  if (result.ahead.length) log(`  note: the database has ${plural(result.ahead.length, 'migration')} the website at ${ref} doesn't (${result.ahead.slice(0, 3).join(', ')}${result.ahead.length > 3 ? '…' : ''}): what they added isn't in the sample`);
  const byVerdict = (verdict) => result.leftOut.filter((m) => m.verdict === verdict);
  const reasons = new Map();
  for (const m of byVerdict('left')) reasons.set(m.reason, [...(reasons.get(m.reason) ?? []), `${m.model} ${m.rows}`]);
  if (reasons.size) {
    log('  left out (people, history and what the local copy makes itself):');
    for (const [reason, models] of reasons) log(`    ${reason}: ${models.join(', ')}`);
  }
  const people = byVerdict('people');
  if (people.length) log(`  left out because they look like people's data: ${people.map((m) => `${m.model} (${m.rows}, ${m.reason})`).join(', ')}; --include <app.Model> keeps one after checking it holds none`);
  const skipped = byVerdict('skip');
  if (skipped.length) log(`  left out with --skip: ${skipped.map((m) => `${m.model} ${m.rows}`).join(', ')}`);
  if (result.drafts) log(`  left out ${plural(result.drafts, 'unpublished page or snippet', 'unpublished pages and snippets')}${values['keep-drafts'] ? '' : ' (--keep-drafts keeps them)'}`);
  if (result.underDropped) log(`  left out ${plural(result.underDropped, 'page')} below pages that were left out`);
  if (result.unknownPageTypes) log(`  left out ${plural(result.unknownPageTypes, 'page')} whose page type the website's code no longer has`);
  if (limit) log(`  --limit ${limit}: left out ${result.limited}; kept ${result.added} more because kept content uses them`);
  const cascaded = Object.entries(result.cascaded);
  if (cascaded.length) log(`  also left out what belonged to those: ${cascaded.map(([m, n]) => `${m} ${n}`).join(', ')}`);
  if (result.unusedDocuments) log(`  left out ${plural(result.unusedDocuments, 'document')} that kept content doesn't use`);
  if (result.blanked.length) log(`  emptied fields that look like keys or passwords: ${result.blanked.join(', ')}`);
  if (result.dangling.length) log(`  ${plural(result.dangling.length, 'link')} in kept content point at things that aren't in the sample (they show as missing in the local copy): ${result.dangling.slice(0, 3).join('; ')}${result.dangling.length > 3 ? '…' : ''}`);
  if (result.unreadable) log(`  warning: ${plural(result.unreadable, 'field')} held blocks the website's code can't read; links in them weren't followed`);

  log(`Wrote sample/media/: ${plural(written.size, 'file')}, ${mb(after)} (from ${mb(before)}${sharp ? `; images at most ${maxSize} px, metadata removed` : ''})`);
  if (after > 50e6) log("  that's a lot for a git repo; --limit <n> keeps fewer pages, snippets and images");
  if (missing.length) {
    log(`  ${plural(missing.length, "file wasn't", "files weren't")} found (the records stay; downloading them fails in the local copy): ${missing.slice(0, 5).map((f) => f.name).join(', ')}${missing.length > 5 ? '…' : ''} (point at their folder with --uploads)`);
  }
  const documents = result.files.filter((f) => f.kind === 'document');
  if (documents.length) {
    log('\nDocuments in the sample (kept content uses them). Check none is private:');
    for (const d of documents.slice(0, 30)) log(`  "${d.title}" ${d.name}`);
    if (documents.length > 30) log(`  … and ${documents.length - 30} more`);
  }

  const personal = personalData(records);
  if (personal.length) {
    log(`\nReview before committing: ${plural(personal.length, 'string looks', 'strings look')} like personal data. Remove or replace any that aren't public:`);
    for (const p of personal.slice(0, 30)) log(`  ${p.where}: ${p.kind} ${p.value}`);
    if (personal.length > 30) log(`  … and ${personal.length - 30} more`);
  } else log('\nNo email addresses or phone numbers found. Still read sample/content.json for anything private before committing.');
  const hints = reviewHints(records);
  if (hints.length) {
    log("\nAlso check (remove what the guide doesn't need):");
    for (const h of hints.slice(0, 30)) log(`  ${h}`);
  }
  log('\nNext: npm run site (rebuilds the local copy with this sample)');
}
