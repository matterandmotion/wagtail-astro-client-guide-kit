import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkConfig, KitError } from '../lib/config.mjs';

test('fills in the defaults and resolves the website repo', () => {
  const config = checkConfig({ title: 'Acme: Website Guide', site: { repo: '../acme' } }, '/guides/acme-guide');
  assert.equal(config.site.repo, '/guides/acme');
  assert.equal(config.site.ref, 'HEAD');
  assert.equal(config.site.port, 4340);
  assert.equal(config.site.backendPort, 4341);
  assert.equal(config.site.admin, null);
  assert.equal(config.language, 'en');
  assert.deepEqual(config.documented, { wagtail: null, starter: null, siteCommit: null });
});

test('keeps an absolute website repo path', () => {
  const config = checkConfig({ title: 'T', site: { repo: '/srv/acme', ref: 'main', port: 4400 } }, '/guides/x');
  assert.equal(config.site.repo, '/srv/acme');
  assert.equal(config.site.ref, 'main');
  assert.equal(config.site.port, 4400);
});

test('site.url is the live address, or left empty', () => {
  assert.equal(checkConfig({ title: 'T', site: { repo: 'r', url: 'https://www.example.com' } }, '/g').site.url, 'https://www.example.com');
  assert.equal(checkConfig({ title: 'T', site: { repo: 'r', url: '' } }, '/g').site.url, null);
  assert.throws(() => checkConfig({ title: 'T', site: { repo: 'r', url: 'example.com' } }, '/g'), /site.url/);
});

test('site.admin is the live admin address, or left empty', () => {
  assert.equal(checkConfig({ title: 'T', site: { repo: 'r', admin: 'https://cms.example.com/admin/' } }, '/g').site.admin, 'https://cms.example.com/admin/');
  assert.equal(checkConfig({ title: 'T', site: { repo: 'r', admin: '' } }, '/g').site.admin, null);
  assert.throws(() => checkConfig({ title: 'T', site: { repo: 'r', admin: 'cms.example.com' } }, '/g'), /site.admin/);
});

test('the website and the backend need different ports', () => {
  assert.equal(checkConfig({ title: 'T', site: { repo: 'r', port: 5000, backendPort: 5001 } }, '/g').site.backendPort, 5001);
  assert.throws(() => checkConfig({ title: 'T', site: { repo: 'r', port: 4341 } }, '/g'), /must differ/);
  assert.throws(() => checkConfig({ title: 'T', site: { repo: 'r', backendPort: 80 } }, '/g'), /site.backendPort/);
});

test('documented names the Wagtail and starter versions', () => {
  const config = checkConfig({ title: 'T', site: { repo: 'r' }, documented: { wagtail: '7.4.5', starter: '0.2.2', siteCommit: 'abc' } }, '/g');
  assert.deepEqual(config.documented, { wagtail: '7.4.5', starter: '0.2.2', siteCommit: 'abc' });
  assert.throws(() => checkConfig({ title: 'T', site: { repo: 'r' }, documented: { emdash: '1.6.0' } }, '/g'), /documented.emdash/);
});

test('lists every problem at once', () => {
  assert.throws(
    () => checkConfig({ title: '', site: { port: 80 }, extra: true }),
    (err) => err instanceof KitError && /unknown setting "extra"/.test(err.message) && /"title"/.test(err.message) && /"site.repo"/.test(err.message) && /"site.port"/.test(err.message),
  );
});

test('the template config is valid', async () => {
  const { loadConfig } = await import('../lib/config.mjs');
  assert.doesNotThrow(() => loadConfig());
});
