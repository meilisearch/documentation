import { memo, type ComponentProps } from "react";
import { Streamdown } from "streamdown";
import type { ChatMessage } from "../../shared/source";
import { code } from "../lib/highlight";
import { linkTarget, localizeHref } from "../lib/links";
import {
  apiRouteLabel,
  expandedPageLabel,
  isApiRoutePart,
  isExpandPart,
  isReleasesPart,
  isSearchPart,
  searchQuery,
} from "../lib/parts";
import { DocumentIcon, SearchIcon } from "./icons";
import { Sources } from "./Sources";

type ToolIcon = "search" | "document";
type ToolItem = { key: number; state: string; label: string; icon: ToolIcon };

function ToolCalls({ items }: { items: ToolItem[] }) {
  const pending = items.find((item) => item.state !== "output-available" && item.state !== "output-error");
  const summary = pending
    ? `${pending.label}…`
    : `${items.length} ${items.length === 1 ? "step" : "steps"}`;

  return (
    <details className="group text-sm text-black/60 dark:text-white/60">
      <summary className="inline-flex cursor-pointer list-none items-center gap-1.5 select-none hover:text-black/80 dark:hover:text-white/80">
        <span className="inline-block transition-transform group-open:rotate-90">›</span>
        <span className={pending ? "animate-pulse" : ""}>{summary}</span>
      </summary>
      <ul className="mt-2 flex flex-col gap-1.5 pl-4">
        {items.map((item) => {
          const failed = item.state === "output-error";
          const running = item.state !== "output-available" && !failed;
          return (
            <li key={item.key} className="flex items-center gap-2 text-black/55 dark:text-white/55">
              <span className={failed ? "text-red-500" : running ? "animate-pulse" : ""}>
                {item.icon === "search" ? <SearchIcon /> : <DocumentIcon />}
              </span>
              <span className="truncate">{item.label}</span>
            </li>
          );
        })}
      </ul>
    </details>
  );
}

function Link({ href, children }: ComponentProps<"a">) {
  const page = window.location.href;
  const local = href ? localizeHref(href, page) : href;
  return (
    <a href={local} {...(local ? linkTarget(local, page) : {})}>
      {children}
    </a>
  );
}

const components = { a: Link };

type Part = ChatMessage["parts"][number];

function toolStatus(part: Part): { state: string; label: string; icon: ToolIcon } | null {
  if (isSearchPart(part)) {
    const q = searchQuery(part);
    if (part.state === "output-error") return { state: part.state, label: "Search failed", icon: "search" };
    const verb = part.state === "output-available" ? "Searched" : "Searching";
    return { state: part.state, label: q ? `${verb} “${q}”` : `${verb} docs`, icon: "search" };
  }

  if (isExpandPart(part)) {
    const page = expandedPageLabel(part);
    if (part.state === "output-error") return { state: part.state, label: "Could not read page", icon: "document" };
    const verb = part.state === "output-available" ? "Read" : "Reading";
    return { state: part.state, label: page ? `${verb} ${page}` : `${verb} page`, icon: "document" };
  }

  if (isApiRoutePart(part)) {
    const route = apiRouteLabel(part);
    if (part.state === "output-error") return { state: part.state, label: "Could not read page", icon: "document" };
    const verb = part.state === "output-available" ? "Read" : "Reading";
    return { state: part.state, label: route ? `${verb} ${route}` : `${verb} API reference`, icon: "document" };
  }

  if (isReleasesPart(part)) {
    if (part.state === "output-error") return { state: part.state, label: "Could not read releases", icon: "document" };
    const verb = part.state === "output-available" ? "Read" : "Reading";
    return { state: part.state, label: `${verb} releases`, icon: "document" };
  }

  return null;
}

type ReplyBlock =
  | { kind: "text"; key: number; text: string; animate: boolean }
  | { kind: "tools"; key: number; items: ToolItem[] };

/** Consecutive tool lines stay one block. Blank text does not open a gap. */
function replyBlocks(parts: ChatMessage["parts"], streaming: boolean): ReplyBlock[] {
  const blocks: ReplyBlock[] = [];
  const lastIndex = parts.length - 1;

  parts.forEach((part, index) => {
    if (part.type === "text") {
      if (!part.text.trim()) return;
      blocks.push({ kind: "text", key: index, text: part.text, animate: streaming && index === lastIndex });
      return;
    }

    const status = toolStatus(part);
    if (!status) return;
    const item = { key: index, ...status };
    const last = blocks[blocks.length - 1];
    if (last?.kind === "tools") last.items.push(item);
    else blocks.push({ kind: "tools", key: index, items: [item] });
  });

  return blocks;
}

export const Message = memo(function Message({ message, streaming }: { message: ChatMessage; streaming: boolean }) {
  if (message.role === "user") {
    const text = message.parts.map((part) => (part.type === "text" ? part.text : "")).join("");
    return (
      <div className="flex justify-end">
        <div className="max-w-[85%] rounded-2xl rounded-br-md bg-brand px-3.5 py-2 text-base whitespace-pre-wrap text-white">
          {text}
        </div>
      </div>
    );
  }

  const sources = message.metadata?.sources ?? [];

  return (
    <div className="flex flex-col gap-5">
      {replyBlocks(message.parts, streaming).map((block) =>
        block.kind === "tools" ? (
          <ToolCalls key={block.key} items={block.items} />
        ) : (
          <div key={block.key} className="meili-prose">
            <Streamdown
              components={components}
              isAnimating={block.animate}
              linkSafety={{ enabled: false }}
              lineNumbers={false}
              codeBlockMaxHeight={Infinity}
              controls={{ code: { download: false }, table: false, mermaid: false, image: false }}
              plugins={{ code }}
              shikiTheme={["github-light-default", "dark-plus"]}
            >
              {block.text}
            </Streamdown>
          </div>
        ),
      )}
      {sources.length > 0 && <Sources sources={sources} />}
    </div>
  );
});
