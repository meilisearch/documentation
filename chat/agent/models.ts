import { createOpenAI } from "@ai-sdk/openai";
import { defaultSettingsMiddleware, wrapLanguageModel, type LanguageModel } from "ai";

export type ReasoningEffort = "low" | "medium";

/**
 * Nothing is stored at OpenAI, so reasoning travels back to it encrypted on every step and turn.
 * `@ai-sdk/openai` takes the effort per call, so it is baked into the model here.
 */
export function openAIProviderOptions(effort: ReasoningEffort) {
  return {
    openai: { reasoningEffort: effort, store: false, include: ["reasoning.encrypted_content"] },
  };
}

export function openAIModel(apiKey: string, modelId: string, effort: ReasoningEffort): LanguageModel {
  return wrapLanguageModel({
    model: createOpenAI({ apiKey })(modelId),
    middleware: defaultSettingsMiddleware({ settings: { providerOptions: openAIProviderOptions(effort) } }),
  });
}
