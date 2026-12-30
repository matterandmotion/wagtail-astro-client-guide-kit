# wagtail-astro-client-guide-kit

A kit for writing a website guide for a client's site built with
[wagtail-astro-starter](https://github.com/matterandmotion/wagtail-astro-starter) (Wagtail as a
headless CMS, an Astro website on Cloudflare): a private
[Starlight](https://starlight.astro.build) site that shows the client's team how to run their
website in the Wagtail admin, page by page, with screenshots and field tables taken from the
site itself.

It's made for developers who build sites with the starter, and their coding agents, whatever
the tool or model: `AGENTS.md` is the entry point. Each guide documents the Wagtail and starter
versions its site runs, and never asks the site to upgrade.

**Status:** an early version (0.2.0). See [CHANGELOG.md](CHANGELOG.md) for what each version
does.

- **Checked against Wagtail 7.4.5 and wagtail-astro-starter 0.2.2 and 0.3.0**, with the
  starter's demo content. Other versions usually work; the guide always describes what the
  site's own admin shows.
- **Tested on Linux with Node 24.** macOS and Windows aren't tested yet.

It's a port of [emdash-client-guide-kit](https://github.com/matterandmotion/emdash-client-guide-kit),
the same kit for EmDash sites: same commands, same rules, same way of publishing.

## Using it

Needs, on the machine that writes the guide:
- Node 24.24.0, as `.node-version` says (the website's frontend runs on the kit's Node, and the
  starter asks for 24.22 or newer; this Node also brings npm 11.21), git and tar
- [uv](https://docs.astral.sh/uv/) and [pnpm](https://pnpm.io), which the local copy of the
  website installs and runs with
- the website's git repo on the same machine

Use npm 11.21 or newer: older npm rewrites `package-lock.json` when it installs, and its
lockfiles can fail `npm ci` on GitHub Actions.

1. Create the guide from this template, as a private repo next to the website's:

   ```bash
   gh repo create acme-guide --private --template matterandmotion/wagtail-astro-client-guide-kit --clone
   ```

2. Open it with your coding agent and ask it to write the guide for the website. It starts at
   [AGENTS.md](AGENTS.md) and follows [kit/playbook/](kit/playbook/). Along the way it will ask
   you:
   - where the website repo is, and which commit is live
   - which of your local databases holds the site's real content
   - what the client calls things, and who uses the admin
   - who to name for changes in the code
3. Review what it wrote, then publish the guide behind access control. The kit can do that on
   Cloudflare ([kit/playbook/08-publishing.md](kit/playbook/08-publishing.md)).

When the website changes, ask the agent to refresh the guide
([kit/playbook/07-refresh.md](kit/playbook/07-refresh.md)).

## Updating a guide's kit

A guide keeps the kit version it was made with, and keeps working with it. To bring a guide to
a newer kit, when you want its fixes or its knowledge of newer Wagtail and starter versions:

```bash
npm run kit -- update            # shows what would change
npm run kit -- update --apply    # does it; then npm test, npm run check, and commit
```

It replaces the kit's own files, adds the template's new files, and adds new npm scripts and
dependencies. The guide's articles, screenshots and settings stay as they are. A file both the
guide and the kit changed is left alone, with the kit's change shown to bring over by hand.

## What the kit does

- **A local copy of the website** (`npm run site`): built from the website repo at one commit,
  with the Wagtail backend and its admin on one local port and the Astro website on another. It
  starts from a fresh database with sample content: a copy of the developer's local content
  (`npm run sample:export`), or the site's own demo content. It runs on localhost without
  Cloudflare, database, email or deploy settings, and never touches the website repo, the
  developer's database or the live site.
- **The admin, read from the copy:**
  - `npm run discover`: every page type, snippet, setting and StreamField block with the
    admin's own labels, tabs and help texts; the Wagtail and starter versions, languages,
    what's switched on, groups and their permissions, upload limits, staging or live
  - `npm run admin-map`: every screen's headings, buttons, tabs and labels
- **What the guide must cover** (`npm run coverage`): the kit's checklist of the Wagtail admin
  and the starter's screens, filtered to what applies to the site and its versions, plus the
  site's own page types, snippets, settings, blocks and admin screens.
- **Field tables and screenshots that can be regenerated:**
  - `<Fields>` tables built from the model
  - read-only screenshots of the admin, the website and previews, from shot lists
    (`npm run shots`), shown with `<Screen>`
- **A gate** (`npm run check`): the guide doesn't pass while anything is uncovered, a field or
  screenshot is missing, a link is broken, or something private shows.
- **Private publishing, if you want it** (`npm run access`, `npm run deploy`): the guide on a
  Cloudflare Worker with Cloudflare Access in front, readers invited by email, and a check
  after each deploy that no address shows the guide without sign-in. It can also deploy from
  GitHub Actions on every push. Any other static host works too.

How an agent uses all this is in [AGENTS.md](AGENTS.md) and [kit/playbook/](kit/playbook/).
`kit/` belongs to the kit; everything else belongs to a guide made from it
([kit/README.md](kit/README.md)). Changing the kit itself: [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE)
