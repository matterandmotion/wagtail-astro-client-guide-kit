/**
 * `kit doctor`: checks that this machine and guide.config.json are ready for the other commands,
 * and says what the kit can see of the website. Reads only; changes nothing.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { guidePackagesInstalled, loadConfig, KitError, ROOT } from '../lib/config.mjs';
import { compareVersions, NPM_LOCKFILE_OK, npmVersion } from '../lib/kit-update.mjs';
import { portInUse, readState, runningPid } from '../lib/local-site.mjs';
import { checkRepo, minimumNode, missingLayout, resolveCommit, siteFactsAt } from '../lib/site-repo.mjs';

export const summary = 'Check this machine, guide.config.json and the website repo. Changes nothing.';
export const usage = `Usage: npm run kit -- doctor

Checks Node, npm, git, tar, uv and pnpm, the guide's packages and Playwright's Chromium, reads
guide.config.json, and looks at the website repo it names: that it's a git repo with the
starter's backend/ and frontend/, the commit to document, and the Wagtail, Django, Python and
starter versions it uses. Also checks that site.port and site.backendPort are free (or used by
this guide's own local copy). Exits with 1 when something needs fixing.`;

const MIN_NODE = [22, 12, 0];

/** The first line a command prints for `args`, or null when it can't run. */
function versionOf(cmd, args = ['--version']) {
  try {
    const out = execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], shell: process.platform === 'win32' });
    return out.trim().split('\n')[0] || 'found';
  } catch {
    return null;
  }
}

/**
 * Whether the screenshots' browser starts: Playwright's Chromium (as `shots` launches it), else
 * the Chrome or Chromium in KIT_CHROME. Null when Playwright itself is missing.
 */
async function browserCheck() {
  let playwright;
  try {
    playwright = await import('playwright');
  } catch {
    return null;
  }
  const options = { headless: true, timeout: 30_000, ...(process.env.KIT_CHROME ? { executablePath: process.env.KIT_CHROME } : {}) };
  try {
    const browser = await playwright.chromium.launch(options);
    const version = browser.version();
    await browser.close();
    return { ok: true, version };
  } catch (err) {
    return { ok: false, error: err.message.split('\n')[0] };
  }
}

export async function run() {
  let ok = true;
  const good = (label, detail = '') => console.log(`ok       ${label}${detail ? `: ${detail}` : ''}`);
  const note = (label, detail) => console.log(`note     ${label}: ${detail}`);
  const bad = (label, detail) => {
    ok = false;
    console.log(`PROBLEM  ${label}: ${detail}`);
  };

  try {
    const kit = JSON.parse(readFileSync(`${ROOT}/kit/manifest.json`, 'utf8'));
    const verified = kit.wagtailVerified?.length ? ` (checked against Wagtail ${kit.wagtailVerified.join(', ')})` : '';
    good('kit', `${kit.version}${verified}`);
  } catch {
    bad('kit', 'kit/manifest.json is missing or unreadable; the kit/ folder may be incomplete');
  }

  const node = process.versions.node.split('.').map(Number);
  const newEnough = node[0] > MIN_NODE[0] || (node[0] === MIN_NODE[0] && (node[1] > MIN_NODE[1] || (node[1] === MIN_NODE[1] && node[2] >= MIN_NODE[2])));
  if (newEnough) good('Node', process.versions.node);
  else bad('Node', `${process.versions.node} is too old; the kit needs ${MIN_NODE.join('.')} or newer`);
  const npm = npmVersion();
  if (!npm) bad('npm', 'not found; it comes with Node');
  else if (compareVersions(npm, NPM_LOCKFILE_OK) < 0) {
    note('npm', `${npm}: package-lock.json files it writes can fail "npm ci" on GitHub Actions. npm ${NPM_LOCKFILE_OK} or newer avoids that (npm install -g npm@latest).`);
  } else good('npm', npm);
  if (versionOf('git')) good('git');
  else bad('git', 'not found; install git');
  if (versionOf('tar')) good('tar');
  else bad('tar', 'not found; the local copy of the website is unpacked with tar');
  const uv = versionOf('uv');
  if (uv) good('uv', `${uv.replace(/^uv\s+/, '')} (it installs the backend's Python)`);
  else bad('uv', "not found; the website's backend runs with it. Install it: https://docs.astral.sh/uv/getting-started/installation/");
  const pnpm = versionOf('pnpm');
  if (pnpm) good('pnpm', pnpm);
  else bad('pnpm', "not found; the website's frontend installs with it. Install it: https://pnpm.io/installation");

  if (guidePackagesInstalled()) good("the guide's packages", 'installed');
  else bad("the guide's packages", 'not installed (no node_modules): run npm install. The guide\'s build, discovery and screenshots need them');
  const browser = await browserCheck();
  if (!browser) bad("Playwright's Chromium", 'Playwright is missing: run npm install');
  else if (browser.ok) good("Playwright's Chromium", `${browser.version}${process.env.KIT_CHROME ? ` (KIT_CHROME: ${process.env.KIT_CHROME})` : ''}`);
  else if (process.env.KIT_CHROME) bad("Playwright's Chromium", `the browser in KIT_CHROME (${process.env.KIT_CHROME}) didn't start: ${browser.error}`);
  else bad("Playwright's Chromium", `it didn't start; screenshots need it. Run: npx playwright install chromium\n         (${browser.error})`);

  let config;
  try {
    config = loadConfig();
    good('guide.config.json', `"${config.title}"`);
  } catch (err) {
    if (!(err instanceof KitError)) throw err;
    bad('guide.config.json', err.message);
    return 1;
  }

  // the ports, before the website: they matter even when the repo needs fixing first
  const state = readState();
  for (const [which, setting, port] of [['frontend', 'site.port', config.site.port], ['backend', 'site.backendPort', config.site.backendPort]]) {
    const ours = state.ports?.[which] === port && runningPid(which);
    if (ours) good(`port ${port} (${setting})`, "used by this guide's local copy");
    else if (await portInUse(port)) bad(`port ${port} (${setting})`, `in use by another program: stop it, or set another ${setting} in guide.config.json`);
    else good(`port ${port} (${setting})`, 'free');
  }

  try {
    checkRepo(config.site.repo);
    good('website repo', config.site.repo);
  } catch (err) {
    if (!(err instanceof KitError)) throw err;
    bad('website repo', err.message);
    return 1;
  }

  let commit;
  try {
    commit = resolveCommit(config.site.repo, config.site.ref);
    good('commit to document', `${config.site.ref} = ${commit.slice(0, 12)}`);
  } catch {
    bad('commit to document', `"${config.site.ref}" (site.ref) isn't a commit, branch or tag in the website repo`);
    return 1;
  }

  const missing = missingLayout(config.site.repo, commit);
  if (missing.length) {
    bad('website layout', `no ${missing.join(', ')} at ${commit.slice(0, 7)}: the kit expects a wagtail-astro-starter site, with the Wagtail backend in backend/ and the Astro frontend in frontend/`);
    return 1;
  }
  good('website layout', 'backend/ (Wagtail, uv) and frontend/ (Astro, pnpm)');
  const facts = siteFactsAt(config.site.repo, commit);
  if (facts.wagtail) good('Wagtail', `${facts.wagtail}${facts.django ? `, Django ${facts.django}` : ''} (backend/uv.lock)`);
  else bad('Wagtail', "backend/uv.lock doesn't list wagtail: is this a Wagtail site?");
  if (facts.python) good('Python', `${facts.python} (backend/.python-version; uv installs it)`);
  else note('Python', 'no backend/.python-version; uv picks a Python that matches backend/pyproject.toml');
  if (facts.starter) good('starter', `${facts.starter} (backend/pyproject.toml)`);
  // the frontend runs on the kit's own Node
  const needs = minimumNode(facts.node);
  if (needs && compareVersions(process.versions.node, needs.join('.')) < 0) {
    bad('Node for the website', `its frontend needs Node ${facts.node} (frontend/package.json), and the kit runs it with this Node, ${process.versions.node}. Use a newer Node for the guide`);
  }
  if (facts.pnpm && pnpm && facts.pnpm !== pnpm) note('pnpm', `the frontend asks for pnpm ${facts.pnpm}; pnpm ${pnpm} is installed here (pnpm usually switches to the version asked for itself)`);

  if (config.documented.siteCommit && config.documented.siteCommit !== commit) {
    note('the guide', `describes ${config.documented.siteCommit.slice(0, 12)}; the website is now at ${commit.slice(0, 12)}`);
  }
  if (config.documented.wagtail && facts.wagtail && config.documented.wagtail !== facts.wagtail) {
    note('the guide', `describes Wagtail ${config.documented.wagtail}; the website now uses ${facts.wagtail}`);
  }
  return ok ? 0 : 1;
}
