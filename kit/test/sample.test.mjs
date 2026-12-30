import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { KitError } from '../lib/config.mjs';
import { DJANGO_BOOTSTRAP, readKitJson, runPython } from '../lib/backend.mjs';
import {
  DATABASE_ENV,
  backupSqlite,
  databaseCandidates,
  databaseSource,
  exportBootstrap,
  findMedia,
  imageFields,
  looksLikePeopleData,
  personalData,
  postgresSettings,
  reviewHints,
  safeMediaName,
  shrinkImage,
  updateRecords,
} from '../lib/sample.mjs';

const KIT_LIB = new URL('../lib/', import.meta.url).pathname;
const SQLITE_HEADER = 'SQLite format 3\u0000';

function tempDir(t) {
  const dir = mkdtempSync(join(tmpdir(), 'kit-sample-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const python3 = (() => {
  try {
    return execFileSync('python3', ['-c', 'import sys; print(sys.executable)'], { encoding: 'utf8' }).trim();
  } catch {
    return null;
  }
})();

test("the export's bootstrap points DATABASES at the database to read before Django is set up", { skip: !python3 && 'no python3 here' }, async (t) => {
  const dir = tempDir(t);
  mkdirSync(join(dir, '.venv', 'bin'), { recursive: true });
  symlinkSync(python3, join(dir, '.venv', 'bin', 'python'));
  writeFileSync(join(dir, 'manage.py'), 'import os\nos.environ.setdefault("DJANGO_SETTINGS_MODULE", "mysite.settings")\n');
  mkdirSync(join(dir, 'django'));
  // a stand-in Django whose setup() remembers the databases it was set up with
  writeFileSync(join(dir, 'django', '__init__.py'), 'seen = None\ndef setup():\n    global seen\n    from django.conf import settings\n    seen = dict(settings.DATABASES)\n');
  writeFileSync(join(dir, 'django', 'conf.py'), 'class Settings:\n    DATABASES = {"default": {"NAME": "the site\'s own"}, "replica": {}}\n    DATABASE_ROUTERS = ["mysite.Router"]\nsettings = Settings()\n');
  writeFileSync(join(dir, 'probe.py'), 'import django\nfrom django.conf import settings\nkit_json({"atSetup": django.seen, "routers": settings.DATABASE_ROUTERS})\n');
  const database = { ENGINE: 'django.db.backends.sqlite3', NAME: '/copy/db.sqlite3' };
  const env = { PATH: process.env.PATH, PYTHONUTF8: '1', [DATABASE_ENV]: JSON.stringify(database) };
  const { stdout, stderr, code } = await runPython({ backendDir: dir, env, args: ['-c', exportBootstrap(), join(dir, 'probe.py')] });
  assert.equal(code, 0, stderr);
  assert.deepEqual(readKitJson(stdout), { atSetup: { default: database }, routers: [] });
});

test("a bootstrap the export can't change is refused", () => {
  assert.ok(exportBootstrap().indexOf(DATABASE_ENV) < exportBootstrap().indexOf('django.setup()'));
  assert.equal(exportBootstrap(DJANGO_BOOTSTRAP).split('django.setup()').length, 2);
  assert.throws(() => exportBootstrap('import django\n'), KitError);
});

test("the kit's Python files compile", { skip: !python3 && 'no python3 here' }, () => {
  for (const file of [join(KIT_LIB, 'sample-export.py'), join(KIT_LIB, 'sample-load.py'), join(KIT_LIB, 'sqlite-backup.py'), new URL('../templates/local-data.py', import.meta.url).pathname]) {
    execFileSync(python3, ['-I', '-c', 'import sys; compile(open(sys.argv[1], encoding="utf-8").read(), sys.argv[1], "exec")', file]);
  }
});

test('a PostgreSQL database is read only on this machine, in read-only transactions', () => {
  const { settings, shown } = postgresSettings('postgresql://jo:s%40cret@localhost:5433/shop');
  assert.deepEqual(settings, {
    ENGINE: 'django.db.backends.postgresql', NAME: 'shop', USER: 'jo', PASSWORD: 's@cret', HOST: 'localhost', PORT: '5433',
    OPTIONS: { options: '-c default_transaction_read_only=on' },
  });
  assert.equal(shown, 'postgresql://jo:***@localhost:5433/shop', 'the password is never shown');
  assert.equal(postgresSettings('postgres:///shop').settings.HOST, '', 'the default socket');
  assert.equal(postgresSettings('postgresql://%2Fvar%2Frun%2Fpostgresql/shop').settings.HOST, '/var/run/postgresql');
  assert.equal(postgresSettings('postgresql:///shop?host=/tmp').settings.HOST, '/tmp');
  assert.equal(postgresSettings('postgresql://[::1]/shop').settings.HOST, '::1');
  assert.throws(() => postgresSettings('postgresql://db.example.com/shop'), /isn't this machine/);
  assert.throws(() => postgresSettings('postgresql://localhost/shop?options=-c%20default_transaction_read_only%3Doff'), /only understands \?host=/);
  assert.throws(() => postgresSettings('postgresql://localhost/'), /name the database/);
});

test('--database names a SQLite file in the website repo, or a PostgreSQL address', () => {
  assert.deepEqual(databaseSource('backend/db.sqlite3', '/site'), { kind: 'sqlite', file: '/site/backend/db.sqlite3' });
  assert.deepEqual(databaseSource('/data/dev.sqlite3', '/site'), { kind: 'sqlite', file: '/data/dev.sqlite3' });
  assert.equal(databaseSource('postgresql://localhost/site', '/site').kind, 'postgresql');
  assert.throws(() => databaseSource('mysql://localhost/site', '/site'), /not mysql/);
});

test('lists the SQLite files in the usual places, newest first, by what they hold', (t) => {
  const repo = tempDir(t);
  mkdirSync(join(repo, 'backend'));
  writeFileSync(join(repo, 'backend', 'db.sqlite3'), `${SQLITE_HEADER}rest`);
  writeFileSync(join(repo, 'old.db'), `${SQLITE_HEADER}rest`);
  writeFileSync(join(repo, 'backend', 'notes.db'), 'not a database');
  utimesSync(join(repo, 'old.db'), new Date('2020-01-01'), new Date('2020-01-01'));
  assert.deepEqual(databaseCandidates(repo).map((c) => c.rel), [join('backend', 'db.sqlite3'), 'old.db']);
});

// A server writing to the database: WAL mode, its last rows still only in the write-ahead log
// (no checkpoint), and the connection kept open until stdin closes.
const WRITER = `
import sqlite3, sys
db = sqlite3.connect(sys.argv[1], isolation_level=None)
db.execute("PRAGMA journal_mode=WAL")
db.execute("PRAGMA wal_autocheckpoint=0")
db.execute("CREATE TABLE IF NOT EXISTS pages (title TEXT)")
db.executemany("INSERT INTO pages VALUES (?)", [(f"page {i}",) for i in range(500)])
print("ready", flush=True)
sys.stdin.read()
db.close()
`;

test("a SQLite database is copied with SQLite's backup API: whole while a server writes to it, and never written", { skip: (!python3 || process.platform === 'win32') && 'needs python3 (and a POSIX .venv layout)' }, async (t) => {
  const dir = tempDir(t);
  const backend = join(dir, 'backend');
  mkdirSync(join(backend, '.venv', 'bin'), { recursive: true });
  symlinkSync(python3, join(backend, '.venv', 'bin', 'python'));
  const file = join(dir, 'db with spaces.sqlite3');
  const writer = spawn(python3, ['-I', '-c', WRITER, file], { stdio: ['pipe', 'pipe', 'inherit'] });
  t.after(() => writer.kill());
  await new Promise((resolveReady, reject) => {
    writer.stdout.on('data', (d) => String(d).includes('ready') && resolveReady());
    writer.on('exit', (code) => reject(new Error(`the writer stopped (${code})`)));
  });
  assert.ok(existsSync(`${file}-wal`), 'rows wait in the write-ahead log');
  const hash = (f) => createHash('sha1').update(readFileSync(f)).digest('hex');
  const before = [hash(file), hash(`${file}-wal`)];

  const copy = join(dir, 'copy.sqlite3');
  const { bytes, ms } = await backupSqlite({ backendDir: backend, env: { PATH: process.env.PATH }, file, target: copy });
  assert.ok(bytes > 0 && ms >= 0);
  const count = execFileSync(python3, ['-I', '-c', 'import sqlite3, sys; print(sqlite3.connect(sys.argv[1]).execute("select count(*) from pages").fetchone()[0])', copy], { encoding: 'utf8' });
  assert.equal(count.trim(), '500', 'the copy holds the rows still in the log');
  assert.ok(!existsSync(`${copy}-wal`), 'the copy stands on its own');
  assert.deepEqual([hash(file), hash(`${file}-wal`)], before, 'the database is unchanged');

  await assert.rejects(backupSqlite({ backendDir: backend, env: { PATH: process.env.PATH }, file, target: copy }), /already exists/, 'never over an existing file');
  await assert.rejects(backupSqlite({ backendDir: backend, env: { PATH: process.env.PATH }, file: join(dir, 'none.sqlite3'), target: join(dir, 'c2') }), KitError);
  writer.stdin.end();
});

test("models that look like people's data are recognised by whole words, CamelCase too", () => {
  for (const names of [['FormSubmission'], ['contact_submissions'], ['Order', 'order', 'orders'], ['BookingRequest'], ['NewsletterSignup'], ['Thing', 'thing', 'Enquiries']]) {
    assert.equal(looksLikePeopleData(...names), true, names.join(' '));
  }
  for (const names of [['TeamMember', 'team member'], ['Testimonial'], ['Person', 'person', 'people'], ['NavigationSettings'], ['Catalog'], ['BlogPage'], ['Review', 'customer reviews']]) {
    assert.equal(looksLikePeopleData(...names), false, names.join(' '));
  }
});

test("storage paths can't reach outside the media folder", () => {
  assert.equal(safeMediaName('original_images/a.jpg'), 'original_images/a.jpg');
  assert.equal(safeMediaName('documents//b.pdf'), 'documents/b.pdf');
  for (const bad of ['../secrets', 'a/../../b', '/etc/passwd', 'a\\b', '', null]) assert.equal(safeMediaName(bad), null, String(bad));
});

test('files are found in the folders given, also under media/ (a copy of the R2 bucket)', (t) => {
  const dir = tempDir(t);
  mkdirSync(join(dir, 'bucket', 'media', 'documents'), { recursive: true });
  mkdirSync(join(dir, 'repo-media', 'documents'), { recursive: true });
  writeFileSync(join(dir, 'bucket', 'media', 'documents', 'a.pdf'), 'from the bucket');
  writeFileSync(join(dir, 'repo-media', 'documents', 'a.pdf'), 'from the repo');
  writeFileSync(join(dir, 'repo-media', 'documents', 'b.pdf'), 'b');
  const dirs = [join(dir, 'bucket'), join(dir, 'repo-media')];
  assert.equal(readFileSync(findMedia('documents/a.pdf', dirs), 'utf8'), 'from the bucket');
  assert.equal(readFileSync(findMedia('documents/b.pdf', dirs), 'utf8'), 'b');
  assert.equal(findMedia('documents/c.pdf', dirs), null);
});

const sharp = await import('sharp').then((m) => m.default).catch(() => null);

test('images are made smaller, upright and without metadata; their fields follow', { skip: !sharp && 'sharp is not installed' }, async (t) => {
  const dir = tempDir(t);
  const source = join(dir, 'big.jpg');
  await sharp({ create: { width: 3200, height: 2400, channels: 3, background: '#c8aa78' } }).jpeg().withExif({ IFD0: { Make: 'Example Camera Maker' } }).toFile(source);
  assert.ok((await sharp(source).metadata()).exif, 'the original has metadata');
  const target = join(dir, 'small.jpg');
  const facts = await shrinkImage(sharp, source, target, 1600);
  const meta = await sharp(target).metadata();
  assert.deepEqual([meta.width, meta.height, facts.width, facts.height], [1600, 1200, 1600, 1200]);
  assert.equal(meta.exif, undefined, 'metadata removed');
  assert.equal(facts.hash, createHash('sha1').update(readFileSync(target)).digest('hex'));
  assert.deepEqual(imageFields({ width: 3200, height: 2400, focal: [1600, 1200, 800, 801] }, facts), {
    file_size: facts.size, file_hash: facts.hash, width: 1600, height: 1200, focal_point_x: 800, focal_point_y: 600, focal_point_width: 400, focal_point_height: 401,
  });
  assert.equal(imageFields({ width: 3200, height: 2400, focal: [null, null, null, null] }, facts).focal_point_x, undefined, 'no focal point stays none');

  const small = join(dir, 'tiny.png');
  await sharp({ create: { width: 300, height: 200, channels: 3, background: '#000' } }).png().toFile(small);
  const kept = await shrinkImage(sharp, small, join(dir, 'tiny-out.png'), 1600);
  assert.deepEqual([kept.width, kept.height], [300, 200], 'never made bigger');
});

test('other files, and every file without sharp, are copied as they are', async (t) => {
  const dir = tempDir(t);
  writeFileSync(join(dir, 'a.gif'), 'GIF89a…');
  const facts = await shrinkImage(sharp, join(dir, 'a.gif'), join(dir, 'b.gif'), 1600);
  assert.equal(readFileSync(join(dir, 'b.gif'), 'utf8'), 'GIF89a…');
  assert.deepEqual(imageFields({ width: 10, height: 10, focal: [1, 1, 1, 1] }, facts), { file_size: facts.size, file_hash: facts.hash }, 'width, height and focal point stay');
  writeFileSync(join(dir, 'c.jpg'), 'jpeg bytes');
  assert.equal((await shrinkImage(null, join(dir, 'c.jpg'), join(dir, 'd.jpg'), 1600)).width, null);
});

test('fixture records are updated by model and primary key', () => {
  const records = [{ model: 'wagtailimages.image', pk: 6, fields: { title: 'Window', width: 3200 } }, { model: 'pages.person', pk: 6, fields: {} }];
  assert.equal(updateRecords(records, [{ model: 'wagtailimages.image', pk: 6, fields: { width: 1600 } }, { model: 'wagtailimages.image', pk: 7, fields: {} }]), 1);
  assert.deepEqual(records[0].fields, { title: 'Window', width: 1600 });
  assert.deepEqual(records[1].fields, {});
});

test('flags emails and phone numbers for review, in StreamField text too', () => {
  const found = personalData([
    { model: 'pages.formpage', pk: 4, fields: { to_address: 'jane@example.com', title: 'Contact' } },
    { model: 'pages.standardpage', pk: 6, fields: { body: '[{"type": "paragraph", "value": "<p>Call +49 30 1234 5678</p>"}]' } },
  ]);
  assert.deepEqual(found, [
    { where: 'pages.formpage 4 to_address', kind: 'email', value: 'jane@example.com' },
    { where: 'pages.standardpage 6 body', kind: 'phone', value: '+49 30 1234 5678' },
  ]);
});

test('flags test-like titles and redirects for review', () => {
  const hints = reviewHints([
    { model: 'wagtailcore.page', pk: 9, fields: { title: 'Test page', slug: 'test-page' } },
    { model: 'wagtailcore.page', pk: 10, fields: { title: 'Riverside Park', slug: 'riverside-park' } },
    { model: 'wagtailredirects.redirect', pk: 1, fields: { old_path: '/old-about', redirect_page: 6, redirect_link: '' } },
  ]);
  assert.deepEqual(hints, ['wagtailcore.page 9: "Test page" looks like a test or an example', 'redirect /old-about → page 6 (keep only redirects the guide needs)']);
});
