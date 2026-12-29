/**
 * Read-only access to the website's git repository. Nothing here writes to it: files are read
 * from a commit with `git show`, never from the working tree, so uncommitted changes, local
 * databases and env files in the website repo are never touched.
 */
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { KitError } from './config.mjs';

/** Runs git in the website repo and returns its output (trimmed). */
export function git(repo, args, { encoding = 'utf8' } = {}) {
  try {
    const out = execFileSync('git', ['-C', repo, ...args], { encoding, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 256 << 20 });
    return encoding ? out.trim() : out;
  } catch (err) {
    const message = String(err.stderr || err.message).trim();
    throw new KitError(`git ${args.join(' ')} failed in ${repo}: ${message}`);
  }
}

/** Checks the website repo exists and is a git repository. */
export function checkRepo(repo) {
  if (!existsSync(repo)) throw new KitError(`The website repo isn't there: ${repo} (site.repo in guide.config.json).`);
  try {
    execFileSync('git', ['-C', repo, 'rev-parse', '--git-dir'], { stdio: 'ignore' });
  } catch {
    throw new KitError(`${repo} isn't a git repository. site.repo must point at the website's git checkout.`);
  }
}

/** The full commit hash a ref (HEAD, a branch, a tag) points at. */
export function resolveCommit(repo, ref) {
  try {
    return git(repo, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]);
  } catch {
    throw new KitError(`"${ref}" (site.ref in guide.config.json) isn't a commit, branch or tag in the website repo ${repo}.`);
  }
}

/** A file's text at a commit, or null when the commit has no such file. */
export function readAt(repo, commit, path) {
  try {
    return execFileSync('git', ['-C', repo, 'show', `${commit}:${path}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 256 << 20 });
  } catch {
    return null;
  }
}

/** Every file path at a commit, optionally only under `dir`. */
export function filesAt(repo, commit, dir = '') {
  const out = git(repo, ['ls-tree', '-r', '--name-only', commit, ...(dir ? ['--', dir] : [])]);
  return out ? out.split('\n') : [];
}

/**
 * What a site built with wagtail-astro-starter has: a Wagtail backend run with uv, and an Astro
 * frontend installed with pnpm. The kit needs every one of these files.
 */
export const LAYOUT = ['backend/manage.py', 'backend/pyproject.toml', 'backend/uv.lock', 'frontend/package.json', 'frontend/pnpm-lock.yaml'];

/** The files from LAYOUT the website lacks at a commit (empty: it looks like a starter site). */
export function missingLayout(repo, commit) {
  const present = new Set(filesAt(repo, commit).filter((f) => LAYOUT.includes(f)));
  return LAYOUT.filter((f) => !present.has(f));
}

/** Throws unless the website at `commit` has the starter's layout (backend/ and frontend/). */
export function checkLayout(repo, commit) {
  const missing = missingLayout(repo, commit);
  if (!missing.length) return;
  throw new KitError(
    `The website at ${commit.slice(0, 7)} doesn't look like a wagtail-astro-starter site: it has no ${missing.join(', ')}. ` +
      'The kit expects a Wagtail backend in backend/ (run with uv) and an Astro frontend in frontend/ (installed with pnpm). Check site.repo in guide.config.json.',
  );
}

/** The version of a package pinned in a uv.lock file's text, or null. */
export function lockedVersion(uvLock, name) {
  if (!uvLock) return null;
  const normal = (n) => n.toLowerCase().replace(/[-_.]+/g, '-');
  for (const block of uvLock.split(/^\[\[package\]\]$/m).slice(1)) {
    const pkg = /^name = "([^"]+)"$/m.exec(block)?.[1];
    if (pkg && normal(pkg) === normal(name)) return /^version = "([^"]+)"$/m.exec(block)?.[1] ?? null;
  }
  return null;
}

/** The `version` in the [project] table of a pyproject.toml file's text, or null. */
export function projectVersion(pyproject) {
  if (!pyproject) return null;
  const table = /^\[project\][^\n]*\n([\s\S]*?)(?=^\[|$(?![\s\S]))/m.exec(pyproject)?.[1] ?? '';
  return /^version\s*=\s*["']([^"']+)["']/m.exec(table)?.[1] ?? null;
}

/**
 * What the kit can tell about the website at a commit without running it: the Wagtail and Django
 * versions in backend/uv.lock, the Python version uv installs (backend/.python-version), the
 * starter version the backend carries (backend/pyproject.toml), and the pnpm version and Node
 * range the frontend asks for (frontend/package.json).
 */
export function siteFactsAt(repo, commit) {
  const lock = readAt(repo, commit, 'backend/uv.lock');
  let pnpm = null;
  let node = null;
  try {
    const pkg = JSON.parse(readAt(repo, commit, 'frontend/package.json') ?? '{}');
    if (typeof pkg.packageManager === 'string' && pkg.packageManager.startsWith('pnpm@')) pnpm = pkg.packageManager.slice(5).split('+')[0];
    if (typeof pkg.engines?.node === 'string') node = pkg.engines.node;
  } catch {}
  return {
    wagtail: lockedVersion(lock, 'wagtail'),
    django: lockedVersion(lock, 'django'),
    python: readAt(repo, commit, 'backend/.python-version')?.trim() || null,
    starter: projectVersion(readAt(repo, commit, 'backend/pyproject.toml')),
    pnpm,
    node,
  };
}

/**
 * The lowest Node version a simple engines range (">=24.22.0", "^24.22", "24") allows, as
 * [major, minor, patch], or null for ranges the kit doesn't read.
 */
export function minimumNode(range) {
  const m = /^\s*(?:>=|\^|~)?\s*v?(\d+)(?:\.(\d+))?(?:\.(\d+))?\s*$/.exec(range ?? '');
  return m ? [Number(m[1]), Number(m[2] ?? 0), Number(m[3] ?? 0)] : null;
}
