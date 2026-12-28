import type { UIMessage } from "ai";

export type Source = { title: string; href: string; breadcrumb?: string };

export type Feedback = "up" | "down";

/** Assistant message metadata. `traceId` is the PostHog `$ai_trace_id` of that answer. */
export type ChatMetadata = { sources?: Source[]; traceId?: string; feedback?: Feedback };

/** Assistant message whose sources are the pages the answer actually cited. */
export type ChatMessage = UIMessage<ChatMetadata>;

const DOCS_MOUNT = /^\/docs(?=\/|$)/;
const LINK_TARGET = /\]\(\s*<?([^)\s>]+)>?|(https?:\/\/[^\s)<>"'\]]+)/g;
const TRAILING_PUNCTUATION = /[.,;:!?]+$/;
const MARKDOWN_ESCAPE = /\\([!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~])/g;

/** Link destinations and bare HTTP URLs in markdown, unescaped and without trailing punctuation. */
export function linkTargets(text: string): string[] {
  const targets: string[] = [];
  for (const match of text.matchAll(LINK_TARGET)) {
    const raw = match[1] ?? match[2];
    if (!raw) continue;
    const cleaned = raw.replace(MARKDOWN_ESCAPE, "$1").replace(TRAILING_PUNCTUATION, "");
    if (cleaned) targets.push(cleaned);
  }
  return targets;
}

/** Docs-relative path plus anchor. One place, so the API cannot drift from the pages it cites. */
export function pageHref(page: string, anchor?: string | null): string {
  const path = page.replace(/^\/+|\/+$/g, "");
  return `/${path}${anchor ? `#${anchor}` : ""}`;
}

/**
 * Page identity across hosts and mounts. Production stores pages under `/docs`;
 * previews and local docs serve them at the root. A model may cite either form.
 */
export function pageKey(value: string): string {
  let pathname = value;
  try {
    pathname = new URL(value, "https://docs.local").pathname;
  } catch {
    pathname = value.split(/[?#]/)[0] ?? value;
  }
  const relative = pathname.replace(DOCS_MOUNT, "").replace(/^\/+|\/+$/g, "");
  return relative || "/";
}
