import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePage, privacyProblems } from '../lib/built-site.mjs';

test('field tables are read with the item they show, as Fields.astro writes them', () => {
  const page = parsePage(`<main>
    <table class="kit-fields" data-item="page:pages.HomePage"><tbody><tr data-field="title"></tr><tr data-field="hero_heading"></tr></tbody></table>
    <table class="kit-fields" data-item="page:pages.FormPage" data-rows="form_fields"><tr data-field="label"></tr></table></main>`);
  assert.deepEqual(page.tables, [
    { item: 'page:pages.HomePage', rows: null, fields: ['title', 'hero_heading'] },
    { item: 'page:pages.FormPage', rows: 'form_fields', fields: ['label'] },
  ]);
});

test("the starter's secrets in the guide's text are problems, placeholders aren't", () => {
  const text = (body) => new Map([['/a/', parsePage(`<main><p>${body}</p></main>`)]]);
  const found = (body) => privacyProblems(text(body));
  assert.deepEqual(found('SECRET_KEY=Zr8q1kW0pLx2mN7vB4cT'), ['/a/: a value for the secret setting SECRET_KEY']);
  assert.deepEqual(found('HEADLESS_PREVIEW_TOKEN: 3f9a8b7c6d5e4f3a2b1c'), ['/a/: a value for the secret setting HEADLESS_PREVIEW_TOKEN']);
  assert.deepEqual(found('FORMS_SIGNING_SECRET="abcDEF123456ghi"'), ['/a/: a value for the secret setting FORMS_SIGNING_SECRET']);
  assert.deepEqual(found('TURNSTILE_SECRET_KEY=0x4AAAAAAAabcdefghijkl'), ['/a/: a value for the secret setting TURNSTILE_SECRET_KEY']);
  assert.match(found('django-insecure-k2#x9!vq0p')[0], /a Django secret key/);
  assert.match(found('https://api.cloudflare.com/client/v4/workers/builds/deploy_hooks/1f2e3d4c-5b6a')[0], /a Cloudflare deploy hook/);
  assert.match(found('a'.repeat(32) + 'b'.repeat(32))[0], /64-character key/);
  assert.ok(!found('SECRET_KEY=Zr8q1kW0pLx2mN7vB4cT').some((p) => p.includes('Zr8q')), "a problem doesn't repeat the secret");
  // the example files' values, and words about the settings, are fine
  assert.deepEqual(found('HEADLESS_BUILD_TOKEN=replace-me TURNSTILE_SECRET_KEY=1x0000000000000000000000000000000AA'), []);
  assert.deepEqual(found('CMS_PREVIEW_TOKEN: the token the preview uses. Ask your developer for the PASSWORD reset link.'), []);
});
