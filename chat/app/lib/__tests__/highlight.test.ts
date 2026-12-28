import { describe, expect, it } from "vitest";
import { code } from "../highlight.ts";

describe("code", () => {
  it("supports typescript and the js alias", () => {
    expect(code.supportsLanguage("typescript")).toBe(true);
    expect(code.supportsLanguage("js")).toBe(true);
    expect(code.supportsLanguage("brainfuck")).toBe(false);
    expect(code.getSupportedLanguages()).toContain("typescript");
    expect(code.getSupportedLanguages()).toContain("js");
  });

  it("highlights a typescript snippet and falls back to plaintext for unknown or empty languages", () => {
    const themes = code.getThemes();
    const highlighted = code.highlight({
      code: "const answer: number = 1;",
      language: "typescript",
      themes,
    });

    expect(highlighted).not.toBeNull();
    expect(highlighted?.tokens.length).toBeGreaterThan(0);

    for (const [language, source] of [
      ["brainfuck", "+++[>++<-]>."],
      ["", "PATCH /indexes/products/settings/embedders\n{}"],
    ]) {
      const fallback = code.highlight({ code: source, language, themes });
      expect(fallback).not.toBeNull();
      const text = fallback?.tokens.map((line) => line.map((token) => token.content).join("")).join("\n");
      expect(text).toBe(source);
    }
  }, 30_000);
});
