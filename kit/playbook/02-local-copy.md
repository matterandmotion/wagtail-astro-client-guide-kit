# 02 The local copy, with content

Goal: the website running on this machine with content the client will recognise, and nothing
private in it.

## Before the first start: what could reach the outside

The local copy runs the website's own code, its Wagtail backend and its Astro frontend, so look
at the site before starting it:
- **Remote bindings.** Read the frontend's Cloudflare config: `frontend/cloudflare.config.ts`
  on starter sites, or a `wrangler.jsonc` / `wrangler.toml`. A binding marked `remote: true`
  would use the real Cloudflare resource in dev; the kit prints a note when it sees one.
- **Services the site calls from its own code:**
  - in `backend/`: email, webhooks, form handlers that forward to a CRM or a form service,
    payment and analytics APIs. Search for `requests`, `httpx`, `urllib`, API keys and service
    names.
  - in `frontend/src/`: `fetch(` calls to anything but the CMS. A starter site's forms run a
    spam check and send their notification email from the Worker.
- **Keys committed to the repo:** `.env` or `.dev.vars` files, at the top, in `backend/` or in
  `frontend/`. The kit prints a note when the repo commits one.

If you find any of these, tell the developer before going on. Never trigger them: don't send
the site's forms, and don't run anything that would call such a service.

What the kit does for you:
- runs both servers on localhost, in dev mode
- builds their environment from scratch: keys and tokens of its own, made at random, and
  nothing from your shell that names Cloudflare, R2, AWS, a database, a deploy hook, email or a
  credential; the servers get an empty home folder, so no saved Cloudflare login either
- writes the frontend's `.env` and `.dev.vars` itself, pointing it at the local backend
- gives the backend a fresh SQLite database of its own, and refuses to go on if the site's
  local settings would put the database or the uploads outside `.local-site/`

What the kit can't do is stop the site's own code from calling a service with a key that is
committed to the repo. That's why you look first.

## Start it

```bash
npm run site            # start (or check) the local copy
npm run site -- status  # what it holds, and where
npm run site -- logs    # the end of the backend's and the frontend's logs
npm run site -- stop
npm run site -- reset   # throw its database away and start again with fresh content
```

The first start takes a few minutes:
1. It unpacks the website at `site.ref` into `.local-site/site`.
2. It installs the backend's Python and packages (`uv sync --frozen`) and the frontend's
   packages (`pnpm install --frozen-lockfile`).
3. It makes a fresh database: migrations, the local admin user, the content
   ([below](#content-three-ways-in-this-order)), `sample/local-data.py` if there is one, and
   the starter's page snapshots and background tasks.
4. It starts the backend, with the admin, at `http://127.0.0.1:<site.backendPort>` and the
   website at `http://localhost:<site.port>`.

Later starts reuse everything that hasn't changed. A new commit, a change in `sample/` or
`reset` starts again with a fresh database.

**To look at the admin yourself,** open `http://127.0.0.1:<site.backendPort>/admin/` and sign in
with the email address and password in `.local-site/login.json`. That administrator, Alex
Morgan (`admin@example.com`, with a random password), is made up and exists only in the local
copy. Anything you change there changes only the local copy, and `npm run site -- reset` undoes
it.

The local website reads its content from the local backend when it starts, so it doesn't show
what you change in the admin afterwards; **Preview** in the admin does. Content the screenshots
need belongs in `sample/` (below), so that every fresh copy has it.

If the local copy doesn't start, run `npm run kit -- doctor`, then read the log the error names
(`npm run site -- logs`).

## Content: three ways, in this order

Screenshots need content, and the client should recognise their own site in them.

1. **The website's demo content.** Without a sample, the local copy runs the site's
   `manage.py seed_demo`, if it has one. On a starter site that's the starter's demo content,
   a made-up company, unless the site changed it. Check after the first start: open the admin
   and look at the pages. If they look like the real site, you're done. When the developer says
   the demo content is what the guide should show (a site that isn't live yet, say), skip
   `sample:export`, and add what the screenshots need in `sample/local-data.py`
   ([below](#data-a-sample-cant-hold-and-drafts)).
2. **The developer's local database has it.** This is the usual case.

   ```bash
   npm run sample:export                      # only lists the SQLite files it finds; changes nothing
   ```

   Ask the developer:
   - **which database** holds the site's content: a SQLite file (the starter's local one is
     `backend/db.sqlite3`), or a PostgreSQL database on their machine
   - **whether it holds data copied from the live site:** users, form submissions, orders.
     If it does, decide together which models to leave out.

   Then:

   ```bash
   npm run sample:export -- --database <file> [--skip <app.Model,…>]
   npm run sample:export -- --database postgresql://localhost/<name>   # or PostgreSQL
   npm run site                               # rebuilds the local copy with the sample
   ```

   - The website's own code reads the database: the local copy's backend, at `site.ref`.
   - A SQLite file is copied first, with SQLite's backup API: one short read through a
     read-only connection, so the copy is whole even while the developer's own backend is
     running and writing to it. Only the copy is read (and migrated, when it's behind the
     website's code), and it's deleted afterwards. A PostgreSQL database is read in a
     read-only transaction; when it's behind the website's code, the export stops and says
     what to do.
   - It keeps content only: pages, snippets, settings, images, the documents and tags that kept
     content uses, collections, locales, sites and redirects. Only published pages and
     snippets, unless you add `--keep-drafts`.
   - It leaves out users, groups, form submissions, revisions, log entries, comments,
     workflows and their states, locks, privacy settings, and the starter's snapshots and
     deployments. Links to them are emptied (a page's owner, an image's uploader). Fields that
     look like keys or passwords are emptied too.
   - Models whose names say they hold people's data (submissions, orders, messages,
     bookings…) are left out unless you `--include` them after checking. `--skip` takes
     `app.Model` labels (`pages.Person`) or whole apps.
   - Images are made at most 1600 px (`--max-size`) and their metadata is removed. An image
     whose file isn't found stops the export: point `--uploads` at a folder that holds the
     files (the site's media folder, or a copy of its R2 bucket), or ask the developer.
   - When `sample/media/` is large (it prints the size), `--limit <n>` keeps at most n pages of
     each page type, n of each snippet and n images, plus everything they use.
3. **There is no content anywhere:** no demo content, or none that fits the site's page types,
   and no database with the site's content. Ask the developer first: the quickest way is often
   for them to add a few pages in their own local admin, and export them as above. Otherwise,
   create the content in `sample/local-data.py`, with the site's own models and realistic text;
   the website's public pages are a good source. The guide's "About the screenshots" note then
   says the content is sample content.

`npm run kit -- help sample` explains every option.

### Review the sample before committing it

`sample:export` ends with a review list: strings that look like email addresses or phone
numbers, the documents the sample holds, pages and items that look like tests or examples, and
any redirects. Go through them:
- **The client's public contact details** (already on the website): fine to keep.
- **Anything else personal:** replace it in `sample/content.json` with made-up details
  (`Jane Example`, `jane@example.com`) or remove what holds it.
- **Documents:** check none is private.
- **Tests and redirects:** keep only what the guide needs.

The list only catches emails and phone numbers. **Read `sample/content.json` yourself** for
names, addresses, messages, unpublished announcements, internal notes and test pages. Tell the
developer what you changed.

`sample/content.json` holds Django fixtures: records with a `model`, a `pk` and their `fields`.
A page is two records with the same `pk`, `wagtailcore.page` and its page type's (for example
`pages.articlepage`). To remove a page by hand, remove both, and those of the pages below it;
or export again with `--skip` or `--limit`. `npm run site` checks the page tree when it loads
the sample.

`sample/` holds the client's content and pictures, and is committed with the guide. If the
guide's repo is public, ask the developer first; they may prefer to keep `sample/` out of git
(add it to `.gitignore`).

### IDs stored in content

The sample keeps every record's ID, so choosers and StreamField blocks that store an ID (a page,
an image, a snippet) still point at the same thing in the local copy. Links to something the
sample left out show as missing there; `sample:export` lists them. If a screenshot needs one of
them, export again with what it needs (`--include`, or without `--limit`), or recreate it in
`sample/local-data.py` and say in `NOTES.md` that it's made up.

### The site is live, as after launch

Starter sites have a status in **Settings › Site status**: staging (before launch: the admin
shows a Staging banner on every screen, and the website is hidden from search engines) or live.
The client uses the admin after launch, so the guide shows it that way, whatever the live site's
status today: on a fresh database the kit sets the local copy live, after the content and before
`sample/local-data.py`. The screenshots then show no banner, and the Go-live checklist and Site
status in their live state.

Going live the usual way reaches outside (an IndexNow key, a full rebuild, then search engines
told about every page), so the kit writes the status straight to the database instead, and:
- **the IndexNow key stays empty**, so the site never submits to IndexNow;
- **the tracking IDs** in Settings › Tracking & consent **are emptied**: a live website loads
  its trackers, so the local website opened in a browser would count visits in the client's
  analytics ([05](05-screenshots.md#where-a-shot-differs-from-what-readers-see) says how to show
  them);
- **the production URL is `site.url`**, or the one the content has when `site.url` is empty.

The local copy has no deploy hook and no Cloudflare credentials either, so its rebuilds end as
Skipped. Don't change the status or put tracking IDs back in `sample/local-data.py`.

### When loading the sample fails

`npm run site` shows Django's own reason. That usually means `sample/content.json` was exported
from an older version of the website: a field was renamed or removed since. Export it again; the
export reads with the website's code at `site.ref`, and migrates a SQLite copy that's behind. If
you edited the file by hand, check the record the message names. Then run `npm run site` again.

## Data a sample can't hold, and drafts

`sample/local-data.py` adds made-up records the sample can't or shouldn't hold. It runs once
after each fresh start, inside the local copy's backend with Django set up (the website's own
models import as usual), after the local admin user and the content. A change to it starts a
fresh database at the next `npm run site`. It's the place for:
- **a draft change** on a live page, for screenshots of drafts (the sample keeps only published
  versions, and no revisions)
- **a form submission**, for screenshots of Forms (submissions never come with the sample)
- **an owner** for the sample's pages, which have none
- **the live site's groups**, when they differ from the ones the local copy makes, as the
  developer describes them (the sample never carries groups;
  [03](03-plan.md#what-each-group-sees))
- **a made-up editor** in one of the site's groups, for screenshots of Users and Groups

Start from `kit/templates/local-data.py`. People in it are always made up. Write to the database
directly, as the template does: never send the site's forms or call code that sends email or
reaches an outside service.

## Dates

The sample keeps the dates of the database it came from: when each page was first published,
and the dates the site shows. The demo content has whatever dates `seed_demo` gives it, and
records `sample/local-data.py` makes are dated when the local copy was set up. Mention it in the
guide's "About the screenshots" note when dates show in screenshots.

The local copy runs in UTC, as starter servers do, so the dates the website prints come out as
they do live, and not in your own time zone. The admin shows times in the website's time zone
in screenshots.
