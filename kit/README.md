# kit/

This folder belongs to the kit, together with `AGENTS.md`, `CLAUDE.md`, `CONTRIBUTING.md` and
`CHANGELOG.md`. Don't change it in a guide: a later version of the kit replaces it
(`npm run kit -- update`). Everything about the client and their website lives in the guide's
own files:

- `guide.config.json`, `NOTES.md`, `coverage.json` and `astro.config.mjs`
- `src/`, `shots/` (the screenshot lists) and `sample/` (the sample content)

| Folder | What it holds |
| --- | --- |
| `playbook/` | How to write a guide, step by step; `AGENTS.md` links into it |
| `checklist/` | Every part of the Wagtail admin, and of what wagtail-astro-starter adds to it, that a guide may need to cover, with what changed in which version |
| `templates/` | Starting points for a guide's `README.md`, `sample/local-data.py` and its article "The editing screens at a glance" (`editing-screens.mdx`), and an optional deploy workflow (`deploy.yml`) |
| `bin/kit.mjs` | The command line: `npm run kit -- help` |
| `commands/` | One file per command |
| `components/` | Astro components for the articles (`<Fields>`, `<Screen>`), imported as `@kit/components/…` |
| `lib/` | Code the commands share, and the Python scripts they run inside the local copy's backend (`*.py`) |
| `schema/` | JSON schemas for `guide.config.json`, `coverage.json` and the checklist |
| `test/` | The kit's tests: `npm test` |

## Rules every command follows

- **The website repo is only read.** Files come from a commit (`git show`, `git archive`), never
  from its working tree. The website's own databases, uploads and settings are never opened,
  except to read them when a command says it does: `sample:export` reads a copy of a SQLite
  database (made with SQLite's backup API, through a read-only connection), or a PostgreSQL
  database in a read-only transaction.
- **Only localhost.** Commands that talk to a running website refuse any address except
  `localhost` and `127.0.0.1`.
- **No credentials reach the local copy.** It runs with a fresh SQLite database and keys of its
  own, without Cloudflare, R2, database, email or deploy-hook settings, so it can't reach a
  real account or service even by mistake.
- **Publishing is separate.** Only `access` and `deploy` talk to Cloudflare, with the
  developer's token, about the guide's own Worker and Access app. They never touch the website
  or its Cloudflare resources, and never print the token.
