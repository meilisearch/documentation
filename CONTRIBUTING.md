# Contributing to the documentation

This guide covers how to set up your environment and run the docs locally, rebuild the staging search index, run tests, and work with code samples and the OpenAPI spec.

## Table of contents

- [Technical requirements](#technical-requirements)
- [Install](#install)
- [Docs writing](#docs-writing)
- [Run the docs locally](#run-the-docs-locally)
- [Documentation search](#documentation-search)
- [Tests](#tests)
- [Code samples](#code-samples)
- [OpenAPI Mintlify file](#openapi-mintlify-file)
- [Management API reference](#management-api-reference)
- [Deployment](#deployment)

## Technical requirements

- **Node.js** 22 or newer, but older than 25. Mintlify refuses Node.js 25. Ingestion uses `path.matchesGlob`, which needs Node.js 22.
- **npm** (comes with Node.js)

## Install

From the root of the repository:

```bash
npm install
npm install --prefix chat
```

The chat widget is its own package. The second command installs it. Unit tests and `npm run typecheck` need both.

## Docs writing

Before writing or editing documentation content, read our guide on [Contributing to our documentation](https://www.meilisearch.com/docs/resources/help/contributing_docs).

## Run the docs locally

To preview the documentation site and see your changes as you edit:

1. Start the dev server:

```bash
npx mint dev
```

2. Open [http://localhost:3000](http://localhost:3000) in your browser. The preview updates automatically when you save MDX files.

## Documentation search

Local preview and Mintlify preview URLs search the `mintlify-staging` index. meilisearch.com searches `mintlify-production`, which the [scraper workflow](.github/workflows/scraper.yml) rebuilds on every push to `main`. A merge does not update staging.

Run the rebuild when you change the search config and need that change in local search or in a preview. It rebuilds the shared `mintlify-staging` index, so every local preview and every Mintlify preview picks up the new index.

You need Docker, `jq`, and a `.env` file at the repository root. `.env` is gitignored.

```bash
MEILISEARCH_API_KEY=your-master-key
# Optional. Defaults to the docs search instance.
MEILISEARCH_HOST_URL=https://ms-909f535664f8-173.lon.meilisearch.io
# Optional. Leave unset unless you are testing embeddings.
OPENAI_API_KEY=your-openai-key
```

`MEILISEARCH_API_KEY` is the master key of the docs search instance. The public search-only key is not enough.

```bash
npm run rebuild-search-staging
```

### Docs assistant indexes

The [ingest workflow](.github/workflows/ingest-chat-indexes.yml) updates the Ask AI assistant indexes only on pushes to `main` (and manual `workflow_dispatch`), not on PRs. Mintlify previews route the widget to the matching Vercel branch deployment via [`chat-loader.js`](chat-loader.js), which searches the same `main` indexes configured in Vercel ([`chat/agent/config.ts`](chat/agent/config.ts)) rather than per-PR indexes.

## Tests

`chat/agent/`, `chat/shared/`, and `scripts/ingest/` run in Node. `chat/app/` runs in jsdom. Integration tests talk to a real Meilisearch and are not part of `npm test`.

| Script | What it runs |
|--------|----------------|
| `npm test` | Every unit test |
| `npm run chat:test` | The assistant, the widget, and `chat/shared/` |
| `npm run ingest:test` | Ingestion, plus `chat/shared/` (ingestion imports those helpers) |
| `npm run ingest:integration` | The Meilisearch sink. Fails if `MEILI_TEST_URL` is unset. |
| `npm run chat:eval` | The docs assistant against the indexes in `.env`. Needs `OPENAI_API_KEY` and costs money. Uses `MEILISEARCH_SEARCH_KEY`, or `MEILISEARCH_ADMIN_KEY` when the search key is unset. `.env.evals` overrides the URL and index names. Not part of `npm test`. |
| `npm run test:watch` | The unit tests in watch mode |
| `npm run typecheck` | `scripts/ingest` and `chat/` |

Write the failing test first. Name the test after the behavior, and put it in `__tests__/` next to the module.

To run the integration tests locally:

```bash
docker run --rm -d -p 7700:7700 -e MEILI_ENV=development -e MEILI_MASTER_KEY=masterKey getmeili/meilisearch:v1.58
MEILI_TEST_URL=http://localhost:7700 MEILI_TEST_KEY=masterKey npm run ingest:integration
```

### Broken links

Check for broken links in the doc site:

```bash
npx mint broken-links
```

### Other test scripts

| Script | What it does |
|--------|----------------|
| `npm run check-code-samples-usage` | Ensures every entry in `.code-samples.meilisearch.yaml` is either mapped to a route of the Meilisearch API or Management API OpenAPI file, or used in an MDX snippet. Exits with error if not. |
| `npm run check-openapi-code-samples` | Checks a Mintlify OpenAPI file for missing cURL code samples per route. Use with `curl-check` or `info`, and the path of the file (see script header). |
| `npm run check-unused-integration-samples` | Fetches the CLI’s and each SDK’s `.code-samples.meilisearch.yaml` and reports samples that are not used in this repo (candidates for removal in the CLI and SDKs). |
| `npm run check-missing-integration-samples` | Informational only. Compares doc snippet imports to the CLI’s and each SDK’s samples and lists, per repo, which imported keys are missing on the integration side. |
| `npm run check-broken-links` | Checks internal links in MDX files against local pages, OpenAPI-generated reference pages, and redirect sources. Runs from local files only. |
| `npm run check-openapi-routes-coverage` | Checks that every route of the OpenAPI spec is listed in the API reference pages of `config/navigation.json`. Exits with error if not. |

## Linting

Lint the repository with:

```bash
npm run lint
```

`npm run lint:chat` lints only the assistant app.

## Code samples

### What they are

Code samples are stored in [`.code-samples.meilisearch.yaml`](/.code-samples.meilisearch.yaml) (and in the [CLI repo](https://github.com/meilisearch/cli) and each SDK repo). They map operation names (e.g. `get_indexes`) to code snippets in multiple languages. The docs use them in the API reference (via the OpenAPI Mintlify file) and in guides (via generated MDX snippets).

**When adding a cURL example in `/learn/` or `/reference/api/`:** prefer adding a new entry in `.code-samples.meilisearch.yaml`, then running the snippet generator and importing the generated snippet in the page, rather than writing the example inline in the MDX.

### Update or generate code sample snippets

- **Edit samples for the docs (cURL):** update [`.code-samples.meilisearch.yaml`](/.code-samples.meilisearch.yaml) in this repo. Keys should match OpenAPI operation IDs or be referenced explicitly in MDX.
- **Regenerate the MDX snippets** used in the site (e.g. in `snippets/generated-code-samples/`):

```bash
npm run generate-code-sample-snippets-file
```

This script reads the local [`.code-samples.meilisearch.yaml`](/.code-samples.meilisearch.yaml) and fetches the CLI’s and each SDK’s `.code-samples.meilisearch.yaml` from GitHub, then generates one MDX file per operation in `snippets/generated-code-samples/` with a `<CodeGroup>` for all languages. The CLI tab comes right after cURL.

## OpenAPI Mintlify file

The Meilisearch API reference is built from a Mintlify-ready OpenAPI file that includes injected code samples and cleaned metadata.

### Where the base OpenAPI file comes from

The base spec is **Meilisearch’s OpenAPI file** from the [latest Meilisearch GitHub release](https://github.com/meilisearch/meilisearch/releases/latest). It is shipped as the asset `meilisearch-openapi.json` in that release.

### Generate the OpenAPI Mintlify and error code files

1. **Fetch the assets** (writes the latest OpenAPI and error code files from the Meilisearch release in `assets/engine-release-assets/`, and the Meilisearch Cloud OpenAPI spec and error codes in `assets/cloud-assets/`):

```bash
npm run fetch-assets
```

Set `GITHUB_PAT` or `GH_TOKEN` with access to the private [meilisearch-cloud](https://github.com/meilisearch/meilisearch-cloud) repository to fetch the Cloud assets. Without a token, they are skipped with a warning.

2. **Generate the OpenAPI Mintlify files** (`assets/engine-release-assets/meilisearch-openapi-mintlify.json`, with code samples injected from this repo, the CLI repo and SDK repos, and `assets/cloud-assets/meilisearch-cloud-openapi-mintlify.json`, with the cURL and CLI samples only):

```bash
npm run generate-mintlify-openapi-file
```

Optional: set `GITHUB_PAT` or `GH_TOKEN` for higher rate limits when the script fetches SDK code sample files from GitHub.

3. **Generate the error code lists** (reads `assets/engine-release-assets/meilisearch-error-codes.json` and `assets/cloud-assets/meilisearch-cloud-error-codes.json`, and injects the code lists into `reference/errors.mdx` and `reference/management-api-errors.mdx` between their `generated:error-codes` markers, leaving the surrounding prose untouched):

```bash
npm run generate-error-codes
```

## Management API reference

The Management API reference (the Meilisearch Cloud API, at the bottom of the Reference tab) is generated by Mintlify from `assets/cloud-assets/meilisearch-cloud-openapi-mintlify.json`. `npm run generate-mintlify-openapi-file` builds this file from `assets/cloud-assets/meilisearch-cloud-openapi.yaml`, fetched from `api/swagger/v2/swagger.yaml` in the meilisearch-cloud repository. Unlike the engine API reference, there is no page list to maintain in `config/navigation.json`.

Each route shows only a cURL sample and, when the CLI implements the route, a CLI sample. The SDKs do not cover the Management API. The cURL samples are in `.code-samples.meilisearch.yaml`, between `## BEGIN /reference/management-api` and `## END /reference/management-api`. Their keys start with `management_`, and the line above each key is its route id, as for the Meilisearch API. The CLI samples use the same keys in the [CLI repo](https://github.com/meilisearch/cli). Every route needs a cURL sample: CI fails otherwise.

## Deployment

The docs are deployed by Mintlify when changes are pushed to `main`. After each deployment, the [post-deployment workflow](.github/workflows/post-deployment.yml) runs (on every push to `main`, on [workflow_dispatch](https://docs.github.com/en/actions/using-workflows/manually-running-a-workflow), and daily at 23:00 UTC).

It does the following:

1. **Build code samples**: Runs `generate-code-sample-snippets-file`. If `snippets/` has changes, it commits and pushes them to `main` (which triggers a new Mintlify deployment). This keeps generated snippets in sync with `.code-samples.meilisearch.yaml` and the SDK repos.

2. **Fetch assets**: Fetches the latest `meilisearch-openapi.json` and `meilisearch-error-codes.json` from the Meilisearch GitHub release, and the Meilisearch Cloud OpenAPI spec and error codes from the private `meilisearch-cloud` repository. Each changed file is committed separately and pushed to `main`. The Cloud spec is validated with `npx mint openapi-check` before being committed.

3. **Generate and check Mintlify OpenAPI**: Runs `generate-mintlify-openapi-file`, validates both files with `npx mint openapi-check`, then commits and pushes each file that changed.

4. **Generate error codes**: Runs `generate-error-codes`, then commits and pushes each changed error page.

Each step commits separately so the history stays clear. Contributors don’t need to run these steps manually for normal edits; the workflow keeps code samples and OpenAPI files up to date after merges to `main`.

A concurrency group ensures only one run executes at a time, so multiple triggers (many commits merged on `main`) do not run in parallel and cause conflicting commits.

The docs search index is separate from this workflow. See [Documentation search](#documentation-search).
