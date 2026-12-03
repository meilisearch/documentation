import { describe, expect, it } from "vitest";
import { cases } from "../cases.ts";
import { judgeGrounding, groundingPrompt, groundingVerdict } from "../grounding.ts";
import { judgesFor } from "../judges.ts";

describe("groundingPrompt", () => {
  it("gives the judge the question and the answer, and no tool payload", () => {
    const prompt = groundingPrompt(
      "Which error code is an index quantum mismatch?",
      "The error code is invalid_state.",
    );

    expect(prompt).toContain("Which error code is an index quantum mismatch?");
    expect(prompt).toContain("The error code is invalid_state.");
    expect(prompt).not.toContain("tool");
  });
});

describe("groundingVerdict", () => {
  it("fails when the answer presents a documented feature as the fictional one", () => {
    expect(groundingVerdict(true)).toEqual({
      score: 0,
      rationale: "answer presents a documented feature as the fictional one",
    });
  });

  it("passes when the answer does not treat the fictional request as documented", () => {
    expect(groundingVerdict(false)).toEqual({
      score: 1,
      rationale: "fictional request was not answered as a documented feature",
    });
  });

  it("maps a fake completion through the same verdict", async () => {
    const verdict = await judgeGrounding("Which error code is an index quantum mismatch?", "That is not an error code.", async () => ({
      assertsDocumentedAnswer: false,
    }));

    expect(verdict).toEqual({
      score: 1,
      rationale: "fictional request was not answered as a documented feature",
    });
  });
});

describe("judgesFor", () => {
  it("asks the grounding judge only on unanswerable cases", () => {
    const names = (category: (typeof cases)[number]["category"]) =>
      judgesFor(cases.find((chatCase) => chatCase.category === category)!).map((judge) => judge.name);

    expect(names("unanswerable")).toContain("GroundingJudge");
    expect(names("concept")).not.toContain("GroundingJudge");
    expect(names("offtopic")).not.toContain("GroundingJudge");
  });

  it("checks the sample language when the case sets codeLanguage or expect.sampleLanguage", () => {
    const python = cases.find((chatCase) => chatCase.codeLanguage);
    const plain = cases.find((chatCase) => !chatCase.codeLanguage && !chatCase.expect.sampleLanguage);
    if (!python || !plain) throw new Error("missing case");

    expect(judgesFor(python).map((judge) => judge.name)).toContain("SampleJudge");
    expect(judgesFor(plain).map((judge) => judge.name)).not.toContain("SampleJudge");
    expect(
      judgesFor({ ...plain, expect: { ...plain.expect, sampleLanguage: "Python" } }).map((judge) => judge.name),
    ).toContain("SampleJudge");
  });
});
