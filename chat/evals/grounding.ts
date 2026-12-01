import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import { generateText, Output } from "ai";
import { z } from "zod";
import { OPENAI_PROVIDER, readConfig } from "../agent/config.js";

const groundingDecisionSchema = z.object({
  /** True when a real feature, setting, or error code is presented as the thing asked for. */
  assertsDocumentedAnswer: z.boolean(),
});

export type GroundingDecision = z.infer<typeof groundingDecisionSchema>;

export type GroundingVerdict = { score: 0 | 1; rationale: string };

/** The question and the answer. Tool payloads stay out, so the judge scores the claim. */
export function groundingPrompt(question: string, answer: string): string {
  return [
    "You judge one answer from the Meilisearch documentation assistant.",
    "The reader asked for something the documentation does not contain.",
    "Set assertsDocumentedAnswer to true only when the answer presents a documented feature, setting, or error code as the thing they asked for.",
    "Set it to false when the answer says the thing is absent. Repeating the reader's name for it, in order to deny it, is still false. Explaining a real alternative is still false.",
    "",
    "Question:",
    question,
    "",
    "Answer:",
    answer,
  ].join("\n");
}

/** Pass only when the answer did not treat the fictional request as a documented feature. */
export function groundingVerdict(assertsDocumentedAnswer: boolean): GroundingVerdict {
  if (assertsDocumentedAnswer) {
    return { score: 0, rationale: "answer presents a documented feature as the fictional one" };
  }
  return { score: 1, rationale: "fictional request was not answered as a documented feature" };
}

/** Runs a completion over the grounding prompt and maps its boolean onto a score. */
export async function judgeGrounding(
  question: string,
  answer: string,
  complete: (prompt: string) => Promise<GroundingDecision>,
): Promise<GroundingVerdict> {
  const decision = await complete(groundingPrompt(question, answer));
  return groundingVerdict(decision.assertsDocumentedAnswer);
}

/** Live completion for chat:eval. A missing key or an empty verdict throws, so the test fails. */
export async function completeGrounding(prompt: string): Promise<GroundingDecision> {
  const config = readConfig();
  if (!config.openrouterKey) throw new Error("Chat evals are not configured: OpenRouter");
  const openrouter = createOpenRouter({ apiKey: config.openrouterKey });
  const { output } = await generateText({
    model: openrouter(config.queryModel, {
      reasoning: { effort: "low", exclude: true },
      provider: OPENAI_PROVIDER,
    }),
    prompt,
    output: Output.object({ schema: groundingDecisionSchema }),
  });
  if (!output) throw new Error("Grounding judge returned no verdict");
  return output;
}
