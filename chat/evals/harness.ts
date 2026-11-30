import type { UIMessage } from "ai";
import { createHarness, toJsonValue, type JsonValue, type TranscriptEvent, type UsageSummary } from "vitest-evals";
import { createChatResponse } from "../agent/agent.js";
import { missingSettings, readConfig, type ChatConfig } from "../agent/config.js";
import { createAgentContext } from "../agent/state.js";
import type { ChatCase, ChatTurn } from "./cases.js";
import { collectUrls } from "./checks.js";

/** Pinned clock for cases that do not set their own. Release windows are relative to this day. */
export const EVAL_NOW = new Date("2026-11-20T00:00:00Z");

export type ChatRun = {
  text: string;
  finishReason: string;
  steps: number;
  declined: boolean;
  tools: string[];
  keptPages: string[];
  openedPages: string[];
  toolUrls: string[];
  sources: Array<{ title: string; href: string; breadcrumb: string }>;
};

type StreamChunk = {
  type?: string;
  delta?: string;
  toolCallId?: string;
  toolName?: string;
  input?: unknown;
  output?: unknown;
  errorText?: string;
  finishReason?: string;
};

function assertConfigured(): ChatConfig {
  const missing = missingSettings();
  if (missing.length > 0) throw new Error(`Chat evals are not configured: ${missing.join(", ")}`);
  const config = readConfig();
  if (!config.meiliUrl || !config.meiliKey) throw new Error("Chat evals are not configured: Meilisearch");
  return config;
}

function toUIMessages(turns: ChatTurn[]): UIMessage[] {
  return turns.map((turn, index) => ({
    id: String(index + 1),
    role: turn.role,
    parts: [{ type: "text" as const, text: turn.text }],
  }));
}

function parseChunks(body: string): StreamChunk[] {
  const chunks: StreamChunk[] = [];
  for (const line of body.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("data:")) continue;
    const payload = trimmed.slice("data:".length).trim();
    if (!payload || payload === "[DONE]") continue;
    try {
      chunks.push(JSON.parse(payload) as StreamChunk);
    } catch {
      // A non-JSON SSE field is not a message chunk.
    }
  }
  return chunks;
}

function toolArguments(input: unknown): Record<string, JsonValue> | undefined {
  const value = toJsonValue(input);
  if (value && typeof value === "object" && !Array.isArray(value)) return value;
  if (value === undefined) return undefined;
  return { value };
}

function historyEvents(turns: ChatTurn[]): TranscriptEvent[] {
  return turns.map((turn) => ({ type: "message", role: turn.role, content: turn.text }));
}

function streamEvents(chunks: StreamChunk[]): { events: TranscriptEvent[]; tools: string[]; outputs: unknown[]; text: string; finishReason: string; steps: number } {
  const events: TranscriptEvent[] = [];
  const tools: string[] = [];
  const outputs: unknown[] = [];
  const names = new Map<string, string>();
  let text = "";
  let finishReason = "";
  let steps = 0;

  for (const chunk of chunks) {
    if (chunk.type === "text-delta" && chunk.delta) text += chunk.delta;
    if (chunk.type === "finish-step") steps += 1;
    if (chunk.type === "finish" && chunk.finishReason) finishReason = chunk.finishReason;
    if (chunk.type === "error") finishReason = "error";
    if (chunk.type === "abort") finishReason = "interrupted";
    if (chunk.type === "tool-input-available" && chunk.toolCallId && chunk.toolName) {
      tools.push(chunk.toolName);
      names.set(chunk.toolCallId, chunk.toolName);
      events.push({
        type: "tool_call",
        id: chunk.toolCallId,
        name: chunk.toolName,
        arguments: toolArguments(chunk.input),
      });
    }
    if (chunk.type === "tool-output-available" && chunk.toolCallId) {
      outputs.push(chunk.output);
      events.push({
        type: "tool_result",
        toolCallId: chunk.toolCallId,
        name: names.get(chunk.toolCallId),
        content: toJsonValue(chunk.output) ?? null,
      });
    }
    if ((chunk.type === "tool-output-error" || chunk.type === "tool-input-error") && chunk.toolCallId) {
      events.push({
        type: "tool_result",
        toolCallId: chunk.toolCallId,
        name: chunk.toolName ?? names.get(chunk.toolCallId),
        error: { message: chunk.errorText ?? "Tool failed" },
      });
    }
  }

  return { events, tools, outputs, text, finishReason, steps };
}

export const chatHarness = createHarness<ChatCase, ChatRun>({
  name: "docs-chat",
  run: async ({ input }) => {
    const config = assertConfigured();
    const ctx = createAgentContext(config, { codeLanguage: input.codeLanguage ?? "JS" }, performance.now());
    const started = performance.now();
    const response = await createChatResponse(ctx, toUIMessages(input.turns), input.now ?? EVAL_NOW, {});
    if (!response.ok) {
      const detail = await response.text();
      throw new Error(`Chat response ${response.status}: ${detail.slice(0, 300)}`);
    }
    const parsed = streamEvents(parseChunks(await response.text()));
    const text = parsed.text || ctx.answer.text;
    const finishReason = parsed.finishReason || (text ? "stop" : "error");
    const output: ChatRun = {
      text,
      finishReason,
      steps: parsed.steps,
      declined: parsed.tools.length === 0 && text.length > 0,
      tools: parsed.tools,
      keptPages: ctx.details.searches.flatMap((search) => search.hits.map((hit) => hit.page)),
      openedPages: ctx.details.opened.flatMap((opened) => (opened.page ? [opened.page] : [])),
      toolUrls: collectUrls(parsed.outputs),
      sources: ctx.pool.cited(text).map((source) => ({
        title: source.title,
        href: source.href,
        breadcrumb: source.breadcrumb ?? "",
      })),
    };
    const usage: UsageSummary = {
      provider: "openrouter",
      model: config.model,
      toolCalls: output.tools.length,
    };
    return {
      events: [...historyEvents(input.turns), ...parsed.events, { type: "message", role: "assistant", content: text }],
      output,
      usage,
      timings: { totalMs: Math.round(performance.now() - started) },
    };
  },
});
