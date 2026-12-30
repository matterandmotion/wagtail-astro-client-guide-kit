/**
 * The local copy of the website: a snapshot of the website repo at one commit, with its own
 * dependencies and a fresh SQLite database, running in dev mode on localhost. The Wagtail backend
 * runs with Django's runserver on 127.0.0.1:<site.backendPort>, the Astro frontend with
 * `astro dev` on localhost:<site.port>. It lives in .local-site/ and never shares anything with
 * the website repo or the developer's own databases, uploads or settings.
 *
 *   .local-site/
 *     site/            the website at site.ref (git archive): backend/, frontend/
 *     state.json       commit, ports, process ids, Wagtail version, when it was seeded
 *     login.json       the local admin user's email and password (made up, random)
 *     secrets.json     the local copy's own random keys and tokens
 *     backend.pid, frontend.pid, backend.log, frontend.log, install.log, setup.log
 *
 * Other commands use ensureSite, stopSite, siteState, runManage and runDjangoScript.
 */
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { delimiter, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { KitError, ROOT } from './config.mjs';
import { djangoScriptArgs, errorTail, pythonOf, readKitJson, runPython } from './backend.mjs';
import { answers, assertLocal, waitFor } from './local.mjs';
import { sampleFingerprint, seedLocalCopy } from './seed.mjs';
import { checkLayout, checkRepo, readAt, resolveCommit } from './site-repo.mjs';

export const DIR = join(ROOT, '.local-site');
export const PATHS = {
  dir: DIR,
  site: join(DIR, 'site'),
  backend: join(DIR, 'site', 'backend'),
  frontend: join(DIR, 'site', 'frontend'),
  state: join(DIR, 'state.json'),
  login: join(DIR, 'login.json'),
  secrets: join(DIR, 'secrets.json'),
  // empty stand-ins for the developer's home and config folders, so neither the backend nor the
  // frontend's Cloudflare tooling finds a saved login
  home: join(DIR, 'home'),
  xdg: join(DIR, 'home', '.config'),
  installLog: join(DIR, 'install.log'),
  setupLog: join(DIR, 'setup.log'),
  backendLog: join(DIR, 'backend.log'),
  frontendLog: join(DIR, 'frontend.log'),
  backendPid: join(DIR, 'backend.pid'),
  frontendPid: join(DIR, 'frontend.pid'),
};

const KIT_LIB = dirname(fileURLToPath(import.meta.url));
const INFO_SCRIPT = join(KIT_LIB, 'local-info.py');
const LOGIN_SCRIPT = join(KIT_LIB, 'local-login.py');

const readJson = (file, fallback) => {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
};
const writeJson = (file, value, mode) => {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, mode ? { mode } : undefined);
};
export const readState = () => readJson(PATHS.state, {});
export const writeState = (state) => writeJson(PATHS.state, state);
const shown = (file) => relative(ROOT, file);

/** The local copy's state.json (commit, ports, process ids, versions, seeding), or null. */
export function siteState(_config) {
  return readJson(PATHS.state, null);
}

export const frontendUrl = (port) => `http://localhost:${port}`;
// 127.0.0.1, not localhost: runserver listens on IPv4 only, and the admin's origin must be the
// CMS_URL the frontend knows, or its previews refuse to show in the admin's preview panel
export const backendUrl = (port) => `http://127.0.0.1:${port}`;
export const adminUrl = (port) => `${backendUrl(port)}/admin/`;

// ---------------------------------------------------------------------------------------------
// The environment

/** Variables the local copy keeps from the developer's environment: where things are, and the language. */
const KEEP = new Set(['PATH', 'USER', 'LOGNAME', 'SHELL', 'LANG', 'LANGUAGE', 'TERM', 'TMPDIR', 'TMP', 'TEMP', 'SYSTEMROOT', 'SystemRoot', 'COMSPEC', 'PATHEXT', 'WINDIR']);
const KEEP_PREFIX = /^(LC_|MISE_|ASDF_|VOLTA_|FNM_|NVM_)/;
/** Kept for installs only: proxies, certificates, caches and package manager settings. */
const INSTALL_KEEP = new Set(['HOME', 'XDG_CONFIG_HOME', 'XDG_CACHE_HOME', 'XDG_DATA_HOME', 'XDG_STATE_HOME', 'APPDATA', 'LOCALAPPDATA', 'USERPROFILE',
  'HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY', 'ALL_PROXY', 'http_proxy', 'https_proxy', 'no_proxy', 'all_proxy', 'SSL_CERT_FILE', 'SSL_CERT_DIR', 'NODE_EXTRA_CA_CERTS']);
const INSTALL_PREFIX = /^(UV_|PNPM_|COREPACK_)/;
/**
 * Never passed, whatever the lists above say: anything naming Cloudflare, R2, AWS, a database, a
 * deploy hook, email or a credential, and uv settings that would put the backend's packages
 * somewhere else.
 */
export const NEVER = /CLOUDFLARE|(^|_)CF_|^CF|(^|_)R2_|AWS|DATABASE|^DB_|POSTGRES|^PG|DEPLOY|HOOK|E?MAIL|SMTP|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIAL|(^|_)KEY$|_KEY_|^UV_PROJECT_ENVIRONMENT$|^UV_PUBLISH|VIRTUAL_ENV/i;

/**
 * The environment the local copy runs in, built from scratch rather than copied from this shell:
 * only the variables above, with the kit's Node first on PATH. Running servers and commands get an
 * empty home folder of their own (no saved Cloudflare login, no user settings); installs keep the
 * real one, where package managers keep their caches and registry settings.
 * The copy runs in UTC, as hosted servers do: dates the website prints come out as they do live,
 * not in the developer's own time zone, which screenshots would otherwise give away.
 * @param {{ forInstall?: boolean, source?: Record<string, string | undefined> }} [options]
 */
export function safeEnv({ forInstall = false, source = process.env } = {}) {
  const env = {};
  for (const [key, value] of Object.entries(source)) {
    if (value === undefined || NEVER.test(key)) continue;
    if (KEEP.has(key) || KEEP_PREFIX.test(key) || (forInstall && (INSTALL_KEEP.has(key) || INSTALL_PREFIX.test(key)))) env[key] = value;
  }
  env.PATH = [dirname(process.execPath), env.PATH].filter(Boolean).join(delimiter);
  Object.assign(env, {
    TZ: 'UTC',
    ASTRO_TELEMETRY_DISABLED: '1',
    CF_SEND_TELEMETRY: '0',
    WRANGLER_SEND_METRICS: 'false',
    DO_NOT_TRACK: '1',
    PYTHONUNBUFFERED: '1',
    PYTHONUTF8: '1',
    PYTHONIOENCODING: 'utf-8',
  });
  if (!forInstall) Object.assign(env, { HOME: PATHS.home, USERPROFILE: PATHS.home, XDG_CONFIG_HOME: PATHS.xdg });
  return env;
}

/** Makes the empty home folder the local copy's servers and commands run with. */
const prepareHome = () => mkdirSync(PATHS.xdg, { recursive: true });

/** The local copy's own keys and tokens: random, made once, shared by its backend and frontend. */
export function localSecrets() {
  const saved = readJson(PATHS.secrets, null);
  if (saved?.secretKey && saved.buildToken && saved.previewToken && saved.signingSecret) return saved;
  const random = (n) => randomBytes(n).toString('base64url');
  const secrets = { secretKey: random(48), buildToken: random(24), previewToken: random(24), signingSecret: random(24) };
  writeJson(PATHS.secrets, secrets, 0o600);
  return secrets;
}

/** The backend's environment: the safe one, plus what the starter's local settings read. */
export function backendEnv(config, secrets = localSecrets()) {
  const { port, backendPort } = config.site;
  return {
    ...safeEnv(),
    WORK_ENV: 'local',
    SECRET_KEY: secrets.secretKey,
    ALLOWED_HOSTS: 'localhost,127.0.0.1',
    WAGTAILADMIN_BASE_URL: backendUrl(backendPort),
    FRONTEND_URL: frontendUrl(port),
    HEADLESS_BUILD_TOKEN: secrets.buildToken,
    HEADLESS_PREVIEW_TOKEN: secrets.previewToken,
    FORMS_SIGNING_SECRET: secrets.signingSecret,
  };
}

/** The frontend's build settings (.env) and Worker secrets (.dev.vars) for the local copy. */
export function frontendSettings(config, secrets = localSecrets()) {
  return {
    env: { CMS_URL: backendUrl(config.site.backendPort), CMS_BUILD_TOKEN: secrets.buildToken, IMAGE_TRANSFORMS: 'off' },
    devVars: { CMS_PREVIEW_TOKEN: secrets.previewToken, FORMS_SIGNING_SECRET: secrets.signingSecret },
  };
}

/**
 * An env file made from the website's example: each variable in `values` set (its line
 * uncommented, or added at the end), everything else as the example has it.
 * @param {string | null} example the text of .env.example (null: none)
 * @param {Record<string, string>} values
 */
export function fillEnvFile(example, values) {
  const done = new Set();
  const lines = (example ?? '').split('\n').map((line) => {
    const key = /^\s*#?\s*([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(line)?.[1];
    if (!key || !(key in values) || done.has(key)) return line;
    done.add(key);
    return `${key}=${values[key]}`;
  });
  const missing = Object.keys(values).filter((k) => !done.has(k));
  const head = '# Written by the guide kit for the local copy (npm run site rewrites it).';
  const body = lines.join('\n').trimEnd();
  return `${head}\n${body}${missing.length ? `\n\n${missing.map((k) => `${k}=${values[k]}`).join('\n')}` : ''}\n`;
}

/**
 * Writes frontend/.env and frontend/.dev.vars from the website's examples. Unchanged files aren't
 * written again: the dev server restarts when they change.
 */
function writeFrontendSettings(config) {
  const { env, devVars } = frontendSettings(config);
  const example = (name) => (existsSync(join(PATHS.frontend, name)) ? readFileSync(join(PATHS.frontend, name), 'utf8') : null);
  for (const [name, values] of [['.env', env], ['.dev.vars', devVars]]) {
    const file = join(PATHS.frontend, name);
    const text = fillEnvFile(example(`${name}.example`), values);
    if (!existsSync(file) || readFileSync(file, 'utf8') !== text) writeFileSync(file, text, { mode: 0o600 });
  }
}

/** Warnings about things outside the kit's control that could still reach real resources. */
export function safetyNotes(dir = PATHS.site) {
  const notes = [];
  const committed = [];
  for (const sub of ['', 'backend', 'frontend']) {
    const d = join(dir, sub);
    if (!existsSync(d)) continue;
    for (const f of readdirSync(d)) if (/^(\.env|\.dev\.vars)/.test(f) && !/example|sample|template/.test(f)) committed.push(join(sub, f));
  }
  if (committed.length) {
    notes.push(`The website repo commits ${committed.join(', ')}. The kit writes its own frontend settings, but check with the developer that the repo holds no real credentials.`);
  }
  const cloudflare = ['cloudflare.config.ts', 'wrangler.jsonc', 'wrangler.json', 'wrangler.toml']
    .map((f) => join(dir, 'frontend', f))
    .filter((f) => existsSync(f))
    .map((f) => readFileSync(f, 'utf8'))
    .join('\n');
  if (/["']?(remote|experimental_remote)["']?\s*[:=]\s*true/.test(cloudflare)) {
    notes.push("The frontend's Cloudflare config marks a binding as remote: in dev it would use the real Cloudflare resource. The local copy has no Cloudflare login, so it should fail to connect rather than reach it; check with the developer before going on.");
  }
  return notes;
}

// ---------------------------------------------------------------------------------------------
// The snapshot and its dependencies

export const BACKEND_LOCKS = ['backend/uv.lock', 'backend/pyproject.toml', 'backend/.python-version'];
export const FRONTEND_LOCKS = ['frontend/pnpm-lock.yaml', 'frontend/package.json', 'frontend/pnpm-workspace.yaml', 'frontend/.npmrc', 'frontend/.node-version'];

/** A fingerprint of some of the website's files at a commit: when it changes, dependencies are reinstalled. */
export function filesHash(repo, commit, files) {
  const hash = createHash('sha256');
  for (const file of files) hash.update(`${file}\u0000${readAt(repo, commit, file) ?? ''}\u0000`);
  return hash.digest('hex').slice(0, 16);
}

/** Removes everything in `dir` except the paths in `keep` (relative, like "backend/.venv"). */
export function clearExcept(dir, keep = []) {
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir)) {
    const inner = keep.filter((k) => k.startsWith(`${name}/`)).map((k) => k.slice(name.length + 1));
    if (keep.includes(name)) continue;
    if (inner.length) clearExcept(join(dir, name), inner);
    else rmSync(join(dir, name), { recursive: true, force: true });
  }
}

/**
 * Unpacks the website at `commit` into .local-site/site with `git archive`, which reads the repo
 * without touching its working tree. Everything already there goes first (the local database and
 * uploads with it), except the dependency folders named in `keep`.
 */
export async function unpackSnapshot(repo, commit, { keep = [] } = {}) {
  mkdirSync(PATHS.site, { recursive: true });
  clearExcept(PATHS.site, keep);
  await new Promise((resolvePromise, reject) => {
    const archive = spawn('git', ['-C', repo, 'archive', '--format=tar', commit], { stdio: ['ignore', 'pipe', 'pipe'] });
    const tar = spawn('tar', ['-x', '-f', '-', '-C', PATHS.site], { stdio: ['pipe', 'ignore', 'pipe'] });
    archive.stdout.pipe(tar.stdin);
    let errors = '';
    archive.stderr.on('data', (d) => (errors += d));
    tar.stderr.on('data', (d) => (errors += d));
    let pending = 2;
    const done = (code) => {
      if (code !== 0) reject(new KitError(`Unpacking the website at ${commit.slice(0, 7)} failed: ${errors.trim()}`));
      else if (--pending === 0) resolvePromise();
    };
    archive.on('close', done);
    tar.on('close', done);
  });
  // a database or uploads committed by mistake would not be a fresh start
  for (const f of ['db.sqlite3', 'db.sqlite3-journal', 'db.sqlite3-wal', 'db.sqlite3-shm', 'media']) rmSync(join(PATHS.backend, f), { recursive: true, force: true });
  if (existsSync(join(PATHS.site, '.gitmodules'))) {
    console.log('note: the website uses git submodules; git archive leaves them out of the local copy.');
  }
}

/** Runs an install command in the snapshot, its output going to install.log. */
function install(label, cmd, args, cwd) {
  appendFileSync(PATHS.installLog, `\n$ ${cmd} ${args.join(' ')}   (in ${relative(PATHS.site, cwd)})\n`);
  const log = openSync(PATHS.installLog, 'a');
  const result = spawnSync(cmd, args, { cwd, env: safeEnv({ forInstall: true }), stdio: ['ignore', log, log], shell: process.platform === 'win32' });
  if (result.error?.code === 'ENOENT') throw new KitError(`${label} needs ${cmd}, which isn't installed here. Run npm run kit -- doctor.`);
  if (result.status !== 0) {
    const tail = readFileSync(PATHS.installLog, 'utf8').trim().split('\n').slice(-15).join('\n');
    throw new KitError(`${cmd} ${args.join(' ')} failed in the local copy (full log: ${shown(PATHS.installLog)}):\n${tail}`);
  }
}

/** Installs the backend's Python and packages (uv installs the Python of backend/.python-version). */
export function installBackend() {
  install("The website's backend", 'uv', ['sync', '--frozen'], PATHS.backend);
}

/** Installs the frontend's packages with pnpm, exactly as its lockfile says. */
export function installFrontend() {
  install("The website's frontend", 'pnpm', ['install', '--frozen-lockfile', '--config.confirm-modules-purge=false'], PATHS.frontend);
}

/** The JavaScript file behind a package's command (its "bin"), in a folder's node_modules. */
export function binOf(dir, pkg, name = pkg) {
  let manifest;
  try {
    manifest = JSON.parse(readFileSync(join(dir, 'node_modules', pkg, 'package.json'), 'utf8'));
  } catch {
    throw new KitError(`${pkg} isn't installed in ${dir}.`);
  }
  const bin = typeof manifest.bin === 'string' ? manifest.bin : manifest.bin?.[name];
  if (!bin) throw new KitError(`${pkg} has no "${name}" command.`);
  return { file: join(dir, 'node_modules', pkg, bin), version: manifest.version, dir: join(dir, 'node_modules', pkg) };
}

// ---------------------------------------------------------------------------------------------
// The servers

/** True when something accepts connections on the port, on IPv4 or IPv6 loopback. */
export async function portInUse(port) {
  const tryHost = (host) =>
    new Promise((resolvePromise) => {
      const socket = connect({ port, host });
      socket.once('connect', () => {
        socket.destroy();
        resolvePromise(true);
      });
      socket.once('error', () => resolvePromise(false));
    });
  return (await tryHost('127.0.0.1')) || (await tryHost('::1'));
}

/** Waits for a stopped server to let go of its port. */
export async function waitUntilFree(port, timeoutMs = 30_000) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    if (!(await portInUse(port))) return;
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new KitError(`The local copy didn't stop: port ${port} is still in use.`);
}

const readPid = (file) => {
  const pid = Number(existsSync(file) ? readFileSync(file, 'utf8').trim() : NaN);
  return Number.isInteger(pid) && pid > 0 ? pid : null;
};

/** The command line of a running process, or null when there's none (or it can't be read). */
function commandLine(pid) {
  try {
    return readFileSync(`/proc/${pid}/cmdline`, 'utf8').replaceAll('\u0000', ' ');
  } catch {}
  try {
    return execFileSync('ps', ['-o', 'command=', '-p', String(pid)], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || null;
  } catch {
    return null;
  }
}

/**
 * True when the process runs and is one of this guide's local copy servers (its command line
 * names this .local-site folder), so a process id reused by another program is never stopped.
 */
export function isOurProcess(pid) {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
  } catch {
    return false;
  }
  const command = commandLine(pid);
  return command === null || command.includes(PATHS.site);
}

/** The process id of one of the local copy's servers ('backend' or 'frontend') when it runs, else null. */
export function runningPid(which) {
  const pid = readPid(which === 'backend' ? PATHS.backendPid : PATHS.frontendPid);
  return isOurProcess(pid) ? pid : null;
}

/** Stops a server and everything it started (it leads its own process group). */
async function stopProcess(which) {
  const file = which === 'backend' ? PATHS.backendPid : PATHS.frontendPid;
  const pid = runningPid(which);
  rmSync(file, { force: true });
  if (!pid) return false;
  const signal = (name) => {
    try {
      process.kill(-pid, name);
    } catch {}
  };
  signal('SIGTERM');
  for (let i = 0; i < 50 && isOurProcess(pid); i++) await new Promise((r) => setTimeout(r, 200));
  // whatever is left of the group (workerd, a server's workers) goes too
  signal('SIGKILL');
  return true;
}

/** The last lines of a log, without stack traces: why a server stopped. */
export function logTail(file, lines = 12) {
  if (!existsSync(file)) return '';
  return readFileSync(file, 'utf8')
    .replace(/\u001b\[[0-9;]*m/g, '')
    .split('\n')
    .filter((line) => line.trim() && !/^\s+at /.test(line) && !/^\s*(Location|Stack trace):\s*$/.test(line) && !/node_modules\//.test(line))
    .slice(-lines)
    .map((l) => `  ${l.trim()}`)
    .join('\n');
}

/** Starts a server detached from this process, in its own process group, logging to `log`. */
function startDetached(which, cmd, args, { cwd, env, log }) {
  prepareHome();
  const out = openSync(log, 'w');
  const child = spawn(cmd, args, { cwd, env, detached: true, stdio: ['ignore', out, out] });
  writeFileSync(which === 'backend' ? PATHS.backendPid : PATHS.frontendPid, String(child.pid));
  let exited = false;
  child.on('exit', () => (exited = true));
  child.unref();
  return { pid: child.pid, alive: () => !exited };
}

async function startBackend(config) {
  const port = config.site.backendPort;
  const { pid, alive } = startDetached('backend', pythonOf(PATHS.backend), ['manage.py', 'runserver', `127.0.0.1:${port}`, '--noreload'], {
    cwd: PATHS.backend,
    env: backendEnv(config),
    log: PATHS.backendLog,
  });
  try {
    await waitFor(`${backendUrl(port)}/healthz`, { timeoutMs: 90_000, alive });
  } catch (err) {
    throw new KitError(`The local copy's backend didn't start: ${err.message}\nThe end of ${shown(PATHS.backendLog)}:\n${logTail(PATHS.backendLog)}`);
  }
  return pid;
}

async function startFrontend(config) {
  const { port } = config.site;
  const astro = binOf(PATHS.frontend, 'astro');
  const { env } = frontendSettings(config);
  const { pid, alive } = startDetached('frontend', process.execPath, [astro.file, 'dev', '--port', String(port), '--host', '127.0.0.1'], {
    cwd: PATHS.frontend,
    env: { ...safeEnv(), ...env },
    log: PATHS.frontendLog,
  });
  try {
    // the first start syncs every page from the backend and prepares the dev server's modules
    await waitFor(`${frontendUrl(port)}/`, { timeoutMs: 300_000, alive });
  } catch (err) {
    throw new KitError(`The local copy's frontend didn't start: ${err.message}\nThe end of ${shown(PATHS.frontendLog)}:\n${logTail(PATHS.frontendLog)}`);
  }
  return pid;
}

/** True when the backend answers its health check. */
export const backendUp = (port) => answers(`${backendUrl(port)}/healthz`);
/** True when the frontend's home page answers. */
export const frontendUp = (port) => answers(`${frontendUrl(port)}/`);

async function ensureFree(port, setting) {
  if (await portInUse(port)) {
    throw new KitError(`Port ${port} is in use by another program, so the local copy can't use it. Stop that program, or set another ${setting} in guide.config.json.`);
  }
}

/** Stops the local copy's servers, if they run. Its database and uploads are kept. */
export async function stopSite(config) {
  const state = readState();
  const stopped = { backend: await stopProcess('backend'), frontend: await stopProcess('frontend') };
  const ports = [state.ports?.backend, state.ports?.frontend, config?.site?.backendPort, config?.site?.port];
  if (stopped.backend || stopped.frontend) {
    for (const port of new Set(ports.filter(Boolean))) {
      try {
        await waitUntilFree(port, 15_000);
      } catch {}
    }
  }
  if (state.pids) writeState({ ...state, pids: { backend: null, frontend: null } });
  return stopped;
}

// ---------------------------------------------------------------------------------------------
// Running code in the backend

function checkInstalled() {
  if (!existsSync(join(PATHS.backend, 'manage.py')) || !existsSync(join(PATHS.backend, '.venv'))) {
    throw new KitError('There is no local copy of the website yet. Start one with: npm run site');
  }
  prepareHome();
}

/**
 * Runs `manage.py <args>` in the local copy's backend, with its safe environment. Never throws for
 * a failed command: check `code`.
 * @returns {Promise<{ stdout: string, stderr: string, code: number }>}
 */
export async function runManage(config, args, { input, timeoutMs } = {}) {
  checkInstalled();
  return runPython({ backendDir: PATHS.backend, env: backendEnv(config), args: ['manage.py', ...args.map(String)], input, timeoutMs });
}

/**
 * Runs a Python file in the local copy's backend with Django set up (settings as manage.py
 * chooses them), the backend's interpreter and its safe environment; sys.argv[1:] = args.
 * Returns what it printed. Throws a KitError, with the end of the traceback, when it fails.
 * Scripts print their JSON result between "---KIT-JSON-BEGIN---" and "---KIT-JSON-END---"
 * (or call kit_json(value)); readKitJson in kit/lib/backend.mjs reads it back.
 */
export async function runDjangoScript(config, scriptPath, args = [], { timeoutMs } = {}) {
  checkInstalled();
  const script = isAbsolute(scriptPath) ? scriptPath : resolve(scriptPath);
  if (!existsSync(script)) throw new KitError(`No such script: ${script}`);
  const { stdout, stderr, code } = await runPython({ backendDir: PATHS.backend, env: backendEnv(config), args: djangoScriptArgs(script, args), timeoutMs });
  if (code !== 0) throw new KitError(`${shown(script).startsWith('..') ? script : shown(script)} failed in the local copy:\n${errorTail(`${stdout}\n${stderr}`)}`);
  return stdout;
}

// ---------------------------------------------------------------------------------------------
// Setting it up

/** The local admin user: made up, with a random password, kept across fresh databases. */
export function localLogin() {
  const saved = readJson(PATHS.login, null);
  if (saved?.email && saved.password) return saved;
  const login = { email: 'admin@example.com', password: randomBytes(18).toString('base64url') };
  writeJson(PATHS.login, login, 0o600);
  return login;
}

/** Checks the backend keeps its data inside the local copy, before anything is written to it. */
export function checkLocalData(info, backendDir = PATHS.backend) {
  const inside = (p) => {
    const rel = relative(backendDir, resolve(backendDir, p));
    return rel && !rel.startsWith('..') && !isAbsolute(rel);
  };
  if (!/sqlite3/.test(info.databaseEngine) || !inside(info.databaseName)) {
    throw new KitError(
      `The website's local settings use the database ${info.databaseName || '(unnamed)'} (${info.databaseEngine || 'unknown engine'}), not a SQLite file inside the local copy. ` +
        "The kit won't migrate or seed a database outside .local-site/. The starter's local settings (WORK_ENV=local) use backend/db.sqlite3; ask the developer how this site runs locally.",
    );
  }
  if (!/FileSystemStorage/.test(info.mediaStorage) || !inside(info.mediaRoot)) {
    throw new KitError(`The website's local settings keep uploads in ${info.mediaStorage || 'an unknown storage'} at ${info.mediaRoot}, not in files inside the local copy. The kit won't upload anything there.`);
  }
}

/** Runs a setup step, its output going to setup.log; a failed manage.py command throws. */
async function step(label, run, { check = true } = {}) {
  appendFileSync(PATHS.setupLog, `\n== ${label}\n`);
  let result;
  try {
    result = await run();
  } catch (err) {
    appendFileSync(PATHS.setupLog, `${err.message}\n`);
    throw err;
  }
  if (typeof result === 'string') appendFileSync(PATHS.setupLog, result);
  else {
    appendFileSync(PATHS.setupLog, `${result.stdout}${result.stderr}`);
    if (check && result.code !== 0) throw new KitError(`${label} failed in the local copy (log: ${shown(PATHS.setupLog)}):\n${errorTail(`${result.stdout}\n${result.stderr}`)}`);
  }
  return result;
}

/** Migrates the fresh database, adds the admin user and the content, and brings snapshots up to date. */
async function setUpDatabase(config, log) {
  writeFileSync(PATHS.setupLog, '');
  const info = readKitJson(await step('Reading the backend\'s settings', () => runDjangoScript(config, INFO_SCRIPT)), 'local-info.py');
  checkLocalData(info);
  log('Making a fresh database (manage.py migrate)');
  await step('manage.py migrate', () => runManage(config, ['migrate', '--noinput']));
  const commands = new Set((await step('manage.py help --commands', () => runManage(config, ['help', '--commands']))).stdout.split('\n').map((l) => l.trim()).filter(Boolean));
  // before the content, so sample/local-data.py can name the local admin (as an owner or author)
  const login = localLogin();
  log(`Adding the local admin user (${login.email}, password in ${shown(PATHS.login)})`);
  readKitJson(await step('Adding the local admin user', () => runDjangoScript(config, LOGIN_SCRIPT, [login.email, login.password])), 'local-login.py');
  const seeded = await seedLocalCopy({
    root: ROOT,
    commands,
    mediaRoot: resolve(PATHS.backend, info.mediaRoot),
    liveUrl: config.site.url,
    log,
    // seedLocalCopy checks the results itself
    runManage: (args, options) => step(`manage.py ${args.join(' ')}`, () => runManage(config, args, options), { check: false }),
    runDjangoScript: (script, args, options) => step(`python ${shown(script)}`, () => runDjangoScript(config, script, args, options)),
  });
  // loaddata saves bypass the signals that keep the starter's page snapshots current
  if (commands.has('rebuild_snapshots')) {
    log('Bringing the page snapshots up to date (manage.py rebuild_snapshots --no-build)');
    await step('manage.py rebuild_snapshots', () => runManage(config, ['rebuild_snapshots', '--no-build']));
  }
  if (commands.has('tick')) {
    log('Running the background tasks the content queued (manage.py tick)');
    await step('manage.py tick', () => runManage(config, ['tick']));
  }
  return { info, seeded };
}

/**
 * Starts the local copy, or reuses what's already there: unpacks the website at site.ref when the
 * commit changed (a fresh database), installs dependencies when they changed, sets up the
 * database when it's new or its content changed, and starts whichever server isn't running.
 * `reset` throws the database away and starts again. Returns where everything is.
 * @param {ReturnType<import('./config.mjs').loadConfig>} config
 * @param {{ quiet?: boolean, reset?: boolean }} [options]
 */
export async function ensureSite(config, { quiet = false, reset = false } = {}) {
  const log = quiet ? () => {} : (line) => console.log(line);
  const { repo, port, backendPort } = config.site;
  if (port === backendPort) throw new KitError('site.port and site.backendPort must differ (guide.config.json).');
  checkRepo(repo);
  const commit = resolveCommit(repo, config.site.ref);
  checkLayout(repo, commit);
  mkdirSync(DIR, { recursive: true });

  let state = readState();
  const deps = { backend: filesHash(repo, commit, BACKEND_LOCKS), frontend: filesHash(repo, commit, FRONTEND_LOCKS) };
  const sample = sampleFingerprint(ROOT);
  const unpacked = state.commit === commit && existsSync(join(PATHS.backend, 'manage.py')) && existsSync(join(PATHS.frontend, 'package.json'));
  const dbReady = unpacked && !reset && state.ready === true && state.sample === sample && existsSync(PATHS.login);
  const samePorts = state.ports?.frontend === port && state.ports?.backend === backendPort;

  // what runs and can stay: only when nothing it was started with has changed
  const keep = { backend: false, frontend: false };
  if (dbReady && samePorts) {
    keep.backend = Boolean(runningPid('backend')) && (await backendUp(backendPort));
    keep.frontend = keep.backend && Boolean(runningPid('frontend')) && (await frontendUp(port));
  }
  for (const which of ['frontend', 'backend']) {
    if (keep[which] || !(await stopProcess(which)) || !state.ports?.[which]) continue;
    try {
      await waitUntilFree(state.ports[which], 15_000);
    } catch {}
  }

  if (state.commit && state.commit !== commit) {
    // said even when quiet: everything the guide took from the old commit may now be out of date
    console.warn(
      `warning: the website moved from ${state.commit.slice(0, 12)} to ${commit.slice(0, 12)} (site.ref is "${config.site.ref}"), so the local copy starts over with a fresh database.\n` +
        '  Run npm run discover again and look at the shots. While writing, set site.ref to a commit hash so it stays put.',
    );
  }
  if (!dbReady) {
    const venv = existsSync(join(PATHS.backend, '.venv')) && state.deps?.backend === deps.backend;
    const modules = existsSync(join(PATHS.frontend, 'node_modules')) && state.deps?.frontend === deps.frontend;
    const why = reset ? 'a fresh database (reset)' : unpacked ? 'a fresh database (the sample content changed, or the last setup did not finish)' : `the website at ${commit.slice(0, 12)}`;
    log(`Unpacking ${unpacked ? 'the website again for ' : ''}${why}`);
    await unpackSnapshot(repo, commit, { keep: [...(venv ? ['backend/.venv'] : []), ...(modules ? ['frontend/node_modules'] : [])] });
    // the frontend's content store belongs to the old database
    rmSync(join(PATHS.frontend, 'node_modules', '.astro'), { recursive: true, force: true });
    state = { commit, deps: { backend: venv ? deps.backend : null, frontend: modules ? deps.frontend : null }, ready: false };
    writeState(state);
    for (const note of safetyNotes()) log(`note: ${note}`);
  }

  if (state.deps?.backend !== deps.backend || !existsSync(join(PATHS.backend, '.venv'))) {
    log(`Installing the backend's Python and packages with uv (log: ${shown(PATHS.installLog)})`);
    installBackend();
    state = { ...state, deps: { ...state.deps, backend: deps.backend } };
    writeState(state);
  }
  if (state.deps?.frontend !== deps.frontend || !existsSync(join(PATHS.frontend, 'node_modules'))) {
    log(`Installing the frontend's packages with pnpm (log: ${shown(PATHS.installLog)})`);
    installFrontend();
    state = { ...state, deps: { ...state.deps, frontend: deps.frontend } };
    writeState(state);
  }

  if (!dbReady) {
    const { info, seeded } = await setUpDatabase(config, log);
    state = {
      ...state,
      wagtail: info.wagtail,
      django: info.django,
      python: info.python,
      sample,
      seeded: { ...seeded, at: new Date().toISOString() },
      ready: true,
    };
    writeState(state);
  }

  writeFrontendSettings(config);
  const pids = { backend: keep.backend ? runningPid('backend') : null, frontend: keep.frontend ? runningPid('frontend') : null };
  if (!keep.backend) {
    await ensureFree(backendPort, 'site.backendPort');
    log(`Starting the backend (Wagtail ${state.wagtail ?? 'unknown'}) at ${backendUrl(backendPort)}`);
    pids.backend = await startBackend(config);
  }
  if (!keep.frontend) {
    await ensureFree(port, 'site.port');
    log(`Starting the frontend (astro dev) at ${frontendUrl(port)}`);
    pids.frontend = await startFrontend(config);
  }
  state = { ...state, ports: { frontend: port, backend: backendPort }, pids, startedAt: keep.backend && keep.frontend ? state.startedAt : new Date().toISOString() };
  writeState(state);
  return siteInfo(config, state);
}

/** Where the local copy is, for the other commands. */
export function siteInfo(config, state = readState()) {
  const info = {
    siteDir: PATHS.site,
    backendDir: PATHS.backend,
    frontendDir: PATHS.frontend,
    backendUrl: backendUrl(config.site.backendPort),
    frontendUrl: frontendUrl(config.site.port),
    adminUrl: adminUrl(config.site.backendPort),
    login: readJson(PATHS.login, null),
    commit: state.commit ?? null,
    wagtail: state.wagtail ?? null,
  };
  for (const url of [info.backendUrl, info.frontendUrl]) assertLocal(url);
  return info;
}

/**
 * The website's public host names, as far as its frontend config files say: Cloudflare routes and
 * custom domains, and a literal Astro `site`. Screenshots block requests to them, so nothing
 * reaches the live site even when the copy writes absolute URLs into its pages. (The starter keeps
 * its production address in the CMS, under Settings › Site status.)
 */
export function publicHosts(dir = PATHS.frontend) {
  const hosts = new Set();
  const read = (name) => (existsSync(join(dir, name)) ? readFileSync(join(dir, name), 'utf8') : '');
  const addUrl = (value) => {
    const cleaned = value.trim().replace(/\/\*.*$/, '').replace(/^\*\./, '');
    try {
      hosts.add(new URL(/^https?:\/\//.test(cleaned) ? cleaned : `https://${cleaned}`).hostname);
    } catch {}
  };
  const cloudflare = ['cloudflare.config.ts', 'cloudflare.config.mts', 'cloudflare.config.js', 'cloudflare.config.mjs', 'wrangler.jsonc', 'wrangler.json', 'wrangler.toml'].map(read).join('\n');
  for (const m of cloudflare.matchAll(/["']?(?:pattern|hostname)["']?\s*[:=]\s*["'`]([^"'`]+)["'`]/g)) addUrl(m[1]);
  for (const m of cloudflare.matchAll(/["']?SITE_URL["']?\s*[:=]\s*["'`]([^"'`]+)["'`]/g)) addUrl(m[1]);
  // cloudflare.config.ts: domains: ["example.com", { hostname: "app.example.com", … }]
  for (const list of cloudflare.matchAll(/\bdomains\s*:\s*\[([\s\S]*?)\]/g)) {
    for (const m of list[1].matchAll(/["'`]([a-z0-9*][a-z0-9.*-]*\.[a-z]{2,})["'`]/gi)) addUrl(m[1]);
  }
  const astro = ['astro.config.ts', 'astro.config.mjs', 'astro.config.js', 'astro.config.mts'].map(read).join('\n');
  for (const m of astro.matchAll(/\bsite\s*:\s*["'`](https?:\/\/[^"'`]+)["'`]/g)) addUrl(m[1]);
  for (const local of ['localhost', '127.0.0.1']) hosts.delete(local);
  return [...hosts];
}
