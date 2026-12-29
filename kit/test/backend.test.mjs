import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { KitError } from '../lib/config.mjs';
import { DJANGO_BOOTSTRAP, JSON_BEGIN, JSON_END, djangoScriptArgs, errorTail, readKitJson, runPython } from '../lib/backend.mjs';

test('reads the result a script printed between the markers, whatever else it printed', () => {
  const out = ['Loading…', JSON_BEGIN, '{"a": 1}', JSON_END, 'warning: something', JSON_BEGIN, '{"pages":', ' [1, 2]}', JSON_END, 'bye'].join('\n');
  assert.deepEqual(readKitJson(out), { pages: [1, 2] }, 'the last result wins, and may span lines');
  assert.throws(() => readKitJson('no markers here', 'discover.py'), (err) => err instanceof KitError && /discover\.py printed no result/.test(err.message));
  assert.throws(() => readKitJson(`${JSON_BEGIN}\n{"a": 1}\n`), KitError, 'an unfinished result is no result');
  assert.throws(() => readKitJson(`${JSON_BEGIN}\nnot json\n${JSON_END}`), /isn't valid JSON/);
});

test('a script runs through the bootstrap with its own arguments', () => {
  assert.deepEqual(djangoScriptArgs('/k/discover.py', ['a', 2]), ['-c', DJANGO_BOOTSTRAP, '/k/discover.py', 'a', '2']);
});

test("the end of a failed run's output is the useful part", () => {
  const out = `${Array.from({ length: 30 }, (_, i) => `line ${i}`).join('\n')}\n\nValueError: bad\n`;
  assert.equal(errorTail(out, 2), '  line 29\n  ValueError: bad');
});

const python3 = (() => {
  try {
    return execFileSync('python3', ['-c', 'import sys; print(sys.executable)'], { encoding: 'utf8' }).trim();
  } catch {
    return null;
  }
})();

test('the bootstrap sets Django up as manage.py would, then runs the script as __main__', { skip: !python3 && 'no python3 here' }, async () => {
  // a stand-in backend: a virtual environment's python, a manage.py and a fake django package
  const dir = mkdtempSync(join(tmpdir(), 'kit-backend-'));
  try {
    mkdirSync(join(dir, '.venv', 'bin'), { recursive: true });
    symlinkSync(python3, join(dir, '.venv', 'bin', 'python'));
    writeFileSync(join(dir, 'manage.py'), 'import os\nos.environ.setdefault("DJANGO_SETTINGS_MODULE", "mysite.settings.dev")\n');
    mkdirSync(join(dir, 'django'));
    writeFileSync(join(dir, 'django', '__init__.py'), 'ready = False\ndef setup():\n    global ready\n    ready = True\n');
    mkdirSync(join(dir, 'pages'));
    writeFileSync(join(dir, 'pages', '__init__.py'), 'WHO = "the website"\n');
    const kit = join(dir, 'kit');
    mkdirSync(kit);
    writeFileSync(join(kit, 'helper.py'), 'HELPED = True\n');
    // a kit file named like one of the website's apps must not hide it
    writeFileSync(join(kit, 'pages.py'), 'WHO = "the kit"\n');
    writeFileSync(join(kit, 'probe.py'), [
      'import os, sys, django, helper, pages',
      'print("noise")',
      'kit_json({"settings": os.environ["DJANGO_SETTINGS_MODULE"], "ready": django.ready, "argv": sys.argv[1:],',
      '          "main": __name__, "helper": helper.HELPED, "pages": pages.WHO})',
    ].join('\n'));
    const env = { PATH: process.env.PATH, PYTHONUTF8: '1' };
    const { stdout, code } = await runPython({ backendDir: dir, env, args: djangoScriptArgs(join(kit, 'probe.py'), ['x', 'y z']) });
    assert.equal(code, 0);
    assert.deepEqual(readKitJson(stdout), { settings: 'mysite.settings.dev', ready: true, argv: ['x', 'y z'], main: '__main__', helper: true, pages: 'the website' });

    const failed = await runPython({ backendDir: dir, env, args: ['-c', 'import sys; sys.stderr.write("boom\\n"); sys.exit(3)'] });
    assert.deepEqual([failed.code, failed.stderr.trim()], [3, 'boom']);
    const piped = await runPython({ backendDir: dir, env, args: ['-c', 'import sys; print(sys.stdin.read().upper())'], input: 'hello' });
    assert.equal(piped.stdout.trim(), 'HELLO');
    await assert.rejects(runPython({ backendDir: dir, env, args: ['-c', 'import time; time.sleep(10)'], timeoutMs: 300 }), /didn't finish/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('running Python before the backend is installed says what to do', () => {
  assert.throws(() => runPython({ backendDir: '/nowhere', env: {}, args: [] }), /npm run site/);
});

test("a failed script's traceback leaves out the kit's bootstrap", () => {
  const out = [
    'Traceback (most recent call last):',
    '  File "<string>", line 20, in <module>',
    '    runpy.run_path(script, init_globals={"kit_json": kit_json}, run_name="__main__")',
    '    ~~~~~~~~~~~~~~^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^',
    '  File "<frozen runpy>", line 294, in run_path',
    '  File "<frozen runpy>", line 88, in _run_code',
    '  File "/guide/sample/local-data.py", line 1, in <module>',
    '    raise RuntimeError("local data went wrong")',
    'RuntimeError: local data went wrong',
  ].join('\n');
  assert.equal(errorTail(out), [
    '  Traceback (most recent call last):',
    '    File "/guide/sample/local-data.py", line 1, in <module>',
    '      raise RuntimeError("local data went wrong")',
    '  RuntimeError: local data went wrong',
  ].join('\n'));
});
