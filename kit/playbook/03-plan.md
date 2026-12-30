# 03 Learn the site, plan the guide

Goal: you know what every part of the admin does on this website, and you have a list of
articles that covers everything `coverage.json` asks for.

## What the admin has

```bash
npm run discover                # → src/data/site/model.json and profile.json
npm run admin-map               # → .local-site/admin-map.json: every admin screen's labels
```

- **`model.json`**: everything an editor fills in, as the admin labels it. `<Fields>` tables
  are built from it.
  - `pageTypes`: every page type, with where it can be added (`parents`, `children`), whether
    editors can add one (`creatable`, `maxCount`), whether it's a form page, and its editor's
    tabs (Content, Promote…) with their fields
  - `snippets` and `settings`: the same for each snippet (People, say) and each setting
    (Navigation, Footer…); a setting is per site or for the whole admin (`scope`)
  - `blockTypes`: every StreamField block an editor can add, with its fields and where it's
    offered (`usedIn`)
  - each field: its name, label, kind, whether it's required, help text, length limit (the
    field's own, or one its form adds: from starter 0.3.0, the search description's 160
    characters), choices, the rows of an inline list, what a chooser picks, the blocks
    offered, the rich text formatting offered, the panel it sits in (`group`)

  Fields every page type shares (on starter sites, the Promote tab's: the slug, and the search
  engine and sharing fields) are best documented once, with
  `<Fields pageType="*" tab="Promote" />`. A tab marked `hidden` is one Wagtail doesn't show:
  the page editor's Settings tab, whose go-live and expiry dates are in the Status panel's
  publishing schedule dialog. `<Fields pageType="*" tab="Settings" />` tables those two for
  every page type, under the dialog's name. `<Fields>` words the kinds in plain English
  (`kit/lib/field-kinds.mjs`): `text` is "Short text", `textarea` is "Text", `richText` is
  "Rich text", `rows` is "List of rows".
- **`profile.json`**:
  - the Wagtail, Django, Python and starter versions, other Wagtail packages, the website
    commit, the site's name and the admin's (`adminTitle`)
  - languages, and the languages people can pick for the admin
  - what this admin has switched on (`features`): forms, redirects, promoted search results,
    workflows, comments, scheduled publishing, locking, collections, documents, the starter's
    builds and previews (`headless`), the search engine fields (`seo`)
  - the local copy's groups and what each may do, and its active workflows (not the live
    site's: [below](#what-each-group-sees))
  - upload limits: image size and formats, the resizing tool the admin links to, documents
  - `limits`: limits the site sets in its settings, such as the most characters a search
    description takes (`searchDescription`, the starter's `SEARCH_DESCRIPTION_MAX_LENGTH`
    from 0.3.0; null before)
  - whether "Forgot password?" works (`signIn`; on starter sites it doesn't: the admin sends no
    email)
  - the admin menu as an administrator sees it, the screens the starter and the site add
    (`starterScreens`), and the local copy's status (live: the kit sets it, as after launch)
- **`admin-map.json`**: what each screen of this version's admin shows: headings, buttons,
  tabs, labels, the actions in its menus. Use it for exact wording, and open the local admin
  yourself for anything it doesn't answer. It isn't committed, because it holds content titles.

## What the website does with it

The admin says what can be changed; the website's code says what each change does. Read the
website repo (only read it):

- **Its README, AGENTS.md or CLAUDE.md**, if it has them, first; then
  **`docs/guides/editors.md`**, the starter's guide for editors as this site has it: rebuilds,
  previews, Deployments, staging and going live, the settings, forms, image limits.
- **The backend** (`backend/`): the page types and blocks (on starter sites in `pages/`), the
  settings (`site_settings/`, and the search engine settings of wagtail-headless-seo), any
  app of the site's own, and `config/settings/` (upload limits, rich text features, languages,
  time zone).
- **The frontend** (`frontend/src/`): on starter sites, one template per page type in
  `templates/`, the blocks in `components/blocks/`, the header and footer in `components/`,
  the layout in `layouts/`. For each page of the website, learn:
  - which fields it shows, where, and in what order
  - **what it shows when a field is empty**: a default, a fallback, or nothing
  - how text is treated: line breaks, capitals added by the design, length limits
  - how images are cropped and sized; whether focal points matter
  - how lists are ordered and filtered (articles by date, the menu as the settings order it)
  - what is **fixed in the code**: words, menus, layout, behaviour the admin can't change
  - for each language: what's translated, what's shared, and what visitors see when a
    translation is missing
- **Admin screens of the site's own** (in `starterScreens` and not Wagtail's): what they do,
  step by step.
- **Anything time-related**: when visitors see a change (on starter sites, after a rebuild),
  scheduled publishing, what the website caches.

Write what you learn that the code doesn't make obvious into `NOTES.md`, with the file it came
from. The next agent, or you after a refresh, will need it.

## What each group sees

The local copy signs you in as Alex Morgan, an administrator, so `admin-map` and every
screenshot show everything. Most readers are in a group instead, and Wagtail shows them only
what their group may use: the sidebar, the actions on a page, the settings. Before writing what
someone can do or where they find something, check it:
- **Which groups the live site has, and who is in each: ask the developer.** The local copy
  starts from a fresh database, and `sample:export` never carries users, groups or workflows.
  So `profile.json` → `groups` and `workflows` hold only what the local copy made: the groups
  Wagtail and the site's own migrations create, and whatever `sample/local-data.py` adds. On
  most sites those are Wagtail's **Editors** (no Publish) and **Moderators** (with Publish);
  starter sites let both see Deployments, start rebuilds and review form submissions. Ask
  whether the live site uses these as they are, has changed them, or has groups of its own,
  and whether its workflow is on. Record the answer in `NOTES.md`.
- **`profile.json` → `groups`**, for the permissions of the groups the local copy has: each
  group's permissions, its page permissions on parts of the page tree (add, change, publish,
  bulk delete, lock, unlock; "Root" is the whole tree), and its permissions on images and
  documents in each collection. A snippet or setting that no group has a permission for is for
  administrators only. When the live site's groups differ, recreate them in
  `sample/local-data.py` as the developer describes them (the template shows how), so
  `profile.json`, `admin-map` and the screenshots of a group's view match.
- **`profile.json` → `workflows`**: pages under a workflow are submitted for approval (for
  example to Moderators) before they're published. Wagtail's migrations make the
  **Moderators approval** workflow on every site, so it's there even when the live site has
  turned workflows off: ask.
- **What the admin shows each group:** the installed Wagtail decides who sees each menu entry
  and action. Its sources are in the local copy,
  `.local-site/site/backend/.venv/lib/python3.*/site-packages/wagtail/`: the menu items in the
  `wagtail_hooks.py` files (their `is_shown`), the page actions under `admin/`. The starter's
  and the site's screens are in their own `wagtail_hooks.py`.
- **Settings › Go-live checklist** shows only to people allowed to change Site status: only
  administrators, unless a group is given that permission.

Write which group each step is for, when it isn't everyone. Say once, early in the guide, that
its screenshots show an administrator's view: the whole sidebar and every setting. Say it again
in a screenshot's alt text where the administrators-only part is what the shot is about, such as
Settings › Users. Where a shot is about something other groups use too, leave the
administrators-only parts out of the frame: `selector: 'main'` drops the sidebar.

## What the guide must cover

```bash
npm run coverage -- --details
```

This adds to `coverage.json` everything this guide must account for:
- **the kit's checklist items that apply to this site** (`kit/checklist/`), with what each
  article should cover, the docs page, and the changes between Wagtail versions. Write for the
  changes marked "this site has it" and ignore the rest.
- **the site's own parts**:
  - `page:<app.Model>`, one per page type
  - `snippet:<app.Model>`
  - `setting:<app.Model>`
  - `block:<name>`, one per StreamField block
  - `screen:<name>`, the starter's or the site's admin screens that no checklist item covers

Each item ends up either `documented` (with the page that covers it) or `not-applicable` /
`deferred` with a reason. A reason is something a reviewer can check: "The site has no
documents: no field links to one (model.json)", "Only the developers use Settings › Sites".

An area the site doesn't use can still show in the readers' sidebar (Documents, or the
workflow reports under Reports). Mark it not applicable, and also name it in one place the
readers will find, such as a Help article, so an entry nobody explained doesn't puzzle them.

## Plan the articles

Organise the guide around **what the client sees on their website and wants to change**, not
around Wagtail's structure. A shape that works:

| Sidebar group | Folder | Holds |
| --- | --- | --- |
| Welcome | `index.mdx` | What the guide is, the site in short, where to start, about the screenshots |
| Getting started | `start/` | Signing in, a tour of the admin, **the editing screens at a glance**, pages and the page tree, the kinds of field, the page editor, saving and publishing (drafts, publishing, when the website changes, previews, scheduling, taking pages off the site, history, two people on one page) |
| Page by page | `pages/` | One article per page (or kind of page) of the website, top to bottom |
| The site's own groups | e.g. `journal/`, `team/` | Content the client adds often (writing an article, adding a person), and the site's own admin screens |
| Languages | `languages/` | Only for multilingual sites |
| Images and files | `media/` | The image library, preparing images (the site's limits), documents, collections |
| Site-wide | `site/` | The menu and the footer, settings, search engines and sharing, redirects, Deployments, the site's status (after launch) |
| People | `people/` | Users and groups, your account |
| Help | `help/` | What's fixed in the design, troubleshooting, areas for the developers |

**Every guide has "The editing screens at a glance"** (`start/editing-screens.mdx`, the
checklist's `editing-screens`), right after the tour of the admin: a picture of each screen
readers will open, before the articles that explain them. Plan it with the page types the guide
documents and their tabs (`npm run coverage -- --details` lists them), and the other screens the
plan covers. It's a visual index: the other items are documented in the articles its entries
link to, never in it ([04](04-writing.md#the-editing-screens-at-a-glance-start)). Each page
type's own article starts with a section "The editor" that shows the same first screenshot and
links back to it ([04](04-writing.md#a-page-of-the-website-page-by-page)).

Then map every `coverage.json` item to an article and an anchor. One article often covers
several items. Most `page:…` items are covered by a "Page by page" article, `snippet:…` items
by a how-to such as "Adding a person", `setting:…` items by a Site-wide article, and `block:…`
items by the articles of the pages that offer them (`usedIn` in `model.json`) or one article on
building pages from blocks.

As you create each folder, add its group to the `sidebar` in `astro.config.mjs`. `group()` is
a helper defined at the top of that file; it lists every article in the folder, ordered by each
article's `sidebar.order`:

```js
sidebar: [
  { label: 'Welcome', slug: 'index' },
  group('Getting started', 'start'),
  group('Page by page', 'pages'),
],
```

`src/content/docs/index.mdx` is a placeholder from the template: rewrite it as the guide's
Welcome page ([04](04-writing.md#welcome-indexmdx)).

## Ask the developer, all at once

Once the plan is ready, and before you write any article, send the developer one message
with:
- the article plan, and the items you'd mark not applicable, with reasons
- every question the code and the admin didn't answer, numbered: which local database holds
  the content, the live admin's address (if `site.admin` is empty), the contact for changes in
  the code, who uses the admin and in which group, which groups the live site has and what each
  may do, whether its workflow is on, the client's words for things, whether the site is live or
  still in staging and who goes live, who receives the forms' emails, who looks after backups,
  and anything else you found

In this order:
1. Commit what you have (`NOTES.md` with the plan, `src/data/site/`, `coverage.json`).
2. Send the message, and end your turn with it. Don't write articles while the answers are
   pending: who uses the admin, the groups and the workflow change most of them, Getting
   started included.
3. When the answers come, record them in `NOTES.md`, then start writing
   ([04](04-writing.md)).

If the developer asks you to go on before answering everything, write first the articles the
open questions don't touch, and note in `NOTES.md` which articles assume an answer.

## The admin's own language

Each person picks the admin's language in their account (**Preferred language**;
`profile.json` → `adminLanguages` lists the choices when the site limits them). `admin-map`
and the screenshots show the admin as the local administrator sees it, who never picked one. If
the readers use the admin
in another language, ask the developer how to name labels; on a multilingual site, that choice
is separate from the languages of the content.
