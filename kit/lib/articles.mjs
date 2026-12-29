/**
 * Reads the guide's articles (src/content/docs) for mistakes the build reports badly, so
 * `kit check` can name the file, the line and the fix before building.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fieldTable } from './discover.mjs';

/** Where the components an article may use come from. */
export const COMPONENT_SOURCES = {
  Screen: '@kit/components/Screen.astro',
  Fields: '@kit/components/Fields.astro',
  ...Object.fromEntries(['Aside', 'Badge', 'Card', 'CardGrid', 'FileTree', 'Icon', 'LinkButton', 'LinkCard', 'Steps', 'TabItem', 'Tabs'].map((name) => [name, '@astrojs/starlight/components'])),
};

/** The article's text with frontmatter, code and comments blanked out, line numbers kept. */
function prose(text) {
  const blank = (s) => s.replace(/[^\n]/g, ' ');
  return text
    .replace(/^---\n[\s\S]*?\n---(?=\n|$)/, blank)
    .replace(/^(\s*)(```|~~~)[\s\S]*?^\1\2[^\n]*$/gm, blank)
    .replace(/`[^`\n]*`/g, blank)
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, blank);
}

/**
 * Components an MDX article uses without importing them: [{ name, line, fix }]. `fix` is the
 * import to add, when the component is one the kit knows.
 */
export function componentsWithoutImport(text) {
  const body = prose(text);
  const declared = new Set();
  // import A from '…'; import { B, C as D } from '…'; import * as E from '…'; and mixes
  for (const [, clause] of body.matchAll(/^import\s+([\s\S]+?)\s+from\s+['"][^'"]+['"];?\s*$/gm)) {
    for (const part of (clause.match(/\{([\s\S]*)\}/)?.[1] ?? '').split(',')) {
      const name = part.split(/\s+as\s+/).at(-1).trim();
      if (name) declared.add(name);
    }
    const star = clause.match(/\*\s+as\s+(\w+)/);
    if (star) declared.add(star[1]);
    const rest = clause.replace(/\{[\s\S]*\}/, '').replace(/\*\s+as\s+\w+/, '').replace(/,/g, ' ').trim();
    if (rest) declared.add(rest.split(/\s+/)[0]);
  }
  for (const [, name] of body.matchAll(/^export\s+(?:const|let|function)\s+([A-Z]\w*)/gm)) declared.add(name);
  const missing = new Map();
  for (const match of body.matchAll(/<([A-Z][A-Za-z0-9]*)(?=[\s/>])/g)) {
    const name = match[1];
    if (declared.has(name) || missing.has(name)) continue;
    const line = body.slice(0, match.index).split('\n').length;
    const source = COMPONENT_SOURCES[name];
    const fix = !source ? null : source.endsWith('.astro') ? `import ${name} from '${source}';` : `import { ${name} } from '${source}';`;
    missing.set(name, { name, line, fix });
  }
  return [...missing.values()];
}

/**
 * Frontmatter values YAML can't read, as [{ line, key }]: an unquoted value with ": " in it,
 * such as `description: The hero: headline and buttons`. The build's own error for this names
 * neither the article nor the fix.
 */
export function unquotedColons(text) {
  const match = text.match(/^---\n([\s\S]*?)\n---(?:\n|$)/);
  if (!match) return [];
  const out = [];
  match[1].split('\n').forEach((raw, i) => {
    const m = raw.match(/^\s*(?:-\s+)?([\w-]+):\s+(.*)$/);
    if (!m) return;
    const value = m[2].trim();
    if (/^['"[{|>&*!]/.test(value)) return;
    if (/:\s/.test(value) || value.endsWith(':')) out.push({ line: i + 2, key: m[1] });
  });
  return out;
}

/** A JSX attribute value the kit can read without running it: a string, true/false, a number or a list of strings. */
function literal(source) {
  const expr = source.trim();
  if (/^(['"])(?:(?!\1).)*\1$/s.test(expr)) return expr.slice(1, -1);
  if (expr === 'true' || expr === 'false') return expr === 'true';
  if (/^-?\d+(\.\d+)?$/.test(expr)) return Number(expr);
  if (/^\[\s*((['"])[^'"]*\2\s*,?\s*)*\]$/.test(expr)) return [...expr.matchAll(/(['"])([^'"]*)\1/g)].map((m) => m[2]);
  return undefined;
}

/**
 * Every <Fields …> tag of an article, with the props the kit can read: [{ line, props, dynamic }].
 * `dynamic` names the props whose values are expressions the kit can't read.
 */
export function fieldsTags(text) {
  const body = prose(text);
  const tags = [];
  for (const match of body.matchAll(/<Fields(?=[\s/>])/g)) {
    const line = body.slice(0, match.index).split('\n').length;
    const props = {};
    const dynamic = [];
    let i = match.index + match[0].length;
    while (i < body.length) {
      while (/\s/.test(body[i])) i++;
      if (body[i] === '/' || body[i] === '>' || i >= body.length) break;
      const name = /^[A-Za-z_][\w-]*/.exec(body.slice(i))?.[0];
      if (!name) break;
      i += name.length;
      if (body[i] !== '=') {
        props[name] = true;
        continue;
      }
      i++;
      let value;
      if (body[i] === '"' || body[i] === "'") {
        const end = body.indexOf(body[i], i + 1);
        value = body.slice(i + 1, end);
        i = end + 1;
      } else if (body[i] === '{') {
        let depth = 0;
        let quote = null;
        const start = i;
        for (; i < body.length; i++) {
          const c = body[i];
          if (quote) {
            if (c === quote && body[i - 1] !== '\\') quote = null;
          } else if (c === '"' || c === "'" || c === '`') quote = c;
          else if (c === '{') depth++;
          else if (c === '}' && --depth === 0) break;
        }
        value = literal(body.slice(start + 1, i));
        i++;
        if (value === undefined) {
          dynamic.push(name);
          continue;
        }
      } else break;
      props[name] = value;
    }
    tags.push({ line, props, dynamic });
  }
  return tags;
}

/**
 * <Fields> tables that would stop the build, as [{ line, message }]: unknown props, or a page
 * type, snippet, setting, block, tab, group or field the model doesn't have.
 */
export function fieldsProblems(text, model) {
  const out = [];
  for (const { line, props, dynamic } of fieldsTags(text)) {
    // values the kit can't read (notes, mostly) are left out, and checked by the build; when
    // they decide which fields the table shows, the whole table is
    if (dynamic.some((name) => ['pageType', 'snippet', 'setting', 'block', 'tab', 'group', 'rows', 'from', 'to'].includes(name))) continue;
    try {
      fieldTable(model, props);
    } catch (err) {
      out.push({ line, message: err.message });
    }
  }
  return out;
}

/** Every .mdx article under `dir`, relative to `root`. */
export function mdxArticles(dir, root) {
  const out = [];
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...mdxArticles(path, root));
    else if (entry.name.endsWith('.mdx')) out.push(relative(root, path));
  }
  return out.sort();
}

/** Problems in the articles' source, as lines for `kit check`. `model` (model.json) adds the <Fields> checks. */
export function articleProblems(root, model) {
  const problems = [];
  for (const rel of mdxArticles(join(root, 'src', 'content', 'docs'), root)) {
    const text = readFileSync(join(root, rel), 'utf8');
    for (const { line, key } of unquotedColons(text)) {
      problems.push(`${rel}:${line} has a colon in its ${key}, which YAML can't read: put the value in double quotes, e.g. ${key}: "…"`);
    }
    for (const { name, line, fix } of componentsWithoutImport(text)) {
      problems.push(`${rel}:${line} uses <${name}> without importing it${fix ? `. Add near the top, after the frontmatter: ${fix}` : ''}`);
    }
    if (model) for (const { line, message } of fieldsProblems(text, model)) problems.push(`${rel}:${line} <Fields>: ${message}`);
  }
  return problems;
}
