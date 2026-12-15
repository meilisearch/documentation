import { PostHogSpanProcessor, type PostHogSpanProcessorOptions } from "@posthog/ai/otel";
import { simulateReadableStream, type UIMessage } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createChatResponse } from "../agent.ts";
import { DECLINE_MESSAGE } from "../instructions.ts";
import { startTelemetry } from "../telemetry.ts";
import { fakeContext, testConfig } from "./fakes.ts";

type InnerProcessor = NonNullable<PostHogSpanProcessorOptions["_spanProcessor"]>;
type ReadableSpan = Parameters<InnerProcessor["onEnd"]>[0];

const ended: ReadableSpan[] = [];
let flushCount = 0;

const memoryProcessor: InnerProcessor = {
  onStart() {},
  onEnd(span) {
    ended.push(span);
  },
  async forceFlush() {
    flushCount++;
  },
  async shutdown() {},
};

const usage = {
  inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 5, text: 5, reasoning: undefined },
};

function router(decision: { handled: boolean }) {
  return new MockLanguageModelV4({
    doGenerate: async () => ({
      content: [{ type: "text", text: JSON.stringify(decision) }],
      finishReason: { unified: "stop", raw: undefined },
      usage,
      warnings: [],
    }),
  });
}

function answering(answer: string) {
  return new MockLanguageModelV4({
    doStream: async () => ({
      stream: simulateReadableStream({
        chunks: [
          { type: "text-start", id: "text-1" },
          { type: "text-delta", id: "text-1", delta: answer },
          { type: "text-end", id: "text-1" },
          { type: "finish", finishReason: { unified: "stop", raw: undefined }, usage },
        ],
        initialDelayInMs: null,
        chunkDelayInMs: null,
      }),
    }),
  });
}

const question: UIMessage = { id: "1", role: "user", parts: [{ type: "text", text: "How do I create an index?" }] };
const headers = { "Access-Control-Allow-Origin": "https://docs.example.com" };
const now = new Date(Date.UTC(2024, 0, 2));

beforeAll(() => {
  const processor = new PostHogSpanProcessor({
    projectToken: "phc_test",
    host: "https://eu.i.posthog.com",
    _spanProcessor: memoryProcessor,
  });
  startTelemetry(testConfig, processor);
});

beforeEach(() => {
  ended.length = 0;
  flushCount = 0;
});

describe("PostHog AI telemetry", () => {
  it("exports the root docs-chat span with input/output state, identity, and functionId child span names", async () => {
    const ctx = fakeContext({
      identity: {
        distinctId: "visitor-1",
        conversationId: "conv-1",
        webSessionId: "web-1",
        trigger: "submit-message",
      },
    });

    const response = await createChatResponse(ctx, [question], now, headers, {
      main: answering("Use the create index endpoint."),
      router: router({ handled: true }),
    });
    await response.text();

    await vi.waitFor(() => {
      expect(flushCount).toBe(1);
    });

    const rootSpan = ended.find((span) => span.name === "docs-chat");
    expect(rootSpan).toBeDefined();
    expect(rootSpan?.attributes).toMatchObject({
      "gen_ai.agent.name": "docs-chat",
      "posthog.distinct_id": "visitor-1",
      $ai_session_id: "conv-1",
      $session_id: "web-1",
      chat_trigger: "submit-message",
      code_language: "JS",
      router_handled: true,
      $ai_input_state: JSON.stringify([{ role: "user", content: "How do I create an index?" }]),
      $ai_output_state: JSON.stringify([{ role: "assistant", content: "Use the create index endpoint." }]),
    });
    expect(rootSpan?.attributes["gen_ai.operation.name"]).toBeUndefined();

    const names = ended.map((span) => span.name);
    expect(names).toContain("invoke_agent docs-chat-router");
    expect(names).toContain("invoke_agent docs-chat-answer");

    // Root span ends after child spans so forceFlush captures the entire trace.
    expect(names[names.length - 1]).toBe("docs-chat");
  });

  it("exports the root docs-chat span with refusal output when the router declines", async () => {
    const response = await createChatResponse(fakeContext(), [question], now, headers, {
      main: answering("unused"),
      router: router({ handled: false }),
    });
    await response.text();

    await vi.waitFor(() => {
      expect(flushCount).toBe(1);
    });

    const rootSpan = ended.find((span) => span.name === "docs-chat");
    expect(rootSpan).toBeDefined();
    expect(rootSpan?.attributes).toMatchObject({
      "gen_ai.agent.name": "docs-chat",
      router_handled: false,
      $ai_input_state: JSON.stringify([{ role: "user", content: "How do I create an index?" }]),
      $ai_output_state: JSON.stringify([{ role: "assistant", content: DECLINE_MESSAGE }]),
    });
    expect(ended.map((span) => span.name)).toContain("invoke_agent docs-chat-router");
    expect(ended.map((span) => span.name)).not.toContain("invoke_agent docs-chat-answer");
  });
});
