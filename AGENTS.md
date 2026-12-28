# AGENTS.md

## Cloud Agent environment

Canonical setup and commands stay in [CONTRIBUTING.md](CONTRIBUTING.md). These details are easy to miss when running the docs in a Cloud Agent:

- Mintlify requires Node.js 20.17 or newer and refuses Node.js 25. The chat and ingestion tests need Node.js 22 or newer. Node.js 22 on the default Cloud Agent image is enough. `.nvmrc` lists 23. Do not install another Node.js version unless `mint dev` fails its version check.
- Install dependencies with `npm ci`. The local preview client is stored in `~/.mintlify` and is downloaded from `releases.mintlify.com` when it is missing.
- Start the site with `npx mint dev --no-open`. It listens on `http://localhost:3000`. `/` redirects to `/getting_started/overview`.
- Reading pages does not require a Mintlify account. Full-text search in the preview requires `mint login`.

## Tests

`npm run chat:eval` runs the docs assistant evals. It needs `OPENAI_API_KEY` in `.env`, costs money, and is not part of `npm test`. It uses `MEILISEARCH_SEARCH_KEY`, or `MEILISEARCH_ADMIN_KEY` when that is unset. `.env.evals` overrides the Meilisearch URL and index names.

## Moving pages

Putting an existing page under another navigation group, tab, or section is a page move, even when the request only names the group. Use the `move-page` skill: it moves the file to a path that matches the new group, updates `config/navigation.json` and internal links, and adds redirects in `config/redirects.json`. Do not only edit `config/navigation.json`.
