/**
 * The local copy's content. A fresh local copy starts with an empty database; seedLocalCopy fills
 * it, right after `migrate`, from the first of these that exists:
 *
 * 1. sample/content.json: the guide's sample content, a Django fixture (`manage.py loaddata`),
 *    with its files in sample/media/ (copied into the backend's media folder); Wagtail's
 *    reference and search indexes are rebuilt after it;
 * 2. the website's own demo content, when it has a `seed_demo` command (the starter does);
 * 3. nothing: the site starts empty.
 *
 * Then sample/local-data.py, if the guide has one, runs once inside the backend (with Django set
 * up): the place for what the sample can't hold, like drafts or a site in staging.
 */
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { KitError, ROOT } from './config.mjs';
import { errorTail } from './backend.mjs';

/** The guide's sample files, in `root` (the guide's folder). */
export const samplePaths = (root = ROOT) => ({
  dir: join(root, 'sample'),
  content: join(root, 'sample', 'content.json'),
  media: join(root, 'sample', 'media'),
  localData: join(root, 'sample', 'local-data.py'),
});

/** Every file under `dir`, as paths relative to it, sorted. */
function filesUnder(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => relative(dir, join(e.parentPath, e.name)))
    .sort();
}

/**
 * A short fingerprint of what the local copy's content comes from: when it changes, the next
 * `npm run site` starts again with a fresh database. Media files count by name and size.
 */
export function sampleFingerprint(root = ROOT) {
  const paths = samplePaths(root);
  const hash = createHash('sha256');
  for (const file of [paths.content, paths.localData]) {
    hash.update(`${relative(root, file)}\u0000${existsSync(file) ? readFileSync(file) : '-'}\u0000`);
  }
  for (const file of filesUnder(paths.media)) hash.update(`${file}\u0000${statSync(join(paths.media, file)).size}\u0000`);
  return hash.digest('hex').slice(0, 16);
}

/**
 * Fills the fresh database of the local copy. Returns what it did, for state.json.
 *
 * @param {{
 *   root?: string,
 *   mediaRoot: string,
 *   log?: (line: string) => void,
 *   runManage: (args: string[], options?: object) => Promise<{ stdout: string, stderr: string, code: number }>,
 *   runDjangoScript: (scriptPath: string, args?: string[], options?: object) => Promise<string>,
 *   commands?: Set<string>,
 * }} ctx `mediaRoot` is the backend's MEDIA_ROOT; the runners are local-site.mjs's, bound to the
 *   guide's config; `commands` are the backend's manage.py commands, when the caller has them
 * @returns {Promise<{ content: 'sample' | 'seed_demo' | 'none', mediaFiles: number, localData: boolean }>}
 */
export async function seedLocalCopy(ctx) {
  const { root = ROOT, mediaRoot, runManage, runDjangoScript, log = () => {} } = ctx;
  let { commands } = ctx;
  const paths = samplePaths(root);
  const manage = async (args, what) => {
    const result = await runManage(args);
    if (result.code !== 0) throw new KitError(`${what} failed in the local copy:\n${errorTail(`${result.stdout}\n${result.stderr}`)}`);
    return result;
  };

  let content = 'none';
  let mediaFiles = 0;
  if (existsSync(paths.content)) {
    const files = filesUnder(paths.media);
    if (files.length) {
      log(`Copying ${files.length} sample media files into the backend's media folder`);
      mkdirSync(mediaRoot, { recursive: true });
      cpSync(paths.media, mediaRoot, { recursive: true });
      mediaFiles = files.length;
    }
    log('Loading the sample content (sample/content.json)');
    await manage(['loaddata', paths.content], 'Loading sample/content.json');
    // loaddata saves skip the signals that keep Wagtail's indexes current
    log("Rebuilding Wagtail's reference and search indexes");
    await manage(['rebuild_references_index'], 'manage.py rebuild_references_index');
    await manage(['update_index'], 'manage.py update_index');
    content = 'sample';
  } else {
    if (!commands) {
      const { stdout } = await manage(['help', '--commands'], "Listing the backend's commands");
      commands = new Set(stdout.split('\n').map((l) => l.trim()));
    }
    if (commands.has('seed_demo')) {
      log("Adding the website's demo content (manage.py seed_demo)");
      await manage(['seed_demo'], 'manage.py seed_demo');
      content = 'seed_demo';
    } else {
      log('No sample/content.json and no seed_demo command: the local copy starts without content');
    }
  }

  const localData = existsSync(paths.localData);
  if (localData) {
    log('Running sample/local-data.py');
    const out = await runDjangoScript(paths.localData);
    const said = out.replace(/^---KIT-JSON-BEGIN---$[\s\S]*?^---KIT-JSON-END---$/gm, '');
    for (const line of said.split('\n').filter((l) => l.trim())) log(`  ${line}`);
  }
  return { content, mediaFiles, localData };
}
