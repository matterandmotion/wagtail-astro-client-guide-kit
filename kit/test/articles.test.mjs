import { test } from 'node:test';
import assert from 'node:assert/strict';
import { componentsWithoutImport, fieldsProblems, fieldsTags, unquotedColons } from '../lib/articles.mjs';

test('finds components an article uses without importing them, with the import to add', () => {
  const text = `---
title: "Signing in: the basics"
description: Uses <Screen> in the frontmatter, which isn't a component
---
import { Steps, LinkCard as Link } from '@astrojs/starlight/components';
import Fields from '@kit/components/Fields.astro';

Text with \`<Screen>\` in code, and {/* <Card> in a comment */}.

\`\`\`mdx
<Screen name="in/a-code-block" alt="x" />
\`\`\`

<Steps>
1. One
</Steps>

<Link title="x" href="/" />
<Fields collection="pages" />

<Screen name="start/editor" alt="The editor" />

And <Card title="x">inline</Card> and <Mystery />.
`;
  assert.deepEqual(componentsWithoutImport(text), [
    { name: 'Screen', line: 21, fix: "import Screen from '@kit/components/Screen.astro';" },
    { name: 'Card', line: 23, fix: "import { Card } from '@astrojs/starlight/components';" },
    { name: 'Mystery', line: 23, fix: null },
  ]);
});

test('an article with its imports passes', () => {
  const text = "---\ntitle: x\n---\n\nimport Screen from '@kit/components/Screen.astro';\nimport * as Kit from './kit.js';\n\n<Screen name=\"a/b\" alt=\"x\" />\n";
  assert.deepEqual(componentsWithoutImport(text), []);
});

test("names frontmatter values with a colon YAML can't read, and leaves quoted ones", () => {
  const text = `---
title: "Signing in: the basics"
description: The hero: headline and buttons
sidebar:
  label: Pages: Home
  order: 2
tags:
  - 'Notes: one'
---
Body text: with a colon is fine.
`;
  assert.deepEqual(unquotedColons(text), [
    { line: 3, key: 'description' },
    { line: 5, key: 'label' },
  ]);
  assert.deepEqual(unquotedColons('---\ntitle: Plain\ndescription: "Quoted: fine"\n---\n'), []);
});

test('reads the props of <Fields> tags it can, and names the others', () => {
  const text = `---
title: Articles
---
import Fields from '@kit/components/Fields.astro';

<Fields pageType="pages.ArticlePage" tab='Content' only={['title', "date"]} help={false} />

\`<Fields pageType="in.Code" />\`

<Fields
  snippet="pages.Person"
  notes={{ name: 'Shown <em>under</em> the photo, {like this}.' }}
  skip={skipped}
/>
`;
  assert.deepEqual(fieldsTags(text), [
    { line: 6, props: { pageType: 'pages.ArticlePage', tab: 'Content', only: ['title', 'date'], help: false }, dynamic: [] },
    { line: 10, props: { snippet: 'pages.Person' }, dynamic: ['notes', 'skip'] },
  ]);
});

test('names <Fields> tables that would stop the build, before building', () => {
  const model = {
    pageTypes: { 'pages.ArticlePage': { label: 'Article page', tabs: [{ heading: 'Content', fields: [{ name: 'title', label: 'Title', kind: 'text' }] }] } },
    snippets: {},
    settings: {},
    blockTypes: {},
  };
  const text = `---
title: x
---
<Fields pageType="pages.ArticlePage" />
<Fields collection="projects" />
<Fields pageType="pages.Nope" />
<Fields pageType="pages.ArticlePage" tab="Promote" />
<Fields pageType="pages.ArticlePage" only={['title', 'subtitle']} />
<Fields pageType={someType} />
`;
  const problems = fieldsProblems(text, model);
  assert.deepEqual(problems.map((p) => p.line), [5, 6, 7, 8], 'the dynamic one is left to the build');
  assert.match(problems[0].message, /^unknown prop "collection": use pageType, snippet, setting or block/);
  assert.match(problems[1].message, /^no page type "pages.Nope" in model.json \(it has: pages.ArticlePage\)/);
  assert.match(problems[2].message, /^page:pages.ArticlePage has no tab "Promote" \(it has: Content\)/);
  assert.match(problems[3].message, /^no field "subtitle" in page:pages.ArticlePage/);
});
