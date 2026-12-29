import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { KitError } from '../lib/config.mjs';
import { LOAD_SCRIPT, sampleFingerprint, seedLocalCopy } from '../lib/seed.mjs';

const FIXTREE_OK = 'Checking page tree for problems...\nNo problems found.\n\nChecking collection tree for problems...\nNo problems found.\n';

/** A guide folder and a fake backend that records what it was asked to run. */
function setup(files = {}, { commands = ['migrate', 'seed_demo', 'tick'], fail = [], fixtree = FIXTREE_OK } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'kit-seed-'));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  const calls = [];
  const lines = [];
  const ctx = {
    root,
    mediaRoot: join(root, 'backend-media'),
    log: (line) => lines.push(line),
    runManage: async (args) => {
      calls.push(['manage', ...args]);
      if (fail.includes(args[0])) return { stdout: '', stderr: 'Traceback (most recent call last):\nValueError: no such page', code: 1 };
      const stdout = args[0] === 'help' ? `\n[django]\n    ${commands.join('\n    ')}\n` : args[0] === 'fixtree' ? fixtree : '';
      return { stdout, stderr: '', code: 0 };
    },
    runDjangoScript: async (script, args = []) => {
      // the kit's own scripts by name, the guide's by their path in it
      calls.push(['script', script.startsWith(root) ? script.slice(root.length + 1) : basename(script), ...args]);
      if (fail.includes(basename(script))) throw new KitError(`${basename(script)} failed in the local copy:\n  ValueError: no such page`);
      if (script === LOAD_SCRIPT) return 'Installed\n---KIT-JSON-BEGIN---\n{"objects": 37, "cleared": {}}\n---KIT-JSON-END---\n';
      return 'made a draft\n---KIT-JSON-BEGIN---\n{"drafts": 1}\n---KIT-JSON-END---\n';
    },
  };
  return { root, ctx, calls, lines, done: () => rmSync(root, { recursive: true, force: true }) };
}

test("without a sample, the website's demo content is used", async () => {
  const t = setup();
  try {
    assert.deepEqual(await seedLocalCopy(t.ctx), { content: 'seed_demo', mediaFiles: 0, localData: false });
    assert.deepEqual(t.calls, [['manage', 'help', '--commands'], ['manage', 'seed_demo']]);
  } finally {
    t.done();
  }
});

test('the commands the caller already listed are not listed again', async () => {
  const t = setup();
  try {
    assert.equal((await seedLocalCopy({ ...t.ctx, commands: new Set(['migrate']) })).content, 'none');
    assert.deepEqual(t.calls, []);
  } finally {
    t.done();
  }
});

test('a site without a sample or seed_demo starts empty', async () => {
  const t = setup({}, { commands: ['migrate'] });
  try {
    assert.deepEqual(await seedLocalCopy(t.ctx), { content: 'none', mediaFiles: 0, localData: false });
    assert.match(t.lines.join('\n'), /starts without content/);
  } finally {
    t.done();
  }
});

test("the sample's media are copied and its content loaded, then the tree fixed and the indexes rebuilt; seed_demo isn't run", async () => {
  const t = setup({ 'sample/content.json': '[]', 'sample/media/original_images/a.jpg': 'jpg', 'sample/media/documents/b.pdf': 'pdf' });
  try {
    assert.deepEqual(await seedLocalCopy(t.ctx), { content: 'sample', mediaFiles: 2, localData: false, objects: 37 });
    assert.deepEqual(t.calls, [
      ['script', 'sample-load.py', join(t.root, 'sample', 'content.json')],
      ['manage', 'fixtree', '--noinput'],
      ['manage', 'set_url_paths'],
      ['manage', 'rebuild_references_index'],
      ['manage', 'update_index'],
    ]);
    assert.equal(readFileSync(join(t.ctx.mediaRoot, 'original_images', 'a.jpg'), 'utf8'), 'jpg');
    assert.ok(existsSync(join(t.ctx.mediaRoot, 'documents', 'b.pdf')));
  } finally {
    t.done();
  }
});

test("a page tree fixtree can't mend stops the setup", async () => {
  const fixtree = 'Checking page tree for problems...\nOrphaned pages found:\nID 9: Lost\n\nRemaining problems (cannot fix automatically):\nOrphaned pages found: [9]\n';
  const t = setup({ 'sample/content.json': '[]' }, { fixtree });
  try {
    await assert.rejects(seedLocalCopy(t.ctx), (err) => err instanceof KitError && /page tree in sample\/content\.json is broken/.test(err.message) && /ID 9: Lost/.test(err.message));
  } finally {
    t.done();
  }
});

test('sample/local-data.py runs last; what it says is shown without its JSON result', async () => {
  const t = setup({ 'sample/local-data.py': 'print("made a draft")' });
  try {
    assert.deepEqual(await seedLocalCopy(t.ctx), { content: 'seed_demo', mediaFiles: 0, localData: true });
    assert.deepEqual(t.calls.at(-1), ['script', join('sample', 'local-data.py')]);
    assert.deepEqual(t.lines.slice(-2), ['Running sample/local-data.py', '  made a draft']);
  } finally {
    t.done();
  }
});

test("a failed load says so with the backend's own words", async () => {
  const t = setup({ 'sample/content.json': '[]' }, { fail: ['sample-load.py'] });
  try {
    await assert.rejects(seedLocalCopy(t.ctx), (err) => err instanceof KitError && /sample-load\.py failed/.test(err.message) && /ValueError: no such page/.test(err.message));
  } finally {
    t.done();
  }
});

test('a failed tree check says so', async () => {
  const t = setup({ 'sample/content.json': '[]' }, { fail: ['set_url_paths'] });
  try {
    await assert.rejects(seedLocalCopy(t.ctx), (err) => err instanceof KitError && /set_url_paths failed/.test(err.message));
  } finally {
    t.done();
  }
});

test('the fingerprint changes with the sample, its media and local-data.py', () => {
  const t = setup();
  try {
    const seen = new Set([sampleFingerprint(t.root)]);
    const change = (path, text) => {
      mkdirSync(join(t.root, path, '..'), { recursive: true });
      writeFileSync(join(t.root, path), text);
      const f = sampleFingerprint(t.root);
      assert.ok(!seen.has(f), `${path} changes the fingerprint`);
      seen.add(f);
    };
    change('sample/content.json', '[]');
    change('sample/content.json', '[{}]');
    change('sample/media/a.jpg', 'x');
    change('sample/media/a.jpg', 'xy');
    change('sample/local-data.py', 'pass');
    assert.equal(sampleFingerprint(t.root), sampleFingerprint(t.root));
  } finally {
    t.done();
  }
});
