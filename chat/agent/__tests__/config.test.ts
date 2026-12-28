import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_MODEL, DEFAULT_RERANKING_MODEL, missingSettings, readConfig } from "../config.ts";

const ORIGINAL = { ...process.env };

afterEach(() => {
  process.env = { ...ORIGINAL };
});

describe("readConfig", () => {
  it("reads settings from the env it is given, not from the process", () => {
    process.env.CHAT_MODEL = "from-process";
    const config = readConfig({
      OPENAI_API_KEY: "openai",
      MEILISEARCH_URL: "http://meili.test",
      MEILISEARCH_SEARCH_KEY: "key",
      VOYAGE_API_KEY: "voyage",
      CHAT_MODEL: "model",
      CHAT_RERANKING_MODEL: "reranker",
      CHAT_ALLOWED_ORIGINS: " example.com , *.example.com ",
      MEILISEARCH_DOCS_INDEX: "docs",
      MEILISEARCH_ROUTES_INDEX: "routes",
      MEILISEARCH_CHANGELOG_INDEX: "changelog",
      MEILISEARCH_EMBEDDER: "embed",
      POSTHOG_PROJECT_TOKEN: "phc_token",
      POSTHOG_HOST: "https://eu.i.posthog.com",
      POSTHOG_FEEDBACK_SURVEY_ID: "survey",
      POSTHOG_FEEDBACK_QUESTION_ID: "question",
      KV_REST_API_URL: "https://redis.test",
      KV_REST_API_TOKEN: "redis-token",
    });

    expect(config).toEqual({
      openaiKey: "openai",
      meiliUrl: "http://meili.test",
      meiliKey: "key",
      voyageKey: "voyage",
      model: "model",
      rerankingModel: "reranker",
      allowedOrigins: ["example.com", "*.example.com"],
      docsIndex: "docs",
      routesIndex: "routes",
      changelogIndex: "changelog",
      embedder: "embed",
      posthogToken: "phc_token",
      posthogHost: "https://eu.i.posthog.com",
      feedbackSurveyId: "survey",
      feedbackQuestionId: "question",
      redisUrl: "https://redis.test",
      redisToken: "redis-token",
    });
  });

  it("falls back when optional values are empty", () => {
    const config = readConfig({
      CHAT_MODEL: "",
      CHAT_RERANKING_MODEL: "",
      CHAT_ALLOWED_ORIGINS: "",
      MEILISEARCH_DOCS_INDEX: "",
      MEILISEARCH_ROUTES_INDEX: "",
      MEILISEARCH_CHANGELOG_INDEX: "",
      MEILISEARCH_EMBEDDER: "",
      POSTHOG_PROJECT_TOKEN: "",
      POSTHOG_HOST: "",
    });

    expect(config.model).toBe(DEFAULT_MODEL);
    expect(config.rerankingModel).toBe(DEFAULT_RERANKING_MODEL);
    expect(config.allowedOrigins).toEqual(["meilisearch.com", "*.meilisearch.com", "*.mintlify.site"]);
    expect(config.docsIndex).toBe("docs-chunks");
    expect(config.routesIndex).toBe("api-routes");
    expect(config.changelogIndex).toBe("changelog-chunks");
    expect(config.embedder).toBe("voyage");
    expect(config.posthogToken).toBe("");
    expect(config.posthogHost).toBe("");
  });

  it("defaults to an OpenAI model id without a provider prefix and to Voyage rerank-3", () => {
    expect(DEFAULT_MODEL).toBe("gpt-6-luna");
    expect(DEFAULT_RERANKING_MODEL).toBe("rerank-3");
  });
});

describe("missingSettings", () => {
  it("names only the required variables that are unset", () => {
    expect(missingSettings({})).toEqual([
      "OPENAI_API_KEY",
      "MEILISEARCH_URL",
      "MEILISEARCH_SEARCH_KEY",
      "VOYAGE_API_KEY",
    ]);
    expect(
      missingSettings({
        OPENAI_API_KEY: "openai",
        MEILISEARCH_URL: "http://meili.test",
        MEILISEARCH_SEARCH_KEY: "key",
        VOYAGE_API_KEY: "voyage",
      }),
    ).toEqual([]);
  });
});
