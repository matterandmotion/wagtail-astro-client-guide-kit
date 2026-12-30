/**
 * `kit doctor`: checks that this machine and guide.config.json are ready for the other commands,
 * and says what the kit can see of the website. Reads only; changes nothing.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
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
this guide's own local copy). Exits with 1 when something needs fixing.

The website's frontend runs on the kit's own Node, so Node must meet its minimum (the engines
in frontend/package.json). The guide's .node-version names the Node to use; doctor says when
this one differs, and how to switch with mise, fnm or nvm.`;

const MIN_NODE = '22.12.0';
// What the template's .node-version names: a Node 24 that meets wagtail-astro-starter's minimum
// (frontend/package.json asks for >=24.22.0) and comes with npm 11.21.3 (NPM_LOCKFILE_OK).
export const SUGGESTED_NODE = '24.24.0';

/** The version in the guide's .node-version, without a leading "v", or null. */
export function pinnedNode(root = ROOT) {
  try {
    return readFileSync(join(root, '.node-version'), 'utf8').trim().replace(/^v/, '') || null;
  } catch {
    return null;
  }
}

/** Whether a Node version is the one a .node-version names ("24" and "24.24" name a line). */
export function matchesPin(version, pinned) {
  const have = String(version).replace(/^v/, '').split('.');
  const want = String(pinned).replace(/^v/, '').split('.');
  return want.every((part, i) => part === have[i]);
}

/**
 * How to run the kit with Node `version`, for the version managers developers use. mise reads
 * .node-version only when told to (idiomatic_version_file_enable_tools), so it gets a command
 * that names the version.
 */
export function switchNode(version) {
  return (
    `Run the kit's commands with Node ${version}: with mise, mise exec node@${version} -- npm run <command> ` +
    `(or once: mise settings add idiomatic_version_file_enable_tools node, so mise reads .node-version); ` +
    `with fnm, fnm use --install-if-missing; with nvm, nvm install ${version}`
  );
}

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
    const checked = [kit.wagtailVerified?.length && `Wagtail ${kit.wagtailVerified.join(', ')}`, kit.starterVerified?.length && `starter ${kit.starterVerified.join(', ')}`].filter(Boolean);
    const verified = checked.length ? ` (checked against ${checked.join('; ')})` : '';
    good('kit', `${kit.version}${verified}`);
  } catch {
    bad('kit', 'kit/manifest.json is missing or unreadable; the kit/ folder may be incomplete');
  }

  const node = process.versions.node;
  const pinned = pinnedNode();
  // how to switch, said once
  let advised = null;
  const advice = (version) => {
    if (advised === version) return `Run the kit's commands with Node ${version} (how: above).`;
    advised = version;
    return switchNode(version);
  };
  if (compareVersions(node, MIN_NODE) < 0) bad('Node', `${node} is too old; the kit needs ${MIN_NODE} or newer. ${advice(pinned ?? SUGGESTED_NODE)}`);
  else if (pinned && !matchesPin(node, pinned)) note('Node', `${node}, but .node-version asks for ${pinned}. ${advice(pinned)}`);
  else good('Node', `${node}${pinned ? ' (as .node-version asks)' : ''}`);
  const npm = npmVersion();
  if (!npm) bad('npm', 'not found; it comes with Node');
  else if (compareVersions(npm, NPM_LOCKFILE_OK) < 0) {
    note(
      'npm',
      `${npm} rewrites package-lock.json when it installs (it drops fields newer npm keeps), and its lockfiles can fail "npm ci" on GitHub Actions. ` +
        `Use npm ${NPM_LOCKFILE_OK} or newer: Node ${SUGGESTED_NODE} comes with it, or run npm install -g npm@latest. ` +
        'If package-lock.json changed by more than the guide\'s name, undo that (git checkout package-lock.json) and run npm install again with the newer npm.',
    );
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
  const needs = minimumNode(facts.node)?.join('.');
  if (needs) {
    // a Node that meets the website's minimum, to suggest: the pinned one, else the kit's
    const pinnedFits = pinned && /^\d+\.\d+\.\d+$/.test(pinned) && compareVersions(pinned, needs) >= 0;
    const suggest = pinnedFits ? pinned : compareVersions(SUGGESTED_NODE, needs) >= 0 ? SUGGESTED_NODE : needs;
    if (compareVersions(node, needs) < 0) {
      bad('Node for the website', `its frontend needs Node ${facts.node} (frontend/package.json), and the kit runs it with this Node, ${node}. ${advice(suggest)}`);
    }
    if (pinned && !pinnedFits) {
      note('.node-version', `says ${pinned}, which lets version managers pick a Node older than the website's frontend needs (${facts.node}). Set it to ${suggest}, a full version, so everyone (and GitHub Actions) runs the guide on the same Node`);
    }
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
