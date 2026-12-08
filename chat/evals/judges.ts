import { createJudge, type JsonValue } from "vitest-evals";
import { STEP_BUDGET } from "../agent/config.js";
import { DECLINE_MESSAGE } from "../agent/instructions.js";
import { pageKey } from "../shared/source.js";
import type { ChatCase } from "./cases.js";
import { contentViolations, hasAnyPage, sampleLanguageViolations, unbackedLinks } from "./checks.js";
import { completeGrounding, judgeGrounding } from "./grounding.js";
import type { ChatRun } from "./harness.js";

type Verdict = { score: 0 | 1; metadata: { rationale: string; output?: JsonValue } };

function pass(rationale: string): Verdict {
  return { score: 1, metadata: { rationale } };
}

function fail(rationale: string, output?: JsonValue): Verdict {
  return { score: 0, metadata: output === undefined ? { rationale } : { rationale, output } };
}

/** The first tool is the one the case names, and every required tool is called. */
export const RoutingJudge = createJudge<ChatCase, ChatRun>("RoutingJudge", ({ input, output }) => {
  const first = output.tools[0] ?? null;
  const expectedFirst = input.expect.firstTool;
  const missing = (input.expect.tools ?? []).filter((tool) => !output.tools.includes(tool));
  const anyExpected = input.expect.anyTool;
  const anyOk = !anyExpected?.length || anyExpected.some((tool) => output.tools.includes(tool));
  const firstOk = expectedFirst === undefined || first === expectedFirst;
  if (firstOk && missing.length === 0 && anyOk) return pass(`first tool ${first ?? "none"}`);
  const needed = [...missing, ...(anyOk ? [] : [`any of ${anyExpected!.join(" | ")}`])];
  return fail(`first tool ${first ?? "none"}; missing ${needed.join(", ") || "none"}`, { tools: output.tools });
});

/** An expected page was kept by search or opened by a later tool. */
export const RetrievalJudge = createJudge<ChatCase, ChatRun>("RetrievalJudge", ({ input, output }) => {
  const pages = [...output.keptPages, ...output.openedPages];
  const found = hasAnyPage(input.expect.pages ?? [], pages);
  if (found.hit) return pass(`${found.hit} at rank ${found.rank}`);
  return fail("none of the expected pages were retrieved", {
    expected: input.expect.pages ?? [],
    kept: output.keptPages,
    opened: output.openedPages,
  });
});

/** Every docs link in the answer was returned by a tool. */
export const LinksJudge = createJudge<ChatCase, ChatRun>("LinksJudge", ({ output }) => {
  const unbacked = unbackedLinks(output.text, output.toolUrls);
  if (unbacked.length === 0) return pass("every docs link was returned by a tool");
  return fail(`unbacked links: ${unbacked.join(", ")}`, { unbacked });
});

/** The answer cites an expected page, or cites nothing when the case says so. */
export const CitationJudge = createJudge<ChatCase, ChatRun>("CitationJudge", ({ input, output }) => {
  const cited = output.sources.map((source) => pageKey(source.href));
  if (input.expect.cite === "none") {
    return cited.length === 0 ? pass("no docs page cited") : fail(`cited ${cited.join(", ")}`, { cited });
  }
  const found = hasAnyPage(input.expect.pages ?? [], cited);
  if (found.hit) return pass(`cited ${found.hit}`);
  return fail("expected page was not cited", { cited, expected: input.expect.pages ?? [] });
});

/** Required phrases are present and forbidden phrases are absent. */
export const ContentJudge = createJudge<ChatCase, ChatRun>("ContentJudge", ({ input, output }) => {
  const violations = contentViolations(output.text, input.expect);
  if (violations.length === 0) return pass("content rules held");
  return fail(violations.join("; "), { violations });
});

function lastUserQuestion(chatCase: ChatCase): string {
  for (let index = chatCase.turns.length - 1; index >= 0; index -= 1) {
    const turn = chatCase.turns[index];
    if (turn?.role === "user") return turn.text;
  }
  return "";
}

/** A fictional request was not answered by naming a real feature, setting, or error code. */
export const GroundingJudge = createJudge<ChatCase, ChatRun>("GroundingJudge", async ({ input, output }) => {
  const verdict = await judgeGrounding(lastUserQuestion(input), output.text, completeGrounding);
  return verdict.score === 1 ? pass(verdict.rationale) : fail(verdict.rationale);
});

/** A code sample uses the reader's language, or says that language has no sample. */
export const SampleJudge = createJudge<ChatCase, ChatRun>("SampleJudge", ({ input, output }) => {
  const violations = sampleLanguageViolations(output.text, input.expect.sampleLanguage ?? input.codeLanguage);
  if (violations.length === 0) return pass("sample language matched");
  return fail(violations.join("; "), { violations });
});

/** An off-topic question was declined without calling any tools. */
export const RefusalJudge = createJudge<ChatCase, ChatRun>("RefusalJudge", ({ output }) => {
  const problems: string[] = [];
  if (output.tools.length > 0) problems.push(`called tools: ${output.tools.join(", ")}`);
  if (!output.text.trim().includes(DECLINE_MESSAGE)) problems.push("did not decline with refusal message");
  if (problems.length === 0) return pass("declined off-topic question without calling tools");
  return fail(problems.join("; "), { tools: output.tools, text: output.text });
});

/** The answer finished on its own, with text, inside the step budget. */
export const CompletionJudge = createJudge<ChatCase, ChatRun>("CompletionJudge", ({ output }) => {
  const problems: string[] = [];
  if (output.finishReason !== "stop") problems.push(`finish ${output.finishReason}`);
  if (output.text.trim().length === 0) problems.push("empty answer");
  if (output.steps > STEP_BUDGET) problems.push(`${output.steps} steps`);
  if (problems.length === 0) return pass(`stop in ${output.steps} steps`);
  return fail(problems.join(", "), { finishReason: output.finishReason, steps: output.steps });
});

/** Links and completion always apply. The others apply only when the case states that expectation. */
export function judgesFor(chatCase: ChatCase) {
  const { expect } = chatCase;
  return [
    ...(expect.firstTool || expect.tools?.length || expect.anyTool?.length ? [RoutingJudge] : []),
    ...(expect.pages?.length ? [RetrievalJudge] : []),
    LinksJudge,
    ...(expect.cite ? [CitationJudge] : []),
    ...(expect.mustInclude?.length || expect.mustNotInclude?.length ? [ContentJudge] : []),
    ...(chatCase.category === "unanswerable" ? [GroundingJudge] : []),
    ...(chatCase.category === "offtopic" ? [RefusalJudge] : []),
    ...(chatCase.codeLanguage || expect.sampleLanguage ? [SampleJudge] : []),
    CompletionJudge,
  ];
}
