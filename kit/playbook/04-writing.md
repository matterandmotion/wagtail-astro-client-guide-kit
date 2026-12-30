# 04 Writing

Goal: articles a client's editor can follow on their own, accurate for this site and its
Wagtail and starter versions.

## Who you write for

People who know their website but not its code, and may never have used Wagtail. They come to
the guide with a task ("change the photo on the home page") or a problem ("my change doesn't
show"). They read on a laptop next to the admin.

- **Write to them:** "you", short sentences, plain words. Steps as numbered lists, one action
  each.
- **Explain what they see,** in the admin and on the website, never how the code works.
- **Say why** when a rule would otherwise seem arbitrary ("Use landscape photos: the slideshow
  fills the screen and crops the rest").
- **Keep articles as long as they need to be, and no longer.** One article per task or page.
  Headings people can scan.

The guide's own copy style (tone, punctuation, words to avoid) follows the client and the
developer, not the kit. If the developer has preferences, they're in `NOTES.md`.

## Accuracy

Every statement must come from one of these, in this order of trust (`AGENTS.md` rule 1 points
here):

1. **The local copy's admin**, opened yourself or recorded by `npm run admin-map`
2. **The website's code**, and its own docs (`docs/guides/editors.md` on starter sites): what
   each field does, defaults, what's fixed, when the website changes
3. **`src/data/site/`**, from `npm run discover`
4. **The installed Wagtail and its packages**
   (`.local-site/site/backend/.venv/lib/python3.*/site-packages/`: `wagtail/`,
   `wagtail_headless_seo/` and the rest), for behaviour the admin doesn't show
5. **The Wagtail docs**, for general behaviour:
   - the Wagtail user guide, for editors: guide.wagtail.org (an index for agents at
     guide.wagtail.org/llms.txt, with a Markdown version of every page). The admin's
     **Help › Editor Guide** links there too.
   - the developer docs at docs.wagtail.org, for the site's version (docs.wagtail.org/en/v7.4/
     for Wagtail 7.4)

   The user guide describes the latest Wagtail, which can be newer than the site's. Check
   anything version-specific against 1 to 4, and against the `changes` that
   `npm run coverage -- --details` prints.

Reading the live website's public pages, as any visitor would, is fine for checking current
wording. Everything else comes from the local copy and the code.

If none of these answers something, ask the developer. Don't guess, and don't fill gaps from
general knowledge of other CMSs, or of Wagtail sites built another way: a starter site's
pages are drawn by its Astro website, not by Wagtail, and change only after a rebuild.

## Naming things

- **Admin labels** in bold, exactly as the admin shows them, capitals and all:
  - **Hero heading**
  - **Save draft**
  - **Search & social**

  Leave out the admin's mark for required fields (the asterisk). When a label is very long,
  name the field in plain words and give the label once.
- **Places in the admin** as a path with ›:
  - **Settings › Navigation**
  - **Snippets › People**
  - the page editor's **Promote** tab
  - **Images**, then the image, then **Focal point**

  A page is found by its place in the page tree: **Pages › Home › About**.
- **Words the website shows**, in quotes, in the language of the page they're on, with the
  other language in brackets where it helps.
- **The client's own terms** (from `NOTES.md`) for their pages and content. The admin's labels
  stay as they are.
- **Code formatting** only for things readers type exactly: addresses (`/journal/`), slugs
  (`home`), file names.

## What every article must say, where it applies

- **What happens when a field is empty:** the default the site shows, a fallback, or that the
  part disappears.
- **What's fixed in the design:** the parts visitors see that the admin can't change, and who to
  ask. Use the `contact` from `guide.config.json` ("email info@studio.example to change it").
- **Languages,** on a multilingual site: what each language has of its own and what they share,
  and what visitors see when a translation is missing.
- **Limits:** required fields, lengths, how many blocks or rows a field takes, which blocks it
  offers, image sizes and formats, upload size (`profile.json` → `uploads`). The tables show
  the lengths `discover` finds, the search description's included (`profile.json` →
  `limits`).
- **When visitors see a change:** on starter sites, after the rebuild that publishing starts
  (Deployments shows it); a change to something shared (an image, a snippet, a setting)
  reaches every page that shows it.
- **Dangers,** in a `:::caution` box: pages that must never be unpublished or deleted, slugs
  that must not change, actions that can't be undone (deleting a page deletes its subpages too,
  and there's no bin).

Don't explain how the site is built or hosted: no code, file paths, databases, servers or the
workings of a build. Describe Deployments by what it shows the reader, not how rebuilds work.
Admin screens meant for developers (Settings › Sites, Workflow tasks, the Production URL and
IndexNow key in Site status, and the like) are described by what they are for and whether the
client should use them, never with real values. Never include a real token, key, password or
private address. Don't describe features the site doesn't have.

## Article recipes

### A page of the website ("Page by page")

1. **Frontmatter:** `title` (the page's name, as the client says it), `description` (what can
   be changed there), `sidebar.order` (the site's own order).
2. **First lines:**
   - `**Address:** /pricing/` (every language's address on a multilingual site)
   - `**In the admin:** **Pages › Home › Pricing**, a **Standard page**` (its place in the
     page tree, and its page type as the admin names it)

   Then a screenshot of the whole page, for orientation, and a short introduction.
3. **"The editor"**, the first section, so readers see what they'll work in before the details:
   - **To open it:** one line, such as "click **Pages** in the sidebar, then the pencil beside
     **Home**", with a marked screenshot of the click when it isn't obvious;
   - a screenshot of the editor on its first tab, at the normal width, with every tab showing and
     the first one marked ([05](05-screenshots.md#the-editor-of-a-page-type));
   - one sentence naming its tabs, in order;
   - a link to this page type's section in
     [the editing screens at a glance](#the-editing-screens-at-a-glance-start), which has a
     picture of each tab.

   ```mdx
   ## The editor

   **To open it:** click **Pages** in the sidebar, then the pencil beside **Home**.

   <Screen name="start/open-home-editor" alt="The sidebar's Pages menu, open: Pages and the pencil beside Home are ringed" />

   The editor opens on its **Content** tab. Its tabs are along the top: **Content**, **Gallery**
   and **Promote**.

   <Screen name="start/glance-home" alt="The home page's editor on its Content tab, with the tabs Content, Gallery and Promote; Content is ringed" />

   Each tab, with a picture: [The editing screens at a glance](/start/editing-screens/#the-home-pages-editor).
   ```

   `npm run check` fails when a documented page type's article has no section that links to the
   editing screens at a glance and shows a screenshot, and warns when that section isn't the
   article's first.
4. **A table** ("What's where") mapping each part of the page, top to bottom, to its fields.
5. **One section per part, top to bottom:**
   - a screenshot of that part of the website
   - a screenshot of its fields in the admin
   - steps for the changes people make most
   - what's fixed, and what empty fields do
6. **"Good to know":** limits, what's fixed, what happens on publish.
7. **"All the fields":** `<Fields pageType="…" />`, plus `rows=` tables for inline lists and
   `<Fields block="…" />` for the blocks used on the page. Link to the one article that
   documents the Promote tab, rather than repeating it on every page.

### A task ("Writing an article", "Adding a person")

1. What you'll end up with, and what to have ready (pictures, texts).
2. Numbered steps from the first click to the published result, with a screenshot where the
   admin isn't obvious. For a new page: where in the page tree it goes, and which page type to
   pick.
3. What to check on the website afterwards (once the rebuild is done), and how to undo.

### The editing screens at a glance (`start/`)

What each screen looks like before readers click it. Start from
[the template](../templates/editing-screens.mdx): copy it to `start/editing-screens.mdx`, give it
the `sidebar.order` after the admin tour, and fill it in from the site's own page types and the
screens the guide covers.

1. **One section per page type the guide documents:** how to open its editor (with a marked
   shot of the click when it isn't obvious), then one subsection per tab, in the editor's order:
   a marked screenshot of the tab, **one line** on what's on it, and a link to the article that
   explains it. The first tab's shot is the editor as it opens, with every tab showing. Each page
   type's own article shows that shot again in its section "The editor", and links back here.
2. **"The other screens":** the page tree, the image library and one image, documents if the site
   uses them, the Settings menu and the settings the guide documents, Redirects, Deployments,
   Users. For each: where it sits (**Sidebar › Settings › Search & social**), a screenshot with
   that sidebar entry marked, one line, and a link.
3. **A visual index only:** no steps, no field lists, nothing the detailed articles say. If an
   entry needs more than its line, it belongs in the article it links to.

Shots: [05](05-screenshots.md#the-editing-screens-at-a-glance).

### A part of the admin (most checklist items)

Cover what `npm run coverage -- --details` lists for the item, **as this site has it**:
- which of its page types, snippets or settings it applies to
- what's switched off in this admin (`profile.json` → `features`)
- which group can do it

Link to the "Page by page" articles rather than repeating them. Leave out what the site
doesn't use, and mark it not applicable in `coverage.json`.

### Welcome (`index.mdx`)

- What the guide is for
- The admin's address (`site.admin` in `guide.config.json`), and that it isn't the website's
- The site in short: languages, the kinds of page and content, anything special
- Where to start (Starlight's `CardGrid` and `LinkCard`), first of all
  [the editing screens at a glance](#the-editing-screens-at-a-glance-start)
- **About the screenshots:** they come from a copy of the site on a developer's computer, so
  their content and dates can differ from the live site, while the fields, buttons and steps
  are the same. They show an administrator's view, and the name in them, Alex Morgan, is made
  up. Say it if the content is sample content, and that an orange ring marks what to click.

### What's fixed in the design (`help/`)

Everything visitors see that the admin can't change, grouped by place:
- the menu and the footer, as far as their settings don't reach; the site's fixed words (a
  table per language on multilingual sites)
- the look and the movement
- settings the site ignores

End with who to ask, and what to tell them: the page's address, what you expected, what
happened, a screenshot.

### Troubleshooting (`help/`)

One section per symptom ("My change doesn't show on the website"), each with its likely
causes, most likely first, and what to do about each.

## Components and formatting

```mdx
import Fields from '@kit/components/Fields.astro';
import Screen from '@kit/components/Screen.astro';
import { Card, CardGrid, LinkCard, Steps } from '@astrojs/starlight/components';

<Screen name="pages/home-hero" alt="The top of the home page" />
<Screen name="start/panel-status" alt="The Status panel" width={320} />

<Fields pageType="pages.HomePage" />
<Fields pageType="pages.HomePage" group="Hero" notes={{ hero_heading: 'Shown in large type.' }} />
<Fields pageType="pages.ArticlePage" from="date" to="excerpt" />
<Fields pageType="pages.FormPage" rows="form_fields" />
<Fields pageType="*" tab="Promote" />
<Fields pageType="*" tab="Settings" />
<Fields snippet="pages.Person" />
<Fields setting="site_settings.FooterSettings" />
<Fields block="call_to_action" />

:::tip[Short title]
Advice that saves time.
:::
:::caution[Never delete the home page]
Why, and what to do instead.
:::
```

- **Import every component an article uses,** as above, after the frontmatter. `npm run check`
  names a missing import before it builds.
- **`<Fields>`** labels come from the model; names are the fields' names in `model.json`. It
  also takes `tab`, `group`, `only`, `skip`, `from` and `to`, `notes` and `help={false}` (the
  comment at the top of `kit/components/Fields.astro` shows each). The Notes column already
  says, by itself, what the model knows: the choices, rows, blocks and formatting a field
  offers, its limits, what a chooser picks from ("Chosen from People."), its starting value
  and its help text. Write `notes` only for what the model can't know, such as where the
  website shows the field. An unknown page type,
  snippet, setting, block, tab, group or field stops the build: run `npm run discover` after
  the site changes.
- **Every `<Screen>` needs alt text** that says what the screenshot shows. Screenshots not
  taken yet show as placeholders until `npm run shots`.
- **Links** go between articles with a trailing slash and an anchor where it helps:
  `[Publishing](/start/saving-and-publishing/#publish)`. Starlight makes anchors from headings:
  lowercase, words joined by hyphens, punctuation dropped. `npm run check` fails on links that
  don't resolve.
- **Every article** has a `description` in its frontmatter. Frontmatter is YAML: put a value in
  quotes when it contains a colon (`description: "The hero: headline and buttons"`), or the
  build fails.
- **Build as you go:** run `npm run check -- --no-build` after `npm run build`, or plain
  `npm run check`, every article or two. One broken article stops the whole build.

When you write an article, update `coverage.json` for the items it covers:
`"status": "documented", "where": "/pages/home/#the-hero"`.
