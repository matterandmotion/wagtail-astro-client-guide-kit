# Changelog

What each version of the kit does, for developers deciding whether to bring a guide's `kit/`
folder up to date (`npm run kit -- update`). A guide never has to update: it keeps working with
the kit it was made with.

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
