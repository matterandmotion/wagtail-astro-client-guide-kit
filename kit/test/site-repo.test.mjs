import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { KitError } from '../lib/config.mjs';
import { checkLayout, lockedVersion, minimumNode, missingLayout, projectVersion, readAt, resolveCommit, siteFactsAt } from '../lib/site-repo.mjs';

const UV_LOCK = `version = 1
requires-python = ">=3.14"

[[package]]
name = "django"
version = "5.2.20"
source = { registry = "https://pypi.org/simple" }

[[package]]
name = "wagtail"
version = "7.4.5"
dependencies = [
    { name = "django" },
]

[[package]]
name = "wagtail-headless-seo"
version = "0.1.3"
`;

test('reads versions from uv.lock and pyproject.toml', () => {
  assert.equal(lockedVersion(UV_LOCK, 'wagtail'), '7.4.5');
  assert.equal(lockedVersion(UV_LOCK, 'Django'), '5.2.20');
  assert.equal(lockedVersion(UV_LOCK, 'wagtail_headless_seo'), '0.1.3');
  assert.equal(lockedVersion(UV_LOCK, 'flask'), null);
  assert.equal(lockedVersion(null, 'wagtail'), null);
  const pyproject = '[build-system]\nversion = "9"\n\n[project]\nname = "backend"\nversion = "0.2.2"\n\n[tool.uv]\npackage = false\n';
  assert.equal(projectVersion(pyproject), '0.2.2');
  assert.equal(projectVersion('[project]\nname = "x"\n'), null);
});

test('reads the website at a commit, never its working tree', () => {
  const repo = mkdtempSync(join(tmpdir(), 'kit-repo-'));
  const git = (...args) => execFileSync('git', ['-C', repo, ...args], { stdio: 'ignore' });
  try {
    git('init', '-q', '-b', 'main');
    const write = (path, text) => {
      mkdirSync(join(repo, path, '..'), { recursive: true });
      writeFileSync(join(repo, path), text);
    };
    write('backend/manage.py', '');
    write('backend/pyproject.toml', '[project]\nname = "backend"\nversion = "0.2.2"\n');
    write('backend/uv.lock', UV_LOCK);
    write('backend/.python-version', '3.14\n');
    write('frontend/package.json', '{ "packageManager": "pnpm@11.9.0", "engines": { "node": ">=24.22.0" } }');
    git('add', '.');
    git('-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '-m', 'one');
    const commit = resolveCommit(repo, 'HEAD');
    write('frontend/pnpm-lock.yaml', 'not committed');

    assert.deepEqual(missingLayout(repo, commit), ['frontend/pnpm-lock.yaml'], 'an uncommitted file does not count');
    assert.throws(() => checkLayout(repo, commit), (err) => err instanceof KitError && /wagtail-astro-starter/.test(err.message));
    assert.equal(readAt(repo, commit, 'frontend/pnpm-lock.yaml'), null);
    assert.deepEqual(siteFactsAt(repo, commit), { wagtail: '7.4.5', django: '5.2.20', python: '3.14', starter: '0.2.2', pnpm: '11.9.0', node: '>=24.22.0' });
    assert.throws(() => resolveCommit(repo, 'no-such-branch'), /site\.ref/);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test("reads the lowest Node a frontend's engines range allows", () => {
  assert.deepEqual(minimumNode('>=24.22.0'), [24, 22, 0]);
  assert.deepEqual(minimumNode('^24.22'), [24, 22, 0]);
  assert.deepEqual(minimumNode('24'), [24, 0, 0]);
  assert.equal(minimumNode('>=22 <25'), null);
  assert.equal(minimumNode(null), null);
});
