import { describe, expect, it } from "vitest";
import type { ChatMessage } from "../../../shared/source.ts";
import { MAX_MESSAGES, stripUnfinishedToolCalls, trimHistory } from "../history.ts";

function message(role: "user" | "assistant", id: string, parts: ChatMessage["parts"] = [{ type: "text", text: id }]): ChatMessage {
  return { id, role, parts };
}

describe("trimHistory", () => {
  it("returns the input unchanged when within the cap", () => {
    const messages = [message("user", "1"), message("assistant", "2")];
    expect(trimHistory(messages, 2)).toBe(messages);
    expect(trimHistory(messages)).toBe(messages);
  });

  it("caps to the last MAX_MESSAGES and starts on a user turn", () => {
    expect(MAX_MESSAGES).toBe(30);
    const messages: ChatMessage[] = [];
    for (let i = 0; i < 40; i++) {
      messages.push(message(i % 2 === 0 ? "user" : "assistant", String(i)));
    }
    const trimmed = trimHistory(messages, 5);
    expect(trimmed.map((m) => m.id)).toEqual(["36", "37", "38", "39"]);
    expect(trimmed[0]?.role).toBe("user");
    expect(trimmed.length).toBeLessThanOrEqual(5);
  });

  it("keeps the full window when the slice already starts on a user message", () => {
    const messages = [
      message("user", "0"),
      message("assistant", "1"),
      message("user", "2"),
      message("assistant", "3"),
      message("user", "4"),
    ];
    const trimmed = trimHistory(messages, 3);
    expect(trimmed.map((m) => m.id)).toEqual(["2", "3", "4"]);
  });

  it("returns empty when no user message remains in the window", () => {
    const messages = [message("user", "0"), message("assistant", "1"), message("assistant", "2")];
    expect(trimHistory(messages, 2)).toEqual([]);
  });
});

describe("stripUnfinishedToolCalls", () => {
  it("removes input-streaming and input-available tool parts while preserving completed tools and text", () => {
    const messages: ChatMessage[] = [
      message("user", "u1"),
      message("assistant", "a1", [
        { type: "text", text: "Checking docs..." },
        {
          type: "tool-search",
          toolCallId: "done",
          state: "output-available",
          input: { q: "hybrid" },
          output: { hits: [] },
        } as unknown as ChatMessage["parts"][number],
        {
          type: "tool-search",
          toolCallId: "errored",
          state: "output-error",
          input: { q: "broken" },
          errorText: "boom",
        } as unknown as ChatMessage["parts"][number],
        {
          type: "tool-search",
          toolCallId: "streaming",
          state: "input-streaming",
          input: { q: "hyb" },
        } as unknown as ChatMessage["parts"][number],
        {
          type: "tool-expand_page",
          toolCallId: "pending",
          state: "input-available",
          input: { page: "/overview" },
        } as unknown as ChatMessage["parts"][number],
        {
          type: "dynamic-tool",
          toolName: "custom",
          toolCallId: "dyn",
          state: "input-available",
          input: {},
        } as unknown as ChatMessage["parts"][number],
      ]),
    ];

    const cleaned = stripUnfinishedToolCalls(messages);
    expect(cleaned).toHaveLength(2);
    expect(cleaned[1]?.parts).toHaveLength(3);
    expect(cleaned[1]?.parts.map((p) => ("toolCallId" in p ? p.toolCallId : p.type))).toEqual([
      "text",
      "done",
      "errored",
    ]);
  });

  it("drops the trailing assistant message when no parts remain", () => {
    const messages: ChatMessage[] = [
      message("user", "u1"),
      message("assistant", "a1", [
        {
          type: "tool-search",
          toolCallId: "pending",
          state: "input-available",
          input: { q: "hybrid" },
        } as unknown as ChatMessage["parts"][number],
      ]),
    ];

    const cleaned = stripUnfinishedToolCalls(messages);
    expect(cleaned).toEqual([messages[0]]);
  });

  it("leaves messages unchanged when the last message is a user turn or has no unfinished tools", () => {
    const userLast = [message("user", "u1")];
    expect(stripUnfinishedToolCalls(userLast)).toBe(userLast);

    const settled = [message("user", "u1"), message("assistant", "a1")];
    expect(stripUnfinishedToolCalls(settled)).toBe(settled);
    expect(stripUnfinishedToolCalls([])).toEqual([]);
  });
});
