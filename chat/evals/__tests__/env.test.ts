import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { evalEnv } from "../env.ts";

describe("evalEnv", () => {
  it("uses the ingestion admin key when the search key is unset", () => {
    const cwd = mkdtempSync(join(tmpdir(), "chat-eval-"));
    const env = evalEnv(cwd, { MEILISEARCH_ADMIN_KEY: "admin-key" });
    expect(env.MEILISEARCH_SEARCH_KEY).toBe("admin-key");
  });

  it("keeps an explicit search key", () => {
    const cwd = mkdtempSync(join(tmpdir(), "chat-eval-"));
    const env = evalEnv(cwd, { MEILISEARCH_SEARCH_KEY: "search-key", MEILISEARCH_ADMIN_KEY: "admin-key" });
    expect(env.MEILISEARCH_SEARCH_KEY).toBe("search-key");
  });

  it("lets .env override shell values and .env.evals override both", () => {
    const cwd = mkdtempSync(join(tmpdir(), "chat-eval-"));
    writeFileSync(
      join(cwd, ".env"),
      [
        "# base config",
        'MEILISEARCH_URL="http://from-dotenv:7700"',
        "export MEILISEARCH_ADMIN_KEY='dotenv-admin-key'",
        "OPENAI_API_KEY=from-dotenv # inline comment",
      ].join("\n"),
    );
    writeFileSync(join(cwd, ".env.evals"), "MEILISEARCH_URL=http://from-evals:7700\n");

    const env = evalEnv(cwd, {
      MEILISEARCH_URL: "http://from-shell:7700",
      SHELL_ONLY: "keep-me",
    });

    expect(env.MEILISEARCH_URL).toBe("http://from-evals:7700");
    expect(env.MEILISEARCH_ADMIN_KEY).toBe("dotenv-admin-key");
    expect(env.MEILISEARCH_SEARCH_KEY).toBe("dotenv-admin-key");
    expect(env.OPENAI_API_KEY).toBe("from-dotenv");
    expect(env.SHELL_ONLY).toBe("keep-me");
  });
});
