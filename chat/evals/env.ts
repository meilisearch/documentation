import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const LINE = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/;

function parseDoubleQuoted(raw: string): string {
  let result = "";
  for (let index = 1; index < raw.length; index += 1) {
    const char = raw[index];
    if (char === "\\" && index + 1 < raw.length) {
      const next = raw[index + 1];
      index += 1;
      if (next === "n") result += "\n";
      else if (next === "r") result += "\r";
      else if (next === "t") result += "\t";
      else result += next;
      continue;
    }
    if (char === '"') return result;
    result += char;
  }
  return result;
}

function parseValue(raw: string): string {
  if (raw.startsWith('"')) return parseDoubleQuoted(raw);
  if (raw.startsWith("'")) {
    const end = raw.indexOf("'", 1);
    return end >= 0 ? raw.slice(1, end) : raw.slice(1);
  }
  return raw.replace(/\s+#.*$/, "").trim();
}

function readEnvFile(path: string): Record<string, string> {
  if (!existsSync(path)) return {};
  const values: Record<string, string> = {};
  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const match = trimmed.match(LINE);
    if (!match) continue;
    values[match[1]] = parseValue(match[2] ?? "");
  }
  return values;
}

/**
 * `.env`, then `.env.evals` on top of the shell.
 * The ingestion admin key is used when the chat search key is unset, so one `.env` can run both.
 */
export function evalEnv(cwd = process.cwd(), shell: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const dotEnv = readEnvFile(join(cwd, ".env"));
  const dotEnvEvals = readEnvFile(join(cwd, ".env.evals"));
  const env: NodeJS.ProcessEnv = { ...shell, ...dotEnv, ...dotEnvEvals };
  if (!env.MEILISEARCH_SEARCH_KEY && env.MEILISEARCH_ADMIN_KEY) env.MEILISEARCH_SEARCH_KEY = env.MEILISEARCH_ADMIN_KEY;
  return env;
}
