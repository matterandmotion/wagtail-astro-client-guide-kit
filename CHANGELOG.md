# Changelog

What each version of the kit does, for developers deciding whether to bring a guide's `kit/`
folder up to date (`npm run kit -- update`). A guide never has to update: it keeps working with
the kit it was made with.

## 0.2.3

Each page type's article shows its editor. Readers opening "The home page" looked for what its
editor looks like and found it only in "The editing screens at a glance". Checked against
Wagtail 7.4.5 and wagtail-astro-starter 0.3.0, on the starter's demo site and on the first real
guide.

**Page articles start with "The editor"**, the first section after the introduction, before
"What's where". It has:
- "To open it:" in one line, with a marked screenshot of the click when it isn't obvious;
- the editor on its first tab, at the normal width, with every tab showing and the first one
  marked. This is the first shot of the editing screens at a glance, reused;
- the tabs in one sentence;
- a link to the page type's section in the editing screens at a glance.

**`npm run check`** reads it from the built guide (group `editor`), once the editing screens at
a glance are documented in `coverage.json`. For each documented page type:
- **It fails** when the article has no section that links to the editing screens at a glance and
  shows a screenshot. The message names the article and what to add. It finds the section by its
  link rather than its heading, so it works in any language.
- **It fails** when the editing screens at a glance don't link to the page type's article: each
  page type needs its section there. Sidebar links don't count.
- **It fails** when the page type is documented only in the editing screens at a glance, which
  is an index, not an article.
- **It only warns** when the section comes after other sections. Where a section sits is easy
  to get wrong for a good reason (an article that starts with something more urgent), so it
  doesn't stop a guide.

**The checklist:** `editing-screens` says each page type's article links back to it.

**The playbook:**
- 04: "A page of the website" gets "The editor" as its step 3, with an example; the editing
  screens at a glance say each page type's article shows their first shot again.
- 05: "The editor of a page type": reuse the first tab's shot of the index, full size.
- 03: the plan mentions the section. 06: the new messages and the warning.

**Updating a guide:**
- Run `npm run check`. For each page type it names, add "## The editor" right after the
  article's introduction (playbook 04, "A page of the website"). Reuse the shots of the editing
  screens at a glance: the same `<Screen name>`, without `width`.
- If it says the editing screens at a glance don't link to an article, add that page type's
  section there, with the link.
- No new screenshots are needed, unless a click to open an editor isn't obvious and has no
  shot yet.

## 0.2.2

Screenshots can show where to click, and every guide starts with a picture of each screen
readers will open. Editors asked for both on the first real guide: they want to know what to
expect before they click something. Checked against Wagtail 7.4.5 and wagtail-astro-starter
0.3.0, on the first real guide.

**Shots: `mark`** draws an orange ring around what readers should click, after the shot's
`actions`: a selector as for `actions`, or a list of them.

```js
{ name: 'projects/works-grid-tab', page: '/', mark: 'role=tab[name="Works grid"]' },
```

- The ring is drawn on a layer over the page, so nothing moves, and it stays on its element as
  the page scrolls. It hides while its element is hidden.
- A mark that finds nothing visible within 10 seconds fails the shot, and says which.
- For "where to click" shots only: a tab, a sidebar entry, a pencil, a menu item.

**The checklist:** a new item, `editing-screens`, "The editing screens at a glance", in Getting
started and for every site. It is a visual index right after the tour of the admin, and covers:
- each page type's editor, with one marked screenshot per tab;
- the other admin screens editors open, each with where it sits in the sidebar;
- one line and a link to the detailed article for each.

`npm run coverage -- --details` lists each page type the guide documents with its editor's tabs
under the item, from `model.json` (hidden tabs left out). Checklist items can name such a list
(`siteList` in the schema).

**The playbook:**
- 03: the article goes in the plan, right after the admin tour; the Welcome page points to it.
- 04: how to write it, from a new template, `kit/templates/editing-screens.mdx` (one section per
  page type, a subsection per tab, then the other screens; one line and a link each, no steps).
  The Welcome page names it first under "Where to start", and says once that an orange ring
  marks what to click.
- 05: "Marking where to click" (when to mark and when not to, one ring per shot or two far
  apart, the selectors, the sidebar hidden in part shots) and how to shoot the visual index:
  whole windows shown small (`width={640}`), the tab or sidebar entry marked.

**Updating a guide:**
- `npm run coverage` adds `editing-screens` as todo, so `npm run check` fails until the guide has
  the article. Run `npm run coverage -- --details` for what it should cover and the page types'
  tabs.
- Copy `kit/templates/editing-screens.mdx` to `src/content/docs/start/editing-screens.mdx`, give
  it the `sidebar.order` after the admin tour, and move the later Getting started articles down
  one. Fill it in from the site's page types and the screens the guide documents.
- Add its shots (playbook 05), take them with `npm run shots -- <file>`, and look at each.
- Point the Welcome page to it, mention the orange ring under "About the screenshots", and set
  the item to `documented` at `/start/editing-screens/`.
- Optional: add a marked shot to steps that say "click the … tab" or "open … in the sidebar"
  where readers might not find it.

## 0.2.1

Guides show the admin as it is after launch. Editors use the admin once the website is live, and
screenshots with the Staging banner on every screen confused them. Checked against Wagtail
7.4.5, wagtail-astro-starter 0.3.0 and wagtail-headless-seo 0.1.0, on the starter's demo site,
and on the first real guide.

**The local copy is live** (`npm run site`): on a fresh database, after the content and before
`sample/local-data.py`, the kit sets Settings › Site status to live (`kit/lib/site-live.py`), so
the admin shows no Staging banner, and the Go-live checklist and Site status show their live
state. Nothing can leave this machine because of it:
- the status is written straight to the database, never saved through the model: no rebuild is
  asked for, and no IndexNow key is made. A key the content brought is emptied; without one,
  wagtail-headless-seo never submits to IndexNow;
- the tracking IDs (Settings › Tracking & consent) are emptied: a live website loads its
  trackers, so the local website opened in a browser would have counted visits in the client's
  analytics;
- the production URL is `site.url`, or the one the content has. It only shows as text in the
  local website's pages, and screenshots block requests to it.
The local copy still has no deploy hook and no Cloudflare credentials, so its rebuilds end as
Skipped. Checked with every outward connection blocked and recorded, on the starter's demo site
and on a real site: publishing while live, a full rebuild, and even a build reported as
succeeded made no attempt to reach outside.

**The checklist:** the `staging` item is gone (with the local copy live, it never applied). The
banner gets one sentence in `go-live`, now "The site's status, after launch", with no section
and no screenshot; the item also covers the checklist as it shows once the site is live, and
what Return to staging does. `admin-tour`, `ai-crawlers` and `tracking` no longer ask about
staging.

**The playbook:**
- 02: "The site is live, as after launch" replaces "Match the live site's state";
  `sample/local-data.py` no longer sets the status, and its template says to leave the status
  and the tracking IDs alone.
- 05: screenshots show the live state; the banner gets one sentence; how to show the live
  site's tracking IDs (typed in the shot, which never saves); the Go-live checklist cropped to
  its status line and Return to staging, since the local copy fails the checks for the server.
- 01 and 03: the guide shows the admin after launch whatever the live site's status today.

**Updating a guide:**
- Remove any block of `sample/local-data.py` that sets the site's status or the tracking IDs,
  then run `npm run site -- reset`: the local copy starts again, live.
- Run `npm run discover` (it reports "site status staging → live") and `npm run coverage`.
  Remove the `staging` item from `coverage.json` if it has one, and read the `go-live` item's
  new lines.
- Retake every screenshot (`npm run shots`) and look at each one: the Staging banner is gone,
  so admin screens are a little shorter, and a shot cut with `maxh` may show more. The
  Tracking & consent fields are now empty: type the IDs in the shot (playbook 05).
- Rewrite what the guide says about staging for readers on the live site: the banner in one
  sentence, no section; the Go-live checklist and Site status as they are after launch.
- Re-read playbook 02 ("The site is live, as after launch") and 05 ("Where a shot differs
  from what readers see").

## 0.2.0

Fixes from the first real guide written with the kit, and wagtail-astro-starter 0.3.0. Checked
against Wagtail 7.4.5, wagtail-astro-starter 0.2.2 and 0.3.0, and wagtail-headless-seo 0.1.0, on
the starter's demo site.

**Setup:**
- `.node-version` names Node 24.24.0 instead of `24`. Starter frontends need Node 24.22.0 or
  newer, and the local copy runs them on the kit's own Node; a bare `24` let a version manager
  pick an older Node 24. Node 24.24.0 also comes with npm 11.21.3, which installs without
  rewriting `package-lock.json`.
- `doctor` checks Node against `.node-version` as well as against the website's frontend, says
  how to switch with mise (which doesn't read `.node-version` unless told to), fnm or nvm, and
  notes a `.node-version` looser than the website needs. Its npm note says what an older npm
  does to `package-lock.json`, and how to undo it. It also names the starter versions the kit
  was checked against.
- Playbook 01: run everything with the Node in `.node-version`, and check after `npm install`
  that `package-lock.json` changed only by the guide's name (twice).
- `npm run admin-map`, a short form of `npm run kit -- admin-map`.

**Discovery:**
- A field's length limit includes one its form adds: a `MaxLengthValidator`, or the
  `maxlength` the browser gets. Starter 0.3.0's search description shows as `maxLength: 160` on
  every page type, so `<Fields>` tables say "Up to 160 characters." by themselves.
- `profile.json` → `limits.searchDescription`: the site's `SEARCH_DESCRIPTION_MAX_LENGTH`, or
  null on sites without it. `discover` lists a change to it.

**Sample content:** `sample:export` copies a SQLite database with SQLite's backup API
(`kit/lib/sqlite-backup.py`, run with the local copy's Python): one read through a read-only
connection, so the copy is consistent even while the developer's backend writes to the
database. It used to copy the file, which could catch a write halfway. The copy is still the
only thing read, and is deleted afterwards.

**Field tables and check:** `<Fields pageType="*" tab="Settings" />` tables the go-live and
expiry dates (`go_live_at`, `expire_at`), which Wagtail shows in the Status panel's "Set
publishing schedule" dialog rather than in a tab (`model.json` marks that tab `hidden`).
`check` asks for them as before, and now says how to table them when they're missing.

**The playbook:**
- 03: the groups and workflows in `profile.json` are the local copy's (what Wagtail and the
  site's migrations make, and what `sample/local-data.py` adds), never the live site's:
  `sample:export` doesn't carry them. Ask the developer. `kit/templates/local-data.py` shows
  how to recreate a group they describe.
- 03, "Ask the developer": ask once the plan is ready and before writing any article, then
  wait for the answers. It no longer also says to write Getting started first.
- 02, 04 and 06: the backup copy, the limits, and the table for the publishing schedule.

**wagtail-astro-starter 0.3.0** in the checklist, as `changes` with `starter: "0.3.0"`:
- "The website is not being updated", under Needs attention on the dashboard and at the top of
  Deployments, for content that can't be prepared for the website (deployments,
  website-updates, troubleshooting, admin-tour)
- the Meta description's 160 characters (seo-fields)
- the dashboard panels' new inset (admin-tour, deployments)
- corrected for every starter version: a rebuild waits about a minute from the first change,
  not the last (website-updates)

**Updating a guide:**
- `kit update` sets `.node-version` to 24.24.0 if the guide never changed it, and adds the
  `admin-map` script to `package.json`. Run the kit's commands with that Node; `npm run kit --
  doctor` says how.
- Run `npm run discover`. On a starter 0.3.0 site it reports the search description's limit
  on every page type; `<Fields>` then says it, so remove a `notes` entry that only repeats it.
- If `coverage.json` excuses `page:*.go_live_at` and `page:*.expire_at` under `fields` because
  they couldn't be tabled, table them with `<Fields pageType="*" tab="Settings" />` instead.
- Run `npm run coverage -- --details --all` and read the starter 0.3.0 changes. On a starter
  0.3.0 site, articles on Deployments, the dashboard, troubleshooting and search descriptions
  may need them, and dashboard screenshots need retaking.
- Re-read playbook 01, 02, 03 (groups, and when to ask) and 06.

## 0.1.0

The first version: a kit for writing a private guide to a website built with
wagtail-astro-starter, for the client's editors, in the Wagtail admin. It's a port of
[emdash-client-guide-kit](https://github.com/matterandmotion/emdash-client-guide-kit) 0.6.1,
with the same shape, commands, rules and publishing; what's specific to the platform was
rewritten for Wagtail and the starter. Checked against Wagtail 7.4.5, wagtail-astro-starter
0.2.2 and wagtail-headless-seo 0.1.0, on the starter's demo site.

**The local copy** (`npm run site`): the website repo at `site.ref`, unpacked with `git archive`
into `.local-site/`.
- The backend installs with `uv sync --frozen` and gets a fresh SQLite database: migrations,
  the sample content, a local administrator with a made-up email address and a random password
  (`.local-site/login.json`), the starter's snapshots and background tasks brought up to date.
  Django's `runserver` then serves the admin on `127.0.0.1:<site.backendPort>`.
- The frontend installs with `pnpm install --frozen-lockfile` and runs `astro dev` on
  `localhost:<site.port>`, against the local backend, with image transformations off.
- The environment is built from scratch: random keys and tokens of its own, and nothing that
  names Cloudflare, R2, AWS, a database, a deploy hook, email or a credential. The kit refuses a
  database or uploads outside `.local-site/`, and the copy runs in UTC.
- `start`, `stop`, `status`, `reset` and `logs`. `doctor` checks Node, npm, git, tar, uv,
  pnpm, the guide's packages, Playwright's Chromium, both ports and the website repo's layout
  and versions.

**Sample content** (`npm run sample:export`): `sample/content.json` (Django fixtures) and
`sample/media/` from a copy of the developer's SQLite database, or a PostgreSQL database on the
same machine read in a read-only transaction, read with the website's own code.
- Content only: pages, snippets, settings, images, the documents and tags kept content uses,
  collections, locales, sites and redirects. Users, groups, form submissions, revisions, logs,
  comments, workflow states and the starter's snapshots and deployments stay out; fields named
  like keys or passwords are emptied.
- Published content only unless `--keep-drafts`; `--skip`, `--include`, `--limit`,
  `--uploads` and `--max-size`. Images are made at most 1600 px, without their metadata.
- A review list of email addresses, phone numbers, test-like titles, redirects and documents.
- Without a sample, the local copy uses the site's `seed_demo` command, if it has one.
  `sample/local-data.py` (template in `kit/templates/`) adds made-up records the sample can't
  hold, such as drafts, a form submission or the site's status.

**Discovery** (`npm run discover`): `src/data/site/model.json` and `profile.json`, read inside
the local copy's backend.
- Every page type, snippet, setting and StreamField block, with each tab and field as the admin
  shows it: label, kind, required, help text, choices, rows, what a chooser picks, the blocks
  offered, rich text features.
- The Wagtail, Django, Python and starter versions, the website commit, languages, what the admin
  has switched on (forms, redirects, workflows, comments, scheduled publishing, locking,
  collections, documents, the starter's builds and previews, SEO), groups and their
  permissions, upload limits, the admin menu, the starter's screens, staging or live.
- Neither file holds people or content. Each run lists what changed since the last one.

**The admin, screen by screen** (`npm run kit -- admin-map`): every screen's headings, buttons,
tabs and labels, read-only, into `.local-site/admin-map.json`.

**Coverage** (`npm run coverage`): the checklist `kit/checklist/wagtail-admin.json`, 59 items on
the Wagtail 7.4 admin and what the starter adds (Deployments, previews on the website, Site
status and the Go-live checklist, the starter's settings, image limits, forms that arrive later
than their email), with what changed in which Wagtail version. Items apply by language, the
admin's features, the site's parts, field kinds, the starter's screens and staging. The site's
own items are `page:`, `snippet:`, `setting:`, `block:` and `screen:`.

**Field tables** (`<Fields>`) by `pageType` (`"*"` for the fields every page type shares),
`snippet`, `setting` or `block`, one `tab` or `group`, or a field's `rows`.

**Screenshots** (`npm run shots`) of the admin, the website and previews, from shot lists:
- admin screens by `path`, `page`, `pageType`, `add`, `snippet`, `setting` or `list`, and a
  `tab`
- parts by `fields`, `field`, `row`, `panel` (a side panel or a section of the form) or
  `selector`; the sign-in page with `signedOut`
- read-only: the browser signs in once, then every write is blocked, except Wagtail's preview
  check in preview shots, which never saves; nothing outside this machine is reached
- times in the website's time zone, animations stopped, Gravatar pictures replaced by Wagtail's
  default one

**A gate** (`npm run check`): coverage, fields, screenshots, links and privacy (email addresses,
the starter's secret settings, keys, tokens and local addresses), and warnings when screenshots
or `documented` don't match the Wagtail version, starter version and commit discovery found.

**Publishing and updates**, unchanged from the kit it was ported from: `npm run access` and
`npm run deploy` (a Cloudflare Worker behind Cloudflare Access, optionally from GitHub
Actions), and `npm run kit -- update`.

**The playbook** (`kit/playbook/` 01 to 08) and `AGENTS.md`, written for Wagtail and the
starter: groups and what each sees, the page tree, snippets and settings, StreamField blocks,
the Promote tab, rebuilds and previews, staging and going live, the image limits.

**Updating a guide:** nothing to do: this is the first version.
