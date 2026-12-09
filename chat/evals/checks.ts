import { fenceLanguage, languageName, normalizeLanguage } from "../shared/samples.js";
import { linkTargets, pageKey } from "../shared/source.js";

/** Top-level documentation sections. Other site paths, including `/assets`, are not pages. */
const DOCS_SECTION = /^(?:getting_started|capabilities|reference|resources|changelog)(?:\/|$)/;
const URL_FIELDS = new Set(["url", "page", "href"]);

/** Page key for a docs link, or null when `target` is not a documentation page. */
function docsPageKey(target: string): string | null {
  if (!target) return null;

  if (/^https?:\/\//i.test(target)) {
    let url: URL;
    try {
      url = new URL(target);
    } catch {
      return null;
    }
    const docsHost = url.hostname === "meilisearch.com" || url.hostname === "www.meilisearch.com";
    const docsPath = url.pathname === "/docs" || url.pathname.startsWith("/docs/");
    if (!docsHost || !docsPath) return null;
    const key = pageKey(target);
    return key === "/" ? null : key;
  }

  const key = pageKey(target);
  if (key === "/" || (!isDocsMount(target) && !DOCS_SECTION.test(key))) return null;
  return key;
}

function isDocsMount(target: string): boolean {
  try {
    const pathname = new URL(target, "https://docs.local").pathname;
    return pathname === "/docs" || pathname.startsWith("/docs/");
  } catch {
    return false;
  }
}

/** Documentation page keys cited in assistant markdown, in order of first appearance. */
export function docsLinks(text: string): string[] {
  const keys: string[] = [];
  const seen = new Set<string>();
  for (const target of linkTargets(text)) {
    const key = docsPageKey(target);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    keys.push(key);
  }
  return keys;
}

/** Cited page keys whose page is missing from the tool URLs. */
export function unbackedLinks(text: string, toolUrls: readonly string[]): string[] {
  const backed = new Set(toolUrls.map((url) => pageKey(url)));
  return docsLinks(text).filter((key) => !backed.has(key));
}

function isPlainObject(value: object): value is Record<string, unknown> {
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/** `url`, `page`, and `href` strings from nested tool results, in walk order. */
export function collectUrls(value: unknown): string[] {
  const found: string[] = [];
  const seen = new Set<string>();
  const visited = new WeakSet<object>();

  const walk = (node: unknown): void => {
    if (typeof node !== "object" || node === null || visited.has(node)) return;
    visited.add(node);
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
      return;
    }
    if (!isPlainObject(node)) return;
    for (const [key, entry] of Object.entries(node)) {
      if (URL_FIELDS.has(key) && typeof entry === "string" && !seen.has(entry)) {
        seen.add(entry);
        found.push(entry);
      }
      walk(entry);
    }
  };

  walk(value);
  return found;
}

/** First expected page that appears in `pages`, with its 1-based rank. */
export function hasAnyPage(
  expected: readonly string[],
  pages: readonly string[],
): { hit: string | null; rank: number | null } {
  const normalized = pages.map((page) => pageKey(page));
  for (const page of expected) {
    const key = pageKey(page);
    const index = normalized.indexOf(key);
    if (index >= 0) return { hit: key, rank: index + 1 };
  }
  return { hit: null, rank: null };
}

/** A required phrase, or a group that passes when any alternative appears. */
export type IncludeTerm = string | readonly string[];

function missingInclude(haystack: string, term: IncludeTerm): string | null {
  const alternatives = typeof term === "string" ? [term] : term;
  if (alternatives.some((alternative) => haystack.includes(alternative.toLowerCase()))) return null;
  return `missing: ${alternatives.join(" | ")}`;
}

/** Case-insensitive literal substring violations of include and exclude rules. */
export function contentViolations(
  text: string,
  rules: { mustInclude?: readonly IncludeTerm[]; mustNotInclude?: readonly string[] },
): string[] {
  const haystack = text.toLowerCase();
  const violations: string[] = [];
  for (const term of rules.mustInclude ?? []) {
    const violation = missingInclude(haystack, term);
    if (violation) violations.push(violation);
  }
  for (const term of rules.mustNotInclude ?? []) {
    if (haystack.includes(term.toLowerCase())) violations.push(`forbidden: ${term}`);
  }
  return violations;
}

const FENCE_LABEL = /```([^\s`]+)/g;
const DATA_FENCE_LABELS = new Set([
  "json",
  "jsonc",
  "yaml",
  "yml",
  "text",
  "txt",
  "plaintext",
  "output",
  "diff",
  "markdown",
  "md",
  "toml",
  "xml",
  "csv",
]);

/** Fence languages that are not the reader's language, unless the cURL fallback note is present. */
export function sampleLanguageViolations(text: string, codeLanguage: string | null | undefined): string[] {
  if (!codeLanguage?.trim()) return [];
  const expected = normalizeLanguage(codeLanguage);
  if (text.includes(`No ${languageName(expected)} sample`)) return [];
  const fence = fenceLanguage(expected);
  const mismatched: string[] = [];
  const seen = new Set<string>();
  for (const match of text.matchAll(FENCE_LABEL)) {
    const normalized = normalizeLanguage(match[1] ?? "");
    if (DATA_FENCE_LABELS.has(normalized)) continue;
    if (normalized === expected || normalized === fence) continue;
    if (seen.has(normalized)) continue;
    seen.add(normalized);
    mismatched.push(normalized);
  }
  if (mismatched.length === 0) return [];
  return [`sample language ${mismatched.join(", ")}`];
}
