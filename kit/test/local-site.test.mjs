import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { KitError } from '../lib/config.mjs';
import { PATHS, backendEnv, checkLocalData, clearExcept, fillEnvFile, frontendSettings, logTail, publicHosts, safeEnv, safetyNotes } from '../lib/local-site.mjs';

const tempDir = (prefix) => mkdtempSync(join(tmpdir(), prefix));
const config = { site: { port: 4340, backendPort: 4341 } };
const secrets = { secretKey: 'k', buildToken: 'build', previewToken: 'preview', signingSecret: 'signing' };

test("finds the website's public domains in its frontend config files", () => {
  const dir = tempDir('kit-hosts-');
  try {
    writeFileSync(join(dir, 'wrangler.jsonc'), `{
      // the live site
      "vars": { "SITE_URL": "https://www.example.com" },
      "routes": [{ "pattern": "example.com", "custom_domain": true }, { "pattern": "*.example.org/*", "zone_name": "example.org" }],
    }`);
    writeFileSync(join(dir, 'astro.config.ts'), "export default defineConfig({ site: 'https://docs.example.net', output: 'static' });");
    assert.deepEqual(publicHosts(dir).sort(), ['docs.example.net', 'example.com', 'example.org', 'www.example.com']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('finds the public domains in cloudflare.config.ts; the starter itself names none', () => {
  const dir = tempDir('kit-hosts-');
  try {
    writeFileSync(join(dir, 'cloudflare.config.ts'), `import { bindings, defineConfig, triggers } from "cf/config";
export default defineConfig({
  worker: {
    name: "my-site",
    domains: ["example.com", { hostname: "app.example.com", production: true, previews: false }],
    triggers: [triggers.fetch({ pattern: "shop.example.org/*", zone: "example.org" })],
  },
});`);
    assert.deepEqual(publicHosts(dir).sort(), ['app.example.com', 'example.com', 'shop.example.org']);
    // the starter's: site comes from an environment variable, domains are attached per site
    writeFileSync(join(dir, 'cloudflare.config.ts'), 'export default defineConfig({ worker: { name: SITE, workersDev: false } });');
    writeFileSync(join(dir, 'astro.config.ts'), 'export default defineConfig({ site: process.env.SITE_URL || undefined });');
    assert.deepEqual(publicHosts(dir), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the local copy's environment is built from scratch, without credentials or service settings", () => {
  const source = {
    PATH: '/usr/bin',
    HOME: '/home/dev',
    LANG: 'en_GB.UTF-8',
    LC_ALL: 'en_GB.UTF-8',
    TZ: 'Asia/Dhaka',
    KEEP_ME: '1',
    NODE_ENV: 'production',
    CLOUDFLARE_API_TOKEN: 't',
    CLOUDFLARE_ACCOUNT_ID: 'a',
    CF_API_TOKEN: 't',
    R2_ACCESS_KEY_ID: 'r',
    AWS_SECRET_ACCESS_KEY: 's',
    DATABASE_URL: 'postgres://prod',
    DATABASE_PASSWORD: 'p',
    PGPASSWORD: 'p',
    CLOUDFLARE_DEPLOY_HOOK_URL: 'https://hooks',
    EMAIL_HOST_PASSWORD: 'e',
    SECRET_KEY: 'real',
    HEADLESS_BUILD_TOKEN: 'real',
    WORK_ENV: 'production',
    DJANGO_SETTINGS_MODULE: 'config.settings.production',
    VIRTUAL_ENV: '/home/dev/venv',
    UV_CACHE_DIR: '/cache/uv',
    UV_PROJECT_ENVIRONMENT: '/elsewhere',
    UV_PUBLISH_TOKEN: 'pypi',
    HTTPS_PROXY: 'http://proxy:3128',
  };
  const run = safeEnv({ source });
  for (const k of Object.keys(source).filter((k) => !['PATH', 'HOME', 'LANG', 'LC_ALL', 'TZ'].includes(k))) assert.equal(run[k], undefined, k);
  assert.equal(run.LANG, 'en_GB.UTF-8');
  assert.equal(run.LC_ALL, 'en_GB.UTF-8');
  assert.equal(run.TZ, 'UTC', "the website's pages print dates in UTC, not the developer's zone");
  assert.equal(run.PATH, [dirname(process.execPath), '/usr/bin'].join(delimiter), "the kit's own Node comes first");
  assert.equal(run.HOME, PATHS.home, 'servers get an empty home folder: no saved Cloudflare login');
  assert.equal(run.XDG_CONFIG_HOME, PATHS.xdg);
  assert.equal(run.ASTRO_TELEMETRY_DISABLED, '1');
  assert.equal(run.WRANGLER_SEND_METRICS, 'false');

  const install = safeEnv({ forInstall: true, source });
  assert.equal(install.HOME, '/home/dev', 'installs keep the real home, with the package caches');
  assert.equal(install.UV_CACHE_DIR, '/cache/uv');
  assert.equal(install.HTTPS_PROXY, 'http://proxy:3128');
  for (const k of ['UV_PROJECT_ENVIRONMENT', 'UV_PUBLISH_TOKEN', 'VIRTUAL_ENV', 'CLOUDFLARE_API_TOKEN', 'DATABASE_URL', 'KEEP_ME']) assert.equal(install[k], undefined, k);
});

test("the backend runs with the starter's local settings and the local copy's own tokens", () => {
  const env = backendEnv(config, secrets);
  assert.equal(env.WORK_ENV, 'local');
  assert.equal(env.SECRET_KEY, 'k');
  assert.equal(env.ALLOWED_HOSTS, 'localhost,127.0.0.1');
  assert.equal(env.WAGTAILADMIN_BASE_URL, 'http://127.0.0.1:4341');
  assert.equal(env.FRONTEND_URL, 'http://localhost:4340');
  assert.deepEqual([env.HEADLESS_BUILD_TOKEN, env.HEADLESS_PREVIEW_TOKEN, env.FORMS_SIGNING_SECRET], ['build', 'preview', 'signing']);
  for (const k of Object.keys(env)) assert.doesNotMatch(k, /CLOUDFLARE|DATABASE|R2_|AWS|EMAIL|DEPLOY/, k);

  const { env: build, devVars } = frontendSettings(config, secrets);
  assert.deepEqual(build, { CMS_URL: 'http://127.0.0.1:4341', CMS_BUILD_TOKEN: 'build', IMAGE_TRANSFORMS: 'off' });
  assert.deepEqual(devVars, { CMS_PREVIEW_TOKEN: 'preview', FORMS_SIGNING_SECRET: 'signing' });
});

test('env files are made from the example: our values set, the rest kept', () => {
  const example = [
    '# Backend origin.',
    'CMS_URL=https://cms.example.com',
    'CMS_BUILD_TOKEN=replace-me',
    '# CMS_TIMEOUT_MS=30000',
    'IMAGE_TRANSFORMS=on',
    'PUBLIC_TURNSTILE_SITE_KEY=1x00000000000000000000AA',
    'IMAGE_TRANSFORMS=again',
    '',
  ].join('\n');
  const out = fillEnvFile(example, { CMS_URL: 'http://127.0.0.1:4341', CMS_BUILD_TOKEN: 'b', IMAGE_TRANSFORMS: 'off', CMS_TIMEOUT_MS: '5000', EXTRA: 'x' });
  assert.equal(out, [
    '# Written by the guide kit for the local copy (npm run site rewrites it).',
    '# Backend origin.',
    'CMS_URL=http://127.0.0.1:4341',
    'CMS_BUILD_TOKEN=b',
    'CMS_TIMEOUT_MS=5000',
    'IMAGE_TRANSFORMS=off',
    'PUBLIC_TURNSTILE_SITE_KEY=1x00000000000000000000AA',
    'IMAGE_TRANSFORMS=again',
    '',
    'EXTRA=x',
    '',
  ].join('\n'));
  assert.equal(fillEnvFile(null, { A: '1' }), '# Written by the guide kit for the local copy (npm run site rewrites it).\n\n\nA=1\n');
});

test('unpacking again keeps only the dependency folders asked for', () => {
  const dir = tempDir('kit-clear-');
  try {
    for (const f of ['backend/.venv/bin/python', 'backend/db.sqlite3', 'backend/pages/models.py', 'frontend/node_modules/astro/package.json', 'frontend/src/x.ts', 'README.md']) {
      mkdirSync(dirname(join(dir, f)), { recursive: true });
      writeFileSync(join(dir, f), '');
    }
    clearExcept(dir, ['backend/.venv', 'frontend/node_modules']);
    for (const f of ['backend/.venv/bin/python', 'frontend/node_modules/astro/package.json']) assert.ok(existsSync(join(dir, f)), f);
    for (const f of ['backend/db.sqlite3', 'backend/pages', 'frontend/src', 'README.md']) assert.ok(!existsSync(join(dir, f)), f);
    clearExcept(dir);
    assert.ok(!existsSync(join(dir, 'backend')));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the kit only sets up a SQLite database and plain files inside the local copy', () => {
  const backend = '/guide/.local-site/site/backend';
  const sqlite = { databaseEngine: 'django.db.backends.sqlite3', databaseName: `${backend}/db.sqlite3`, mediaStorage: 'django.core.files.storage.FileSystemStorage', mediaRoot: `${backend}/media` };
  assert.doesNotThrow(() => checkLocalData(sqlite, backend));
  assert.throws(() => checkLocalData({ ...sqlite, databaseEngine: 'django.db.backends.postgresql', databaseName: 'example_co' }, backend), (err) => err instanceof KitError && /won't migrate or seed/.test(err.message));
  assert.throws(() => checkLocalData({ ...sqlite, databaseName: '/home/dev/site/backend/db.sqlite3' }, backend), KitError);
  assert.throws(() => checkLocalData({ ...sqlite, mediaStorage: 'storages.backends.s3.S3Storage' }, backend), /uploads/);
  assert.throws(() => checkLocalData({ ...sqlite, mediaRoot: backend }, backend), /uploads/);
});

test('notes committed env files and remote bindings in the snapshot', () => {
  const dir = tempDir('kit-notes-');
  try {
    mkdirSync(join(dir, 'backend'));
    mkdirSync(join(dir, 'frontend'));
    writeFileSync(join(dir, 'backend', '.env.example'), '');
    writeFileSync(join(dir, 'frontend', '.dev.vars.example'), '');
    writeFileSync(join(dir, 'frontend', 'cloudflare.config.ts'), 'MEDIA: bindings.r2({ name: "x" })');
    assert.deepEqual(safetyNotes(dir), []);
    writeFileSync(join(dir, 'backend', '.env'), 'SECRET_KEY=x');
    writeFileSync(join(dir, 'frontend', 'cloudflare.config.ts'), 'MEDIA: bindings.r2({ name: "x", remote: true })');
    const notes = safetyNotes(dir);
    assert.equal(notes.length, 2);
    assert.match(notes[0], /backend\/\.env/);
    assert.match(notes[1], /remote/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a failed start shows the end of a server's log, without colours or stack traces", () => {
  const dir = tempDir('kit-log-');
  try {
    const file = join(dir, 'frontend.log');
    writeFileSync(file, [
      '\u001b[31m[astro] Unable to load your Astro config\u001b[39m',
      '',
      'Cannot find module ./missing.mjs',
      '  Location:',
      '    /site/node_modules/vite/dist/node/module-runner.js:1086:3',
      '  Stack trace:',
      '    at eval (/site/astro.config.ts:116:7)',
      '    at async loadConfig (file:///site/node_modules/astro/dist/core/config/config.js:63:10)',
    ].join('\n'));
    assert.equal(logTail(file, 8), '  [astro] Unable to load your Astro config\n  Cannot find module ./missing.mjs');
    assert.equal(logTail(join(dir, 'none.log')), '');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
