/**
 * Running Python in the local copy's Wagtail backend: `manage.py` commands, and the kit's own
 * scripts (kit/lib/*.py, sample/local-data.py) with Django set up. Everything runs with the
 * backend's own interpreter (backend/.venv, made by `uv sync`), in the environment the caller
 * gives, which is always the local copy's safe one (kit/lib/local-site.mjs).
 *
 * A script prints its result as JSON between two marker lines, so whatever else it, Django or a
 * library prints can't break it:
 *
 *   ---KIT-JSON-BEGIN---
 *   {"pages": 12}
 *   ---KIT-JSON-END---
 *
 * Scripts can print that themselves, or call `kit_json(value)`, which the kit defines for them.
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { KitError } from './config.mjs';

export const JSON_BEGIN = '---KIT-JSON-BEGIN---';
export const JSON_END = '---KIT-JSON-END---';

/** The backend's interpreter, in the virtual environment `uv sync` makes in backend/.venv. */
export const pythonOf = (backendDir) =>
  process.platform === 'win32' ? join(backendDir, '.venv', 'Scripts', 'python.exe') : join(backendDir, '.venv', 'bin', 'python');

/**
 * Sets Django up the way the backend's manage.py does (its DJANGO_SETTINGS_MODULE default), then
 * runs the script in sys.argv[1] as __main__, with sys.argv[1:] as its own argv. The backend
 * folder comes first on sys.path so its apps import; the script's folder comes last, so the
 * kit's helpers next to it import too but never hide one of the website's modules.
 */
export const DJANGO_BOOTSTRAP = `
import json, os, re, runpy, sys
backend = os.getcwd()
sys.path[:] = [backend] + [p for p in sys.path if p not in ("", backend)]
match = None
try:
    with open(os.path.join(backend, "manage.py"), encoding="utf-8") as f:
        match = re.search(r"""DJANGO_SETTINGS_MODULE["']\\s*,\\s*["']([\\w.]+)["']""", f.read())
except OSError:
    pass
os.environ.setdefault("DJANGO_SETTINGS_MODULE", match.group(1) if match else "config.settings")
import django
django.setup()
def kit_json(value):
    sys.stdout.write("\\n${JSON_BEGIN}\\n" + json.dumps(value, default=str, ensure_ascii=False) + "\\n${JSON_END}\\n")
    sys.stdout.flush()
script = os.path.abspath(sys.argv[1])
sys.argv = [script] + sys.argv[2:]
sys.path.append(os.path.dirname(script))
runpy.run_path(script, init_globals={"kit_json": kit_json}, run_name="__main__")
`;

/**
 * Runs the backend's Python with `args`, in `backendDir`. Never throws for a non-zero exit:
 * returns it as `code`. Throws a KitError when the backend isn't installed or the run times out.
 * @param {{ backendDir: string, env: Record<string, string>, args: string[], input?: string, timeoutMs?: number }} options
 * @returns {Promise<{ stdout: string, stderr: string, code: number }>}
 */
export function runPython({ backendDir, env, args, input, timeoutMs = 600_000 }) {
  const python = pythonOf(backendDir);
  if (!existsSync(python)) throw new KitError(`The local copy's backend isn't installed (no ${python}). Run: npm run site`);
  return new Promise((resolvePromise, reject) => {
    const child = spawn(python, args, { cwd: backendDir, env, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8').on('data', (d) => (stdout += d));
    child.stderr.setEncoding('utf8').on('data', (d) => (stderr += d));
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, timeoutMs);
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(new KitError(`Couldn't run the backend's Python (${python}): ${err.message}`));
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (timedOut) reject(new KitError(`python ${args.slice(0, 3).join(' ')} didn't finish within ${Math.round(timeoutMs / 1000)} s in the local copy, and was stopped.`));
      else resolvePromise({ stdout, stderr, code: code ?? 1 });
    });
    child.stdin.on('error', () => {});
    child.stdin.end(input ?? '');
  });
}

/** The arguments that run a Python file with Django set up (see DJANGO_BOOTSTRAP). */
export const djangoScriptArgs = (scriptPath, args = []) => ['-c', DJANGO_BOOTSTRAP, scriptPath, ...args.map(String)];

/**
 * The JSON a script printed between the marker lines (the last pair, when there are several).
 * @param {string} stdout
 * @param {string} [what] the script's name, for the error message
 */
export function readKitJson(stdout, what = 'The script') {
  const lines = stdout.split(/\r?\n/);
  const begin = lines.lastIndexOf(JSON_BEGIN);
  const end = begin < 0 ? -1 : lines.indexOf(JSON_END, begin + 1);
  if (begin < 0 || end < 0) throw new KitError(`${what} printed no result between "${JSON_BEGIN}" and "${JSON_END}".`);
  const text = lines.slice(begin + 1, end).join('\n');
  try {
    return JSON.parse(text);
  } catch (err) {
    throw new KitError(`${what} printed a result that isn't valid JSON: ${err.message}`);
  }
}

/**
 * The useful end of a failed Python run's output: the last lines, ending with the exception,
 * without the kit's bootstrap frames and Python's ~~~^^^ underlines.
 */
export function errorTail(output, lines = 12) {
  const all = output.trim().split('\n');
  return all
    .filter((l, i) => {
      if (!l.trim() || /^\s*[~^]+\s*$/.test(l)) return false;
      if (/^\s*File "<(string|frozen runpy)>"/.test(l)) return false;
      // the bootstrap's source line, which Python shows under its frame (runpy's frames have none)
      return !/^\s*File "<string>"/.test(all[i - 1] ?? '');
    })
    .slice(-lines)
    .map((l) => `  ${l}`)
    .join('\n');
}
