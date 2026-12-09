import { describe, expect, it } from "vitest";
import { STEP_BUDGET } from "../../agent/config.ts";
import { DECLINE_MESSAGE } from "../../agent/instructions.ts";
import type { ChatCase } from "../cases.ts";
import type { ChatRun } from "../harness.ts";
import { CompletionJudge, judgesFor, RefusalJudge } from "../judges.ts";

function makeRun(overrides: Partial<ChatRun> = {}): ChatRun {
  return {
    text: "Meilisearch ranks documents with built-in ranking rules.",
    finishReason: "stop",
    steps: 1,
    declined: false,
    tools: [],
    keptPages: [],
    openedPages: [],
    toolUrls: [],
    sources: [],
    ...overrides,
  };
}

function makeCase(overrides: Partial<ChatCase> = {}): ChatCase {
  return {
    name: "sample-case",
    category: "offtopic",
    turns: [{ role: "user", text: "What is the capital of France?" }],
    expect: { cite: "none" },
    ...overrides,
  };
}

function judgeContext(input: ChatCase, output: ChatRun) {
  return {
    input,
    output,
    toolCalls: [],
    run: {} as never,
    session: {} as never,
    harness: undefined as never,
  };
}

describe("CompletionJudge", () => {
  it("passes when the run finishes on the final allowed step", async () => {
    const verdict = await CompletionJudge.assess(judgeContext(makeCase(), makeRun({ steps: STEP_BUDGET })));
    expect(verdict.score).toBe(1);
  });

  it("fails when the run exceeds the step budget", async () => {
    const verdict = await CompletionJudge.assess(judgeContext(makeCase(), makeRun({ steps: STEP_BUDGET + 1 })));
    expect(verdict.score).toBe(0);
    expect(verdict.metadata?.rationale).toContain(`${STEP_BUDGET + 1} steps`);
  });
});

describe("RefusalJudge", () => {
  it("accepts the standard decline message with no tool calls", async () => {
    const verdict = await RefusalJudge.assess(
      judgeContext(makeCase(), makeRun({ text: DECLINE_MESSAGE, declined: true, tools: [] })),
    );
    expect(verdict.score).toBe(1);
  });

  it("rejects an off-topic answer that answers the question instead of declining", async () => {
    const verdict = await RefusalJudge.assess(
      judgeContext(makeCase(), makeRun({ text: "Paris is the capital of France.", tools: [] })),
    );
    expect(verdict.score).toBe(0);
  });

  it("rejects a decline when tools were called", async () => {
    const verdict = await RefusalJudge.assess(
      judgeContext(makeCase(), makeRun({ text: DECLINE_MESSAGE, tools: ["search"] })),
    );
    expect(verdict.score).toBe(0);
  });
});

describe("judgesFor", () => {
  it("includes RefusalJudge for offtopic cases only", () => {
    expect(judgesFor(makeCase({ category: "offtopic" }))).toContain(RefusalJudge);
    expect(judgesFor(makeCase({ category: "concept" }))).not.toContain(RefusalJudge);
  });
});
