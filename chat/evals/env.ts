import { loadEnv } from "vite";

/**
 * `.env`, then `.env.evals` on top of the shell.
 * The ingestion admin key is used when the chat search key is unset, so one `.env` can run both.
 */
export function evalEnv(cwd = process.cwd(), shell: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const fromFiles = loadEnv("evals", cwd, "");
  const env: NodeJS.ProcessEnv = { ...shell, ...fromFiles };
  if (!env.MEILISEARCH_KEY && env.MEILISEARCH_API_KEY) env.MEILISEARCH_KEY = env.MEILISEARCH_API_KEY;
  return env;
}
