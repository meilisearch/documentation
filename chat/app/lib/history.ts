import type { UIMessage } from "ai";

/** Matches the server-side `MAX_MESSAGES` limit in `chat/agent/config.ts`. */
export const MAX_MESSAGES = 30;

const UNFINISHED_TOOL_STATES = new Set(["input-streaming", "input-available"]);

/**
 * Caps outbound conversation history to `max` messages, advancing past any
 * leading non-user turns so the request always begins on a user message.
 */
export function trimHistory<T extends { role: string }>(messages: T[], max = MAX_MESSAGES): T[] {
  if (max <= 0) return [];
  if (messages.length <= max) return messages;
  const recent = messages.slice(-max);
  const firstUser = recent.findIndex((message) => message.role === "user");
  return firstUser === -1 ? [] : recent.slice(firstUser);
}

function isUnfinishedToolPart(part: UIMessage["parts"][number]): boolean {
  const isTool = part.type === "dynamic-tool" || part.type.startsWith("tool-");
  if (!isTool) return false;
  const state = (part as { state?: unknown }).state;
  return typeof state === "string" && UNFINISHED_TOOL_STATES.has(state);
}

/**
 * Removes unfinished tool calls from the trailing assistant message after a
 * user stops streaming, dropping that message if no parts remain.
 */
export function stripUnfinishedToolCalls<T extends UIMessage>(messages: T[]): T[] {
  if (messages.length === 0) return messages;
  const last = messages[messages.length - 1]!;
  if (last.role !== "assistant") return messages;
  const parts = last.parts.filter((part) => !isUnfinishedToolPart(part));
  if (parts.length === last.parts.length) return messages;
  if (parts.length === 0) return messages.slice(0, -1);
  return [...messages.slice(0, -1), { ...last, parts }];
}
