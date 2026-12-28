export const DEFAULT_MODEL = "gpt-6-luna";
export const DEFAULT_RERANKING_MODEL = "rerank-3";
const DEFAULT_ALLOWED_ORIGINS = "meilisearch.com,*.meilisearch.com,*.mintlify.site";

export const MAX_MESSAGES = 30;
export const MAX_TEXT_LENGTH = 4000;
/** About 8k tokens. Safety net for the largest pages. */
export const MAX_PAGE_CHARS = 30_000;
/** Default `pagination.maxTotalHits`. */
export const MAX_PAGE_CHUNKS = 1000;
/** Federated multi-search pool. Meilisearch merges docs and routes by ranking score. */
export const RETRIEVE = 50;
/** Guardrail for the tool loop. Unused steps are not called. */
export const STEP_BUDGET = 8;

export type ChatConfig = {
  openaiKey: string | undefined;
  meiliUrl: string | undefined;
  meiliKey: string | undefined;
  voyageKey: string | undefined;
  /** Answers, routes, and judges evals. Only the reasoning effort differs. */
  model: string;
  /** Voyage model that reranks the Meilisearch hits. */
  rerankingModel: string;
  allowedOrigins: string[];
  docsIndex: string;
  routesIndex: string;
  changelogIndex: string;
  embedder: string;
  posthogToken: string | undefined;
  posthogHost: string | undefined;
  /** PostHog survey whose first question is a thumbs up/down. Feedback is dropped without it. */
  feedbackSurveyId: string | undefined;
  feedbackQuestionId: string | undefined;
  /** Upstash Redis for per-IP rate limiting. Injected by the Vercel integration. */
  redisUrl: string | undefined;
  redisToken: string | undefined;
};

/** Reads every setting once. Empty strings fall back to the defaults. */
export function readConfig(env: NodeJS.ProcessEnv = process.env): ChatConfig {
  return {
    openaiKey: env.OPENAI_API_KEY,
    meiliUrl: env.MEILISEARCH_URL,
    meiliKey: env.MEILISEARCH_SEARCH_KEY,
    voyageKey: env.VOYAGE_API_KEY,
    model: env.CHAT_MODEL || DEFAULT_MODEL,
    rerankingModel: env.CHAT_RERANKING_MODEL || DEFAULT_RERANKING_MODEL,
    allowedOrigins: (env.CHAT_ALLOWED_ORIGINS || DEFAULT_ALLOWED_ORIGINS)
      .split(",")
      .map((entry) => entry.trim())
      .filter(Boolean),
    docsIndex: env.MEILISEARCH_DOCS_INDEX || "docs-chunks",
    routesIndex: env.MEILISEARCH_ROUTES_INDEX || "api-routes",
    changelogIndex: env.MEILISEARCH_CHANGELOG_INDEX || "changelog-chunks",
    embedder: env.MEILISEARCH_EMBEDDER || "voyage",
    posthogToken: env.POSTHOG_PROJECT_TOKEN,
    posthogHost: env.POSTHOG_HOST,
    feedbackSurveyId: env.POSTHOG_FEEDBACK_SURVEY_ID,
    feedbackQuestionId: env.POSTHOG_FEEDBACK_QUESTION_ID,
    redisUrl: env.KV_REST_API_URL,
    redisToken: env.KV_REST_API_TOKEN,
  };
}

/** Env var names that are unset. The check matches what the process actually has. */
export function missingSettings(env: NodeJS.ProcessEnv = process.env): string[] {
  return (["OPENAI_API_KEY", "MEILISEARCH_URL", "MEILISEARCH_SEARCH_KEY", "VOYAGE_API_KEY"] as const).filter(
    (name) => !env[name],
  );
}
