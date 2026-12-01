import { memo, type ComponentProps } from "react";
import { Streamdown } from "streamdown";
import type { ChatMessage } from "../../shared/source";
import { code } from "../lib/highlight";
import { linkTarget, localizeHref } from "../lib/links";
import { expandedPageLabel, isExpandPart, isReleasesPart, isSearchPart, searchQuery } from "../lib/parts";
import { Sources } from "./Sources";

function ToolStatus({ state, label }: { state: string; label: string }) {
  const done = state === "output-available";
  const failed = state === "output-error";
  return (
    <div className="flex items-center gap-2 text-[12.5px] text-black/50 dark:text-white/50">
      <span className={done || failed ? "" : "animate-pulse"}>{failed ? "!" : done ? "✓" : "●"}</span>
      <span className="truncate">{label}</span>
    </div>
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

function toolStatus(part: Part): { state: string; label: string } | null {
  if (isSearchPart(part)) {
    const q = searchQuery(part);
    const verb =
      part.state === "output-error"
        ? "Search failed"
        : part.state === "output-available"
          ? "Searched the docs"
          : "Searching the docs";
    return { state: part.state, label: `${verb}${q ? `: “${q}”` : ""}` };
  }

  if (isReleasesPart(part)) {
    const verb =
      part.state === "output-error"
        ? "Could not list releases"
        : part.state === "output-available"
          ? "Listed every release"
          : "Listing releases";
    return { state: part.state, label: verb };
  }

  if (isExpandPart(part)) {
    const page = expandedPageLabel(part);
    const verb =
      part.state === "output-error"
        ? "Could not read the page"
        : part.state === "output-available"
          ? "Read the full page"
          : "Reading the full page";
    return { state: part.state, label: `${verb}${page ? `: ${page}` : ""}` };
  }

  return null;
}

type ReplyBlock =
  | { kind: "text"; key: number; text: string; animate: boolean }
  | { kind: "tools"; key: number; items: { key: number; state: string; label: string }[] };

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
        <div className="max-w-[85%] rounded-2xl rounded-br-md bg-brand px-3.5 py-2 text-[14px] whitespace-pre-wrap text-white">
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
          <div key={block.key} className="flex flex-col gap-1">
            {block.items.map((item) => (
              <ToolStatus key={item.key} state={item.state} label={item.label} />
            ))}
          </div>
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
