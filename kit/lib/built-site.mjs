/**
 * Reads the built guide (dist/) for `kit check`: its pages and anchors, links, field tables,
 * screenshots, and the text readers will see.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const decode = (s) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');

function htmlFiles(dir) {
  const out = [];
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const full = join(d, e.name);
      if (e.isDirectory()) walk(full);
      else if (e.name.endsWith('.html')) out.push(full);
    }
  };
  walk(dir);
  return out;
}

/** The address a built file is served at: dist/a/b/index.html → /a/b/ */
export function routeOf(dist, file) {
  const rel = relative(dist, file).split(sep).join('/');
  if (rel === 'index.html') return '/';
  if (rel.endsWith('/index.html')) return `/${rel.slice(0, -'index.html'.length)}`;
  return `/${rel.replace(/\.html$/, '')}`;
}

/** Parses one page. Exported for the tests. */
export function parsePage(html) {
  const ids = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => decode(m[1])));
  const links = linksIn(html);
  const tables = [];
  for (const m of html.matchAll(/<table class="kit-fields"([^>]*)>([\s\S]*?)<\/table>/g)) {
    const attr = (name) => decode(new RegExp(`data-${name}="([^"]*)"`).exec(m[1])?.[1] ?? '') || null;
    tables.push({
      // the coverage id of what the table shows, e.g. "page:pages.HomePage" (see Fields.astro)
      item: attr('item'),
      rows: attr('rows'),
      fields: [...m[2].matchAll(/data-field="([^"]+)"/g)].map((f) => decode(f[1])),
    });
  }
  const screens = screensIn(html);
  // the main content's text, without scripts, styles or markup
  const main = /<main[\s\S]*?<\/main>/.exec(html)?.[0] ?? html;
  const text = plain(main.replace(/<script[\s\S]*?<\/script>/g, ' ').replace(/<style[\s\S]*?<\/style>/g, ' '));
  return { ids, links, tables, screens, text, sections: sectionsOf(main) };
}

const plain = (html) => decode(html.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
const linksIn = (html) => [...html.matchAll(/<a\s[^>]*href="([^"]+)"/g)].map((m) => decode(m[1]));
function screensIn(html) {
  return [...html.matchAll(/<(img|div)\s[^>]*data-screen="([^"]+)"[^>]*>/g)].map((m) => ({
    name: decode(m[2]),
    missing: m[0].includes('kit-screen-missing'),
  }));
}

/**
 * The article's sections, one per level-2 heading of the main content, in order, each with the
 * links and screenshots it holds (up to the next level-2 heading). What comes before the first
 * heading isn't a section.
 * @returns {{ id: string, title: string, links: string[], screens: { name: string }[] }[]}
 */
function sectionsOf(main) {
  return main
    // Starlight's footer (the previous and next pages) isn't part of the last section
    .replace(/<footer[\s\S]*?<\/footer>/g, '')
    .split(/(?=<h2[\s>])/)
    .slice(1)
    .map((part) => ({
      id: decode(/^<h2[^>]*\sid="([^"]+)"/.exec(part)?.[1] ?? ''),
      title: plain(/^<h2[^>]*>([\s\S]*?)<\/h2>/.exec(part)?.[1] ?? ''),
      links: linksIn(part),
      screens: screensIn(part),
    }));
}

/** Every page of the built guide, by address. */
export function readBuiltSite(dist) {
  if (!existsSync(dist)) return null;
  const pages = new Map();
  for (const file of htmlFiles(dist)) pages.set(routeOf(dist, file), parsePage(readFileSync(file, 'utf8')));
  return pages;
}

/**
 * The guide page an internal link leads to, as `/a/b` (no trailing slash; `` for the home page),
 * or null for a link to another site or to a file.
 */
export function linkedPage(href, from = '/') {
  if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith('//')) return null;
  let path = href.split('#')[0].split('?')[0];
  if (path === '') path = from;
  else if (!path.startsWith('/')) path = new URL(path, `https://guide${from}`).pathname;
  if (/\.(png|jpe?g|webp|avif|svg|gif|pdf|css|js|ico|xml|txt|json)$/i.test(path)) return null;
  return path.replace(/\/+$/, '');
}

/**
 * Checks an internal link (`/start/signing-in/#passkeys`, or relative to `from`). Returns null
 * when it works, or what's wrong. External links and other schemes are not checked.
 */
export function resolveLink(pages, href, from = '/') {
  if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith('//')) return null;
  const [rawPath, anchor] = href.split('#');
  let path = rawPath.split('?')[0];
  if (path === '') path = from;
  else if (!path.startsWith('/')) path = new URL(path, `https://guide${from}`).pathname;
  if (/\.(png|jpe?g|webp|avif|svg|gif|pdf|css|js|ico|xml|txt|json)$/i.test(path)) return null;
  const candidates = [path, path.endsWith('/') ? path : `${path}/`];
  const key = candidates.find((p) => pages.has(p));
  if (!key) return 'no such page';
  if (anchor && !pages.get(key).ids.has(decodeURIComponent(anchor))) return `no heading or anchor #${anchor} on that page`;
  return null;
}

const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}/gi;
// the setting names of the starter's secrets (backend/.env, frontend/.env and .dev.vars)
const SECRET_SETTING = /\b([A-Z0-9_]*SECRET(?:_ACCESS)?_KEY|[A-Z0-9_]*_TOKEN|[A-Z0-9_]*_SECRET|[A-Z0-9_]*PASSWORD|CLOUDFLARE_DEPLOY_HOOK_URL)\s*[=:]\s*["'`]?([^\s"'`<]{12,})/g;
// values that are no secret: the example files' placeholder and Cloudflare Turnstile's public test keys
const PLACEHOLDER = /^(replace-me|\dx0{10,}[A-Z]{2})$/;
const SECRETS = [
  { kind: 'a Django secret key', re: /django-insecure-[^\s"'<]{8,}/g },
  { kind: 'a Cloudflare deploy hook', re: /deploy_hooks\/[A-Za-z0-9-]{8,}/g },
  { kind: 'a 64-character key (the website\'s tokens and storage keys look like this)', re: /\b[a-f0-9]{64}\b/gi },
  { kind: 'a bearer token', re: /Bearer\s+[A-Za-z0-9._-]{20,}/g },
  { kind: 'a private key', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/g },
  { kind: 'a local address', re: /\b(?:localhost|127\.0\.0\.1)(?::\d+)?\b/g },
];
const SAFE_DOMAINS = /@(example\.(com|org|net)|[\w-]+\.example)$/i;

/** Things in the guide's text that shouldn't be published. `allow` lists addresses that may appear. */
export function privacyProblems(pages, allow = []) {
  const allowed = new Set(allow.map((a) => a.toLowerCase()));
  const problems = [];
  for (const [route, page] of pages) {
    for (const m of page.text.matchAll(EMAIL)) {
      const address = m[0].toLowerCase();
      if (!allowed.has(address) && !SAFE_DOMAINS.test(address)) problems.push(`${route}: email address ${m[0]} (allow it in guide.config.json "privacy.allow" if it's meant to be there)`);
    }
    for (const m of page.text.matchAll(SECRET_SETTING)) {
      if (!PLACEHOLDER.test(m[2])) problems.push(`${route}: a value for the secret setting ${m[1]}`);
    }
    for (const { kind, re } of SECRETS) for (const m of page.text.matchAll(re)) problems.push(`${route}: ${kind} (${m[0].slice(0, 24)}…)`);
  }
  return [...new Set(problems)];
}
