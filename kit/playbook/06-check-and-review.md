# 06 Check, and hand over for review

Goal: `npm run check` passes, the developer has read the guide, and the guide records what it
describes.

## npm run check

```bash
npm run check                 # builds the guide, then checks it
npm run check -- --no-build   # checks the last build
```

Before building, it reads the articles for mistakes the build reports badly: a component used
without its import, frontmatter that isn't valid YAML, and `<Fields>` tables that name a page
type, snippet, setting, block, tab or field the website doesn't have.

| It fails on | Fix |
| --- | --- |
| `coverage: … still to do` | Write the article, or mark the item `not-applicable` with a reason a reviewer can check |
| `coverage: … no heading or anchor` | The `where` in `coverage.json` points at an anchor that doesn't exist; match the heading |
| `editor: … doesn't show the … editor` | The page type's article needs a section "The editor" right after its introduction, with a screenshot of the editor and a link to its section in the editing screens at a glance ([04](04-writing.md#a-page-of-the-website-page-by-page)). `check` finds it as the article's first section that links there |
| `editor: … doesn't link to …` | The editing screens at a glance need a section for that page type's editor that links to its article |
| `fields: … in no <Fields> table` | Add the fields to a table, or list them under `"fields"` in `coverage.json` with the reason, by item and field: `"page:pages.ArticlePage.excerpt": "…"`, or `"page:*.canonical_url"` for a field every page type shares. The go-live and expiry dates (`go_live_at`, `expire_at`) are in no tab the admin shows: `<Fields pageType="*" tab="Settings" />` tables them |
| `screenshots: still to take` | Add the shot to `shots/` and run `npm run shots` |
| `links: …` | Fix the link or the heading it points at |
| `privacy: email address …` | Remove it, or, if it's the client's public address and meant to be there, add it to `privacy.allow` in `guide.config.json` |
| `privacy: a value for the secret setting … / a Django secret key / a local address …` | Remove it. A localhost address usually means text copied from the local copy |

`check` reads the built pages' text. It can't see inside screenshots: those you check by eye
([05](05-screenshots.md#look-at-every-one-check-cant)).

It also warns about:
- **A page type's section "The editor" after other sections:** move it up, right after the
  article's introduction.
- **Screenshots taken from another Wagtail version or website commit:** retake them.
- **`documented` in `guide.config.json` differing from what discovery found:** set it when the
  guide describes the site (below).
- **A Wagtail, starter or wagtail-headless-seo version the kit's checklist wasn't checked
  against:** check what the items say in the local copy's admin.
- **`deferred` items:** they're allowed, but say so to the developer.

## Read it yourself first

Run `npm run dev` (the guide at http://localhost:4322) and read the guide as the client would:
- Does every page answer "how do I change this"?
- Do the screenshots match the text?
- Are the steps in the right order?

## Hand over

1. Set `documented` in `guide.config.json` to what the guide now describes, from
   `src/data/site/profile.json`:
   - `wagtail`: the Wagtail version
   - `starter`: the starter version
   - `siteCommit`: the website commit
2. Update `NOTES.md` with anything the next agent needs.
3. Commit, and tell the developer:
   - what the guide covers
   - what you marked not applicable or deferred, and why
   - anything you weren't sure about, with the article it's in
   - questions only they or the client can answer

The developer reads the guide before it goes to the client. Publishing is theirs to do
([08 Publishing](08-publishing.md)).
