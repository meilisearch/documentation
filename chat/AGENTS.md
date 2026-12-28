# AI assistant app

React widget and docs agent, deployed on Vercel as its own project. The Mintlify site loads the widget through `/chat-loader.js`.

```text
api/        HTTP entry. Two files, chat.ts and events.ts. Each re-exports one agent handler.
agent/      The docs assistant. Instructions, the router, tools, and the request handler.
app/        Browser widget. Components, hooks, and widget-only helpers.
shared/     Pure helpers imported by the agent, the widget, and ingestion.
```

`api/` stays thin because Vercel turns every file under it into a function. Agent code lives in `agent/`, next to `app/`, and both import `shared/` only. The widget does not import the agent. The agent does not import the widget.

## Tests

From the repository root:

```bash
npm test
npm run chat:test
```

`npm test` runs the assistant, the widget, and ingestion. `npm run chat:test` runs the assistant and the widget. Widget tests use jsdom. Assistant tests stay in Node and mock Meilisearch. `npm run chat:eval` runs the assistant against the indexes in `.env` (`.env.evals` overrides them). It needs `OPENAI_API_KEY`, uses `MEILISEARCH_SEARCH_KEY` or else `MEILISEARCH_ADMIN_KEY`, costs money, and is not part of `npm test`.

Put a test in `__tests__/` next to the module. Write the failing test first, and name it after the behavior. Import the module with a `.ts` specifier. Production code keeps the `.js` specifier, because Vercel does not rewrite it.

## Observability

PostHog traces one assistant message as `$ai_trace_id` and one conversation as `$ai_session_id`. Clicks go to `/api/events`, falling back to the conversation id when PostHog analytics consent or identity is absent and attaching PostHog ids only when consent allows. Thumbs up and down are sent as `survey sent` responses to the survey in `POSTHOG_FEEDBACK_SURVEY_ID`, so they appear on the trace in AI analytics. The environment variables are `POSTHOG_PROJECT_TOKEN`, `POSTHOG_HOST`, `POSTHOG_FEEDBACK_SURVEY_ID`, and `POSTHOG_FEEDBACK_QUESTION_ID`. Missing configuration never breaks the chat.

## Rate limiting and geo-blocking

`POST /api/chat` enforces per-IP sliding-window limits (10/min burst, 100/day) backed by Upstash Redis provisioned via the Vercel Marketplace (`KV_REST_API_URL`, `KV_REST_API_TOKEN`). Missing Redis config or Redis errors fail open so the chat stays available. Country-level geo-blocking (e.g., India) lives in the Vercel WAF on the `documentation-chat` project, not in the repository.

## Indexes and previews

[`.github/workflows/ingest-chat-indexes.yml`](../.github/workflows/ingest-chat-indexes.yml) updates the assistant indexes only on pushes to `main` (and `workflow_dispatch`), not on PRs. Mintlify previews load the matching Vercel branch deployment via [`chat-loader.js`](../chat-loader.js), which searches the same `main` indexes configured in Vercel ([`agent/config.ts`](agent/config.ts)) rather than per-PR indexes.
