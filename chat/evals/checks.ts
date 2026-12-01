import { languageName, normalizeLanguage } from "../shared/samples.js";
import { pageKey } from "../shared/source.js";

/** Top-level documentation sections. Other site paths, including `/assets`, are not pages. */
const DOCS_SECTION = /^(?:getting_started|capabilities|reference|resources|changelog)(?:\/|$)/;
const TRAILING_PUNCTUATION = /[.,;:!?]+$/;
const DOCS_LINK = /\]\(\s*<?([^)\s>]+)>?|(https?:\/\/[^\s)<>"'\]]+)/g;
const URL_FIELDS = new Set(["url", "page", "href"]);

/** Page key for a docs link, or null when `target` is not a documentation page. */
function docsPageKey(target: string): string | null {
  const cleaned = target.replace(TRAILING_PUNCTUATION, "");
  if (!cleaned) return null;

  if (/^https?:\/\//i.test(cleaned)) {
    let url: URL;
    try {
      url = new URL(cleaned);
    } catch {
      return null;
    }
    const docsHost = url.hostname === "meilisearch.com" || url.hostname === "www.meilisearch.com";
    const docsPath = url.pathname === "/docs" || url.pathname.startsWith("/docs/");
    if (!docsHost || !docsPath) return null;
    const key = pageKey(cleaned);
    return key === "/" ? null : key;
  }

  const key = pageKey(cleaned);
  if (key === "/" || (!isDocsMount(cleaned) && !DOCS_SECTION.test(key))) return null;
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
  for (const match of text.matchAll(DOCS_LINK)) {
    const raw = match[1] ?? match[2];
    if (!raw) continue;
    const key = docsPageKey(raw);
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

/** Fence languages that are not the reader's language, unless the HTTP fallback note is present. */
export function sampleLanguageViolations(text: string, codeLanguage: string | null | undefined): string[] {
  if (!codeLanguage?.trim()) return [];
  const expected = normalizeLanguage(codeLanguage);
  if (text.includes(`No ${languageName(expected)} sample`)) return [];
  const labels = [...text.matchAll(FENCE_LABEL)].map((match) => match[1] ?? "");
  if (labels.length === 0 || labels.some((label) => normalizeLanguage(label) === expected)) return [];
  return [`sample language ${labels.map((label) => normalizeLanguage(label)).join(", ")}`];
}
