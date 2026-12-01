import { mkdtempSync } from "node:fs";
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
});
