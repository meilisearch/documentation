import {
  convertToModelMessages,
  createUIMessageStream,
  createUIMessageStreamResponse,
  generateId,
  isStepCount,
  streamText,
  type LanguageModel,
  type UIMessage,
} from "ai";
import { STEP_BUDGET } from "./config.js";
import { DECLINE_MESSAGE, systemInstructions } from "./instructions.js";
import { openAIModel } from "./models.js";
import { routeQuestion } from "./router.js";
import type { AgentContext } from "./state.js";
import { otelTelemetry, runtimeContextFor, telemetrySettings, type ChatTelemetry } from "./telemetry.js";
import { createExpandPageTool } from "./tools/expand-page.js";
import { createApiRouteTool } from "./tools/get-api-route.js";
import { createListReleasesTool } from "./tools/list-releases.js";
import { createSearchTool } from "./tools/search.js";

export type ChatModels = {
  /** Answers the question. */
  main: LanguageModel;
  /** Decides whether the question is answered at all. */
  router: LanguageModel;
};

function openAIModels(ctx: AgentContext): ChatModels {
  if (!ctx.config.openaiKey) throw new Error("Chat is not configured");
  return {
    main: openAIModel(ctx.config.openaiKey, ctx.config.model, "medium", "docs-chat-answer"),
    router: openAIModel(ctx.config.openaiKey, ctx.config.model, "low", "docs-chat-router"),
  };
}

/** A finished assistant message that holds only the refusal, with no model call and no tools. */
function declineResponse(headers: HeadersInit, meta: { messageId: string; traceId: string }): Response {
  const id = "decline";
  const stream = createUIMessageStream({
    execute: ({ writer }) => {
      writer.write({ type: "start", messageId: meta.messageId, messageMetadata: { traceId: meta.traceId } });
      writer.write({ type: "text-start", id });
      writer.write({ type: "text-delta", id, delta: DECLINE_MESSAGE });
      writer.write({ type: "text-end", id });
      writer.write({ type: "finish" });
    },
  });
  return createUIMessageStreamResponse({ headers, stream });
}

function latestUserMessage(messages: UIMessage[]): string | undefined {
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i];
    if (message.role !== "user") continue;
    const text = message.parts
      .flatMap((part) => (part.type === "text" ? [part.text] : []))
      .join("\n")
      .trim();
    if (text) return text;
  }
  return undefined;
}

/**
 * The router runs first. A conversation it declines gets the refusal. Any other conversation
 * streams an answer. A router failure rejects, so an unchecked question is never answered.
 */
export async function createChatResponse(
  ctx: AgentContext,
  messages: UIMessage[],
  now: Date,
  headers: HeadersInit,
  models: ChatModels = openAIModels(ctx),
  telemetry: ChatTelemetry = otelTelemetry,
): Promise<Response> {
  const messageId = generateId();
  const runtimeContext = runtimeContextFor(ctx.identity, ctx.user, messageId);
  const turn = telemetry.startTurn({ runtimeContext, userMessage: latestUserMessage(messages) });
  let handled: boolean;
  try {
    ({ handled } = await turn.run(() =>
      routeQuestion(models.router, messages, { runtimeContext, telemetry: telemetrySettings("docs-chat-router") }),
    ));
  } catch (error) {
    turn.end({ error });
    throw error;
  }
  if (!handled) {
    turn.end({ handled: false, output: DECLINE_MESSAGE });
    return declineResponse(headers, { messageId, traceId: turn.traceId });
  }

  try {
    const modelMessages = await convertToModelMessages(messages);
    const result = turn.run(() =>
      streamText({
        model: models.main,
        instructions: systemInstructions(now, ctx.user.codeLanguage),
        messages: modelMessages,
        runtimeContext,
        telemetry: telemetrySettings("docs-chat-answer"),
        tools: {
          search: createSearchTool(ctx),
          expand_page: createExpandPageTool(ctx),
          get_api_route: createApiRouteTool(ctx),
          list_releases: createListReleasesTool(ctx),
        },
        stopWhen: isStepCount(STEP_BUDGET),
        prepareStep: ({ stepNumber }) => (stepNumber === STEP_BUDGET - 1 ? { toolChoice: "none" } : undefined),
        onStepEnd: (step) => {
          if (step.toolCalls.length === 0 && step.text) ctx.answer.text = step.text;
        },
        onStepError: (event) => {
          console.error("[chat] step error", event.error);
        },
        onEnd: (event) => turn.end({ handled: true, output: ctx.answer.text || event.text || undefined }),
        onAbort: () => turn.end({ handled: true, output: ctx.answer.text || undefined }),
        onError: ({ error }) => turn.end({ handled: true, error }),
      }),
    );

    return result.toUIMessageStreamResponse({
      headers,
      generateMessageId: () => messageId,
      messageMetadata: ({ part }) => {
        if (part.type === "start") return { traceId: turn.traceId };
        if (part.type === "finish") return { sources: ctx.pool.cited(ctx.answer.text) };
        return undefined;
      },
      onError: (error) => {
        console.error("[chat] stream error", error);
        return "Something went wrong. Please try again.";
      },
    });
  } catch (error) {
    turn.end({ error });
    throw error;
  }
}
