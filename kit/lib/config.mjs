/**
 * Reads and checks guide.config.json (described by kit/schema/guide.config.schema.json).
 *
 *   const config = loadConfig();
 *   config.site.repo   // absolute path to the website repo
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The guide's root folder: the one that holds kit/ and guide.config.json. */
export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const CONFIG_FILE = join(ROOT, 'guide.config.json');

/** A problem the person running the command can fix; printed without a stack trace. */
export class KitError extends Error {}

/**
 * Whether the guide's own packages are installed (`npm install` in the guide). The kit's commands
 * run without them, but the guide's build needs them, and so does the local copy: it lives inside
 * the guide, and its dev server also reads the guide's tsconfig.json, whose base config is in
 * the guide's node_modules.
 */
export const guidePackagesInstalled = (root = ROOT) => existsSync(join(root, 'node_modules', 'astro', 'package.json'));

const DEFAULTS = { language: 'en', ref: 'HEAD', port: 4340, backendPort: 4341 };

/**
 * Checks a parsed config and fills in the defaults. Throws a KitError listing every problem.
 * @param {unknown} raw
 * @param {string} [root] the folder relative paths are resolved from
 */
export function checkConfig(raw, root = ROOT) {
  const problems = [];
  const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
  if (!isObject(raw)) throw new KitError('guide.config.json must hold a JSON object.');

  const known = ['$schema', 'title', 'description', 'language', 'site', 'contact', 'documented', 'privacy'];
  for (const key of Object.keys(raw)) if (!known.includes(key)) problems.push(`unknown setting "${key}"`);

  if (typeof raw.title !== 'string' || !raw.title.trim()) problems.push('"title" must be a non-empty string');
  for (const key of ['description', 'language', 'contact']) {
    if (raw[key] !== undefined && typeof raw[key] !== 'string') problems.push(`"${key}" must be a string`);
  }

  const site = raw.site;
  if (!isObject(site)) problems.push('"site" must be an object with at least "repo"');
  else {
    for (const key of Object.keys(site)) if (!['repo', 'url', 'admin', 'ref', 'port', 'backendPort'].includes(key)) problems.push(`unknown setting "site.${key}"`);
    if (site.url !== undefined && site.url !== '' && !/^https?:\/\/[^/\s]+/.test(site.url)) problems.push('"site.url" must be the live website\'s address, starting with https://');
    if (site.admin !== undefined && site.admin !== '' && !/^https?:\/\/[^/\s]+/.test(site.admin)) problems.push('"site.admin" must be the live Wagtail admin\'s address, starting with https://');
    if (typeof site.repo !== 'string' || !site.repo.trim()) problems.push('"site.repo" must be the path to the website repo');
    if (site.ref !== undefined && (typeof site.ref !== 'string' || !site.ref.trim())) problems.push('"site.ref" must be a non-empty string');
    for (const key of ['port', 'backendPort']) {
      if (site[key] !== undefined && !(Number.isInteger(site[key]) && site[key] >= 1024 && site[key] <= 65535)) {
        problems.push(`"site.${key}" must be a whole number from 1024 to 65535`);
      }
    }
    if (site.port !== undefined && site.port === (site.backendPort ?? DEFAULTS.backendPort)) problems.push('"site.port" and "site.backendPort" must differ');
  }

  const documented = raw.documented;
  if (documented !== undefined) {
    if (!isObject(documented)) problems.push('"documented" must be an object');
    else {
      for (const key of Object.keys(documented)) if (!['wagtail', 'starter', 'siteCommit'].includes(key)) problems.push(`unknown setting "documented.${key}"`);
      for (const key of ['wagtail', 'starter', 'siteCommit']) {
        const v = documented[key];
        if (v !== undefined && v !== null && typeof v !== 'string') problems.push(`"documented.${key}" must be a string or null`);
      }
    }
  }

  const privacy = raw.privacy;
  if (privacy !== undefined) {
    if (!isObject(privacy)) problems.push('"privacy" must be an object');
    else {
      for (const key of Object.keys(privacy)) if (key !== 'allow') problems.push(`unknown setting "privacy.${key}"`);
      if (privacy.allow !== undefined && !(Array.isArray(privacy.allow) && privacy.allow.every((a) => typeof a === 'string'))) problems.push('"privacy.allow" must be a list of email addresses');
    }
  }

  if (problems.length) throw new KitError(`guide.config.json has problems:\n${problems.map((p) => `  - ${p}`).join('\n')}`);

  return {
    title: raw.title,
    description: raw.description ?? '',
    language: raw.language ?? DEFAULTS.language,
    site: {
      repo: isAbsolute(site.repo) ? site.repo : resolve(root, site.repo),
      url: site.url || null,
      admin: site.admin || null,
      ref: site.ref ?? DEFAULTS.ref,
      port: site.port ?? DEFAULTS.port,
      backendPort: site.backendPort ?? DEFAULTS.backendPort,
    },
    contact: raw.contact ?? '',
    documented: { wagtail: documented?.wagtail ?? null, starter: documented?.starter ?? null, siteCommit: documented?.siteCommit ?? null },
    privacy: { allow: privacy?.allow ?? [] },
  };
}

/** Reads guide.config.json from the guide's root and checks it. */
export function loadConfig(file = CONFIG_FILE) {
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    throw new KitError(`No guide.config.json at ${file}.`);
  }
  let raw;
  try {
    raw = JSON.parse(text);
  } catch (err) {
    throw new KitError(`guide.config.json isn't valid JSON: ${err.message}`);
  }
  return checkConfig(raw, dirname(file));
}

/**
 * Changes settings in guide.config.json, keeping the rest of the file as it is.
 * @param {(raw: any) => void} change edits the parsed file in place
 */
export function updateConfigFile(change, file = CONFIG_FILE) {
  const raw = JSON.parse(readFileSync(file, 'utf8'));
  change(raw);
  checkConfig(raw, dirname(file));
  writeFileSync(file, `${JSON.stringify(raw, null, 2)}\n`);
}
