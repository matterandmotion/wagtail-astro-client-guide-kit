/**
 * The parts of `npm run sample:export` that don't need the website: where the database to read
 * is, how the kit's Python is pointed at it, making images smaller, and what to review. The export
 * itself runs in the local copy's backend (kit/lib/sample-export.py), so the website's own models
 * read the developer's database.
 */
import { createHash } from 'node:crypto';
import { closeSync, copyFileSync, existsSync, openSync, readdirSync, readFileSync, readSync, statSync } from 'node:fs';
import { dirname, extname, isAbsolute, join, posix, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { KitError } from './config.mjs';
import { DJANGO_BOOTSTRAP, errorTail, readKitJson, runPython } from './backend.mjs';

/** The environment variable that carries the database settings to the export (as JSON). */
export const DATABASE_ENV = 'KIT_SAMPLE_DATABASE';

/**
 * The kit's Django bootstrap, with DATABASES pointed at the database to read before
 * django.setup(), so nothing the site's settings name is ever opened. Routers go too: every
 * query goes to that one database.
 */
export function exportBootstrap(bootstrap = DJANGO_BOOTSTRAP) {
  const setup = 'django.setup()';
  if (bootstrap.split(setup).length !== 2) {
    throw new KitError("The kit's Django bootstrap (kit/lib/backend.mjs) changed: sample:export can't point it at the database to read. Update kit/lib/sample.mjs.");
  }
  const override = [
    'from django.conf import settings as _kit_settings',
    `_kit_settings.DATABASES = {"default": json.loads(os.environ["${DATABASE_ENV}"])}`,
    '_kit_settings.DATABASE_ROUTERS = []',
    '',
  ].join('\n');
  return bootstrap.replace(setup, `${override}${setup}`);
}

const LOCAL_HOSTS = new Set(['', 'localhost', '127.0.0.1', '::1', '[::1]']);

/**
 * Django's settings for a PostgreSQL database on this machine, from a postgresql:// URL. Every
 * transaction is read-only (the server refuses writes), and the export also reads in a read-only
 * transaction. A socket folder can be given as the host (postgresql://%2Fvar%2Frun%2Fpostgresql/db)
 * or as ?host=/var/run/postgresql. A password in the URL is used for this read only.
 * @returns {{ settings: object, shown: string }}
 */
export function postgresSettings(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new KitError(`--database: "${url}" isn't a postgresql:// address.`);
  }
  if (!/^postgres(ql)?:$/.test(parsed.protocol)) throw new KitError(`--database: "${url}" isn't a postgresql:// address.`);
  for (const key of parsed.searchParams.keys()) {
    if (key !== 'host') throw new KitError(`--database: the kit only understands ?host= in a PostgreSQL address, not ?${key}=.`);
  }
  const host = parsed.searchParams.get('host') ?? decodeURIComponent(parsed.hostname);
  if (!LOCAL_HOSTS.has(host) && !host.startsWith('/')) {
    throw new KitError(`--database: ${host} isn't this machine. The kit only reads a PostgreSQL database on localhost (or its socket); copy the live database into a local one first.`);
  }
  const name = decodeURIComponent(parsed.pathname.replace(/^\//, ''));
  if (!name || name.includes('/')) throw new KitError('--database: name the database in the address, like postgresql://localhost/<name>.');
  const shown = new URL(url);
  if (shown.password) shown.password = '***';
  return {
    settings: {
      ENGINE: 'django.db.backends.postgresql',
      NAME: name,
      USER: decodeURIComponent(parsed.username),
      PASSWORD: decodeURIComponent(parsed.password),
      HOST: host === '[::1]' ? '::1' : host,
      PORT: parsed.port,
      OPTIONS: { options: '-c default_transaction_read_only=on' },
    },
    shown: shown.toString(),
  };
}

/**
 * What --database names: a SQLite file (relative to the website repo, or absolute) or a
 * PostgreSQL database on this machine.
 * @returns {{ kind: 'sqlite', file: string } | { kind: 'postgresql', settings: object, shown: string }}
 */
export function databaseSource(value, repo) {
  if (/^postgres(ql)?:\/\//i.test(value)) return { kind: 'postgresql', ...postgresSettings(value) };
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) throw new KitError(`--database: the kit reads SQLite files and PostgreSQL databases on this machine, not ${value.split(':')[0]}.`);
  return { kind: 'sqlite', file: isAbsolute(value) ? value : resolve(repo, value) };
}

/** True when the file starts like a SQLite database. */
export function isSqliteFile(file) {
  let fd;
  try {
    fd = openSync(file, 'r');
    const header = Buffer.alloc(16);
    readSync(fd, header, 0, 16, 0);
    return header.toString('latin1') === 'SQLite format 3\u0000';
  } catch {
    return false;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

/** SQLite databases in the website repo's usual places, newest first. */
export function databaseCandidates(repo) {
  const found = [];
  for (const dir of ['backend', '.', 'backend/data', 'data']) {
    const full = join(repo, dir);
    if (!existsSync(full)) continue;
    for (const name of readdirSync(full)) {
      if (!/\.(sqlite3?|db)$/.test(name)) continue;
      const file = join(full, name);
      const s = statSync(file);
      if (s.isFile() && isSqliteFile(file)) found.push({ file, rel: relative(repo, file), size: s.size, mtime: s.mtime });
    }
  }
  return found.sort((a, b) => b.mtime - a.mtime);
}

export const SQLITE_BACKUP_SCRIPT = join(dirname(fileURLToPath(import.meta.url)), 'sqlite-backup.py');

/**
 * Copies a SQLite database to `target` (a new file) with SQLite's backup API
 * (kit/lib/sqlite-backup.py), run by the local copy's Python: one read through a read-only
 * connection, so the copy is consistent even while the website's server writes to the database,
 * and the database itself is never written. A plain file copy could catch a write halfway.
 * @returns {Promise<{ bytes: number, ms: number }>}
 */
export async function backupSqlite({ backendDir, env, file, target }) {
  // -I: only the standard library, nothing from the backend's folder or the environment
  const { stdout, stderr, code } = await runPython({ backendDir, env, args: ['-I', SQLITE_BACKUP_SCRIPT, file, target], timeoutMs: 600_000 });
  if (code !== 0) throw new KitError(`Copying ${file} with SQLite's backup API failed:\n${errorTail(`${stdout}\n${stderr}`)}`);
  return readKitJson(stdout, 'sqlite-backup.py');
}

/**
 * Words in a model's names that mean it holds what people sent or are: left out of samples by
 * default (sample-export.py gets this list). Pages, images, documents, collections, tags, sites
 * and redirects are content whatever they're called.
 */
export const PEOPLE_WORDS = new Set(
  ('submission submissions enquiry enquiries inquiry inquiries lead leads order orders booking bookings reservation reservations ' +
    'application applications applicant applicants subscriber subscribers subscription subscriptions signup signups registration ' +
    'registrations message messages payment payments invoice invoices ticket tickets response responses rsvp rsvps donation donations ' +
    'donor donors feedback user users profile profiles session sessions token tokens password passwords log logs audit').split(' '),
);

/** The lowercase words in names: CamelCase, snake_case and plain words (as sample-export.py splits them). */
export function nameWords(...names) {
  const words = new Set();
  for (const name of names) {
    for (const w of String(name ?? '').replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z]+/)) if (w) words.add(w);
  }
  return words;
}

/** True when a model's names look like people's data (form submissions, orders, messages…). */
export function looksLikePeopleData(...names) {
  return [...nameWords(...names)].some((w) => PEOPLE_WORDS.has(w));
}

/**
 * A storage path from the database (original_images/a.jpg), as a safe relative path, or null
 * when it could reach outside the media folder.
 */
export function safeMediaName(name) {
  if (typeof name !== 'string' || !name || name.includes('\0') || name.includes('\\')) return null;
  const normal = posix.normalize(name);
  if (normal.startsWith('/') || normal === '.' || normal.split('/').includes('..')) return null;
  return normal;
}

/**
 * Where a stored file is: the first of `dirs` that has it, under its storage path, or under
 * media/ (a copy of the starter's R2 bucket keeps files there).
 */
export function findMedia(name, dirs) {
  for (const dir of dirs) {
    for (const candidate of [join(dir, name), join(dir, 'media', name)]) {
      try {
        if (statSync(candidate).isFile()) return candidate;
      } catch {}
    }
  }
  return null;
}

/** A file's size and SHA-1, as Wagtail stores them (file_size, file_hash). */
export function fileFacts(file) {
  const bytes = readFileSync(file);
  return { size: bytes.length, hash: createHash('sha1').update(bytes).digest('hex') };
}

const RASTER = new Set(['.jpg', '.jpeg', '.png', '.webp', '.avif', '.tif', '.tiff']);

/**
 * Writes an image at most `maxSize` px on its longest side, turned upright and without its
 * metadata (camera, place, author). Other files (GIF, SVG), or all of them without sharp, are
 * copied as they are. Returns the new file's size and SHA-1 and, when it was re-encoded, its
 * width and height.
 */
export async function shrinkImage(sharp, source, target, maxSize) {
  const ext = extname(target).toLowerCase();
  if (!sharp || !RASTER.has(ext)) {
    copyFileSync(source, target);
    return { ...fileFacts(target), width: null, height: null };
  }
  let image = sharp(source, { failOn: 'none' }).rotate().resize({ width: maxSize, height: maxSize, fit: 'inside', withoutEnlargement: true });
  if (ext === '.jpg' || ext === '.jpeg') image = image.jpeg({ quality: 78, mozjpeg: true });
  else if (ext === '.png') image = image.png({ compressionLevel: 9 });
  else if (ext === '.webp') image = image.webp({ quality: 78 });
  else if (ext === '.avif') image = image.avif({ quality: 55 });
  const info = await image.toFile(target);
  return { ...fileFacts(target), width: info.width, height: info.height };
}

/**
 * An image's fixture fields once its file was written: its file's size and hash and, when it was
 * re-encoded, its width and height, with the focal point scaled along. `image` is what the
 * database had (width, height, focal: [x, y, width, height]).
 */
export function imageFields({ width, height, focal = [] }, facts) {
  const fields = { file_size: facts.size, file_hash: facts.hash };
  if (!facts.width || !facts.height) return fields;
  fields.width = facts.width;
  fields.height = facts.height;
  // the longest side, which turning an image upright doesn't change
  const before = Math.max(width || 0, height || 0);
  const scale = before ? Math.max(facts.width, facts.height) / before : 1;
  const [x, y, w, h] = focal;
  if ([x, y, w, h].every((v) => typeof v === 'number')) {
    fields.focal_point_x = Math.round(x * scale);
    fields.focal_point_y = Math.round(y * scale);
    fields.focal_point_width = Math.max(1, Math.round(w * scale));
    fields.focal_point_height = Math.max(1, Math.round(h * scale));
  }
  return fields;
}

/** Sets fields on fixture records, found by model and primary key. Returns how many were changed. */
export function updateRecords(records, updates) {
  let changed = 0;
  const byKey = new Map(records.map((r) => [`${r.model}\u0000${r.pk}`, r]));
  for (const { model, pk, fields } of updates) {
    const record = byKey.get(`${model}\u0000${pk}`);
    if (!record) continue;
    Object.assign(record.fields, fields);
    changed++;
  }
  return changed;
}

const EMAIL = /[\w.+-]+@[\w-]+(\.[\w-]+)+/g;
const PHONE = /(\+\d[\d\s().-]{7,}\d)/g;

/** Strings in the sample that look like personal data, for the agent to review. */
export function personalData(records) {
  const found = [];
  const walk = (value, where) => {
    if (typeof value === 'string') {
      for (const m of value.matchAll(EMAIL)) found.push({ where, kind: 'email', value: m[0] });
      for (const m of value.matchAll(PHONE)) found.push({ where, kind: 'phone', value: m[0].trim() });
    } else if (Array.isArray(value)) value.forEach((v) => walk(v, where));
    else if (value && typeof value === 'object') Object.values(value).forEach((v) => walk(v, where));
  };
  for (const r of records) for (const [field, value] of Object.entries(r.fields ?? {})) walk(value, `${r.model} ${r.pk} ${field}`);
  return found;
}

const TESTLIKE = /\b(test|tests|testing|beispiel|example|demo|dummy|lorem|ipsum|asdf|sample|placeholder|draft|todo|xxx)\b/i;

/** Things in a sample worth a second look before committing: test-like titles, and redirects. */
export function reviewHints(records) {
  const hints = [];
  for (const r of records) {
    const f = r.fields ?? {};
    const title = [f.title, f.name, f.site_name].find((v) => typeof v === 'string' && v) ?? '';
    if (TESTLIKE.test(title) || TESTLIKE.test(typeof f.slug === 'string' ? f.slug : '')) hints.push(`${r.model} ${r.pk}: "${title || f.slug}" looks like a test or an example`);
    if (r.model === 'wagtailredirects.redirect') hints.push(`redirect ${f.old_path} → ${f.redirect_link || `page ${f.redirect_page}`} (keep only redirects the guide needs)`);
  }
  return hints;
}
