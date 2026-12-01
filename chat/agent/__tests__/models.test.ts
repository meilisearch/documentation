import { generateText } from "ai";
import { afterEach, describe, expect, it, vi } from "vitest";
import { openAIModel } from "../models.ts";

afterEach(() => {
  vi.unstubAllGlobals();
});

async function requestBody(effort: "low" | "medium"): Promise<Record<string, unknown>> {
  const bodies: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      bodies.push(String(init?.body));
      return new Response(JSON.stringify({ error: { message: "stop", type: "invalid_request_error" } }), {
        status: 400,
        headers: { "content-type": "application/json" },
      });
    }),
  );
  await expect(generateText({ model: openAIModel("openai-key", "gpt-6-luna", effort), prompt: "hi" })).rejects.toThrow();
  expect(bodies).toHaveLength(1);
  return JSON.parse(bodies[0]!) as Record<string, unknown>;
}

describe("openAIModel", () => {
  it("sends the bare model id with the reasoning effort it was built with", async () => {
    const body = await requestBody("medium");
    expect(body.model).toBe("gpt-6-luna");
    expect(body.reasoning).toMatchObject({ effort: "medium" });
    expect((await requestBody("low")).reasoning).toMatchObject({ effort: "low" });
  });

  it("stores nothing at OpenAI and asks for reasoning back encrypted", async () => {
    const body = await requestBody("low");
    expect(body.store).toBe(false);
    expect(body.include).toEqual(["reasoning.encrypted_content"]);
  });
});
