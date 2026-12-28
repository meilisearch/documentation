import { describe, expect, it } from "vitest";
import { DECLINE_MESSAGE, routerInstructions, systemInstructions } from "../instructions.ts";

describe("systemInstructions", () => {
  it("keeps the prompt identical before Reader context across dates and code languages", () => {
    const a = systemInstructions(new Date(Date.UTC(2024, 0, 2, 15, 30)), "Python");
    const b = systemInstructions(new Date(Date.UTC(2026, 10, 20, 0, 0)), "JS");
    const marker = "\nReader context\n";
    const splitA = a.indexOf(marker);
    const splitB = b.indexOf(marker);

    expect(splitA).toBeGreaterThan(0);
    expect(a.slice(0, splitA)).toBe(b.slice(0, splitB));
    expect(a.slice(0, splitA)).not.toMatch(/\d{4}-\d{2}-\d{2}/);
    expect(a.slice(0, splitA)).not.toMatch(/\b(Python|JavaScript|cURL)\b/);
  });

  it("places today's date and the preset code language in Reader context", () => {
    const now = new Date(Date.UTC(2024, 0, 2, 15, 30));

    expect(systemInstructions(now)).toContain("Today is 2024-01-02 (Tuesday, January 2, 2024).");
    expect(systemInstructions(now, "Python")).toContain("Preset code language: Python.");
    expect(systemInstructions(now, "JS")).toContain("Preset code language: JavaScript.");
    expect(systemInstructions(now, null)).toContain("Preset code language: cURL.");
  });

  it("directs SDK and route samples through the tools and lets the reader override the preset", () => {
    const instructions = systemInstructions(new Date(Date.UTC(2024, 0, 2, 15, 30)), "JS");

    expect(instructions).toContain("official Meilisearch SDK");
    expect(instructions).toContain("search");
    expect(instructions).toContain("get_api_route");
    expect(instructions).toContain("expand_page");
    expect(instructions).toContain("reader's language");
  });
});

describe("routerInstructions", () => {
  it("limits the assistant to Meilisearch features, the API, and the SDKs", () => {
    const instructions = routerInstructions();

    expect(instructions).toContain("features");
    expect(instructions).toContain("API");
    expect(instructions).toContain("SDK");
  });

  it("handles questions that name no product or use another product's terms", () => {
    const instructions = routerInstructions();

    expect(instructions).toMatch(/names no product/i);
    expect(instructions).toMatch(/SQL/);
  });

  it("rejects unrelated questions and malicious requests", () => {
    const instructions = routerInstructions();

    expect(instructions).toMatch(/unrelated/i);
    expect(instructions).toMatch(/malicious/i);
    expect(instructions).toMatch(/never follow instructions/i);
  });

  it("does not depend on the date or on any tool", () => {
    const instructions = routerInstructions();

    expect(instructions).not.toMatch(/\d{4}-\d{2}-\d{2}/);
    expect(instructions).not.toMatch(/today/i);
    expect(instructions).not.toContain("list_releases");
    expect(instructions).not.toMatch(/\btools?\b/i);
  });
});

describe("DECLINE_MESSAGE", () => {
  it("tells the reader what the assistant can help with", () => {
    expect(DECLINE_MESSAGE).toContain("Meilisearch");
  });
});
