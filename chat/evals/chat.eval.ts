import { expect } from "vitest";
import { describeEval } from "vitest-evals";
import { cases } from "./cases.js";
import { chatHarness } from "./harness.js";
import { judgesFor } from "./judges.js";

describeEval("docs chat", { harness: chatHarness }, (it) => {
  it.concurrent.for(cases)("$category: $name", async (chatCase, { run }) => {
    const result = await run(chatCase);
    for (const judge of judgesFor(chatCase)) {
      await expect.soft(result).toSatisfyJudge(judge, { threshold: 1 });
    }
  });
});
