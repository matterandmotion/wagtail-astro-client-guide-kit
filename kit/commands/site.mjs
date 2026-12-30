/**
 * `kit site`: the local copy of the website, for screenshots and for reading its content model.
 */
import { existsSync } from 'node:fs';
import { relative } from 'node:path';
import { parseArgs } from 'node:util';
import { KitError, loadConfig, ROOT } from '../lib/config.mjs';
import { PATHS, adminUrl, backendUp, ensureSite, frontendUp, frontendUrl, logTail, readState, runningPid, stopSite } from '../lib/local-site.mjs';

export const summary = 'Start, stop or reset the local copy of the website.';
export const usage = `Usage: npm run site [-- start | stop | status | reset | logs]

start (the default)
  Makes sure the local copy of the website is running, and starts or rebuilds what's needed:
  1. unpacks the website repo at site.ref into .local-site/site (git archive: the repo itself
     is only read), when the commit changed; a new commit starts a fresh database;
  2. installs the backend's Python and packages (uv sync --frozen) and the frontend's
     packages (pnpm install --frozen-lockfile), when they changed;
  3. on a fresh database: migrates it, adds the local admin user, adds the content
     (sample/content.json with sample/media/, else the website's demo content, if it has a
     seed_demo command), sets the site live as after launch (no IndexNow key, no tracking
     IDs: nothing leaves this machine), runs sample/local-data.py (if any) and runs
     manage.py tick;
     a changed sample also starts a fresh database;
  4. starts the Wagtail backend (runserver) on 127.0.0.1:<site.backendPort> and the Astro
     frontend (astro dev) on localhost:<site.port>, without Cloudflare, database, email or
     deploy settings from this shell.
  The admin user's made-up email and random password are in .local-site/login.json. Running
  it again while everything is up changes nothing.

stop     Stops the local copy. Its database is kept.
status   Says whether it runs, and what it holds.
reset    Throws away the local copy's database and starts again with fresh content.
logs     Shows the end of the backend's and the frontend's logs.`;

const log = (line) => console.log(line);
const shown = (file) => relative(ROOT, file);

async function status(config) {
  const state = readState();
  if (!state.commit) {
    log('No local copy yet. Start one with: npm run site');
    return 0;
  }
  const { port, backendPort } = config.site;
  const backend = Boolean(runningPid('backend')) && (await backendUp(backendPort));
  const frontend = Boolean(runningPid('frontend')) && (await frontendUp(port));
  const word = (up) => (up ? 'running' : 'stopped');
  log(`Website:   ${word(frontend)} at ${frontendUrl(port)}/`);
  log(`Admin:     ${word(backend)} at ${adminUrl(backendPort)}${existsSync(PATHS.login) ? ` (sign-in details: ${shown(PATHS.login)})` : ''}`);
  log(`Commit:    ${state.commit.slice(0, 12)}, Wagtail ${state.wagtail ?? 'unknown'}, Django ${state.django ?? 'unknown'}, Python ${state.python ?? 'unknown'}`);
  const from = { sample: 'sample/content.json', seed_demo: "the website's demo content (seed_demo)", none: 'none (an empty site)' };
  const seeded = state.seeded;
  const content = state.ready && seeded
    ? `${from[seeded.content] ?? seeded.content}${seeded.mediaFiles ? `, ${seeded.mediaFiles} media files` : ''}${seeded.live ? ', set live' : ''}${seeded.localData ? ', sample/local-data.py ran' : ''}; seeded ${seeded.at}`
    : 'not set up (the next start begins again with a fresh database)';
  log(`Content:   ${content}`);
  if (state.ports && (state.ports.frontend !== port || state.ports.backend !== backendPort)) {
    log(`note: guide.config.json now names other ports; npm run site restarts the copy on them.`);
  }
  log(`Logs:      ${shown(PATHS.backendLog)}, ${shown(PATHS.frontendLog)} (npm run site -- logs)`);
  return 0;
}

function logs() {
  for (const [label, file] of [['backend', PATHS.backendLog], ['frontend', PATHS.frontendLog]]) {
    const tail = logTail(file, 25);
    log(`== The ${label} (${shown(file)})`);
    log(tail || '  (empty)');
  }
  return 0;
}

export async function run(args) {
  const { positionals } = parseArgs({ args, allowPositionals: true, options: {} });
  const action = positionals[0] ?? 'start';
  const config = loadConfig();
  if (action === 'start' || action === 'reset') {
    const reset = action === 'reset';
    const before = readState();
    const site = await ensureSite(config, { reset });
    const after = readState();
    if (!reset && before.startedAt && before.startedAt === after.startedAt) log('The local copy is already running.');
    log('');
    await status(config);
    if (!site.login) throw new KitError('The local copy has no admin user. Run: npm run site -- reset');
    return 0;
  }
  if (action === 'status') return status(config);
  if (action === 'logs') return logs();
  if (action === 'stop') {
    const stopped = await stopSite(config);
    log(stopped.backend || stopped.frontend ? 'Stopped the local copy. Its database is kept; npm run site starts it again.' : 'The local copy isn\'t running.');
    return 0;
  }
  throw new KitError(`Unknown action "${action}".\n\n${usage}`);
}
