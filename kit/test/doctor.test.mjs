import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { matchesPin, pinnedNode, SUGGESTED_NODE, switchNode } from '../commands/doctor.mjs';
import { compareVersions } from '../lib/kit-update.mjs';

test('reads the Node version a guide pins in .node-version', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'kit-doctor-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  assert.equal(pinnedNode(dir), null, 'no file');
  writeFileSync(join(dir, '.node-version'), 'v24.24.0\n');
  assert.equal(pinnedNode(dir), '24.24.0');
  writeFileSync(join(dir, '.node-version'), '\n');
  assert.equal(pinnedNode(dir), null, 'an empty file');
});

test('a Node version matches a pinned version, or the line a short one names', () => {
  assert.equal(matchesPin('24.24.0', '24.24.0'), true);
  assert.equal(matchesPin('24.11.0', '24.24.0'), false);
  assert.equal(matchesPin('24.11.0', '24'), true, 'a bare major allows any of its versions');
  assert.equal(matchesPin('24.24.1', '24.24'), true);
  assert.equal(matchesPin('22.12.0', '24'), false);
  assert.equal(matchesPin('24.2.0', '24.24'), false, 'parts compare whole');
});

test('says how to switch Node with the version managers people use', () => {
  const advice = switchNode('24.24.0');
  for (const part of ['mise exec node@24.24.0 -- npm run', 'idiomatic_version_file_enable_tools', 'fnm use --install-if-missing', 'nvm install 24.24.0']) {
    assert.ok(advice.includes(part), `missing: ${part}`);
  }
});

test("the suggested Node meets the starter's minimum", () => {
  assert.ok(compareVersions(SUGGESTED_NODE, '24.22.0') >= 0);
});
