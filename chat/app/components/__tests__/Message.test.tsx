import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatMessage, Source } from "../../../shared/source.ts";
import { Message } from "../Message.tsx";

vi.mock("streamdown", () => ({
  Streamdown: ({ children }: { children?: string }) => <div data-streamdown>{children}</div>,
}));

vi.mock("../../lib/highlight.ts", () => ({ code: { name: "shiki" } }));

beforeEach(() => {
  window.history.replaceState(null, "", "/getting_started/overview");
});

function message(role: "user" | "assistant", parts: ChatMessage["parts"], sources?: Source[]): ChatMessage {
  return {
    id: role,
    role,
    parts,
    metadata: sources ? { sources } : undefined,
  };
}

describe("Message", () => {
  it("renders the text parts of a user message", () => {
    render(
      <Message
        streaming={false}
        message={message("user", [
          { type: "text", text: "Hello" },
          { type: "tool-search", toolCallId: "hidden", state: "input-available", input: { q: "query" } },
          { type: "text", text: " there" },
        ] as ChatMessage["parts"])}
      />,
    );

    expect(screen.getByText("Hello there")).toBeInTheDocument();
    expect(screen.queryByText(/Searching/)).not.toBeInTheDocument();
  });

  it("hides tool calls inside a collapsed-by-default disclosure with search and document icons", () => {
    const sources: Source[] = [{ title: "Filters", href: "/reference/api/search", breadcrumb: "API" }];
    const { container } = render(
      <Message
        streaming={false}
        message={message(
          "assistant",
          [
            { type: "text", text: "Here is the answer." },
            {
              type: "tool-search",
              toolCallId: "search-pending",
              state: "input-available",
              input: { q: "query" },
            },
            {
              type: "tool-search",
              toolCallId: "search-done",
              state: "output-available",
              input: {},
              output: {},
            },
            {
              type: "tool-search",
              toolCallId: "search-failed",
              state: "output-error",
              input: {},
              errorText: "unavailable",
            },
            {
              type: "tool-list_releases",
              toolCallId: "releases-pending",
              state: "input-available",
              input: {},
            },
            {
              type: "tool-list_releases",
              toolCallId: "releases-done",
              state: "output-available",
              input: {},
              output: {},
            },
            {
              type: "tool-list_releases",
              toolCallId: "releases-failed",
              state: "output-error",
              input: {},
              errorText: "unavailable",
            },
            {
              type: "tool-expand_page",
              toolCallId: "expand-pending",
              state: "input-available",
              input: { page: "/getting_started/overview" },
            },
            {
              type: "tool-expand_page",
              toolCallId: "expand-done",
              state: "output-available",
              input: { page: "/getting_started/overview" },
              output: { title: "Overview" },
            },
            {
              type: "tool-expand_page",
              toolCallId: "expand-failed",
              state: "output-error",
              input: {},
              errorText: "unavailable",
            },
            {
              type: "tool-get_api_route",
              toolCallId: "route-done",
              state: "output-available",
              input: { route: "POST /indexes/{index_uid}/search" },
              output: { title: "Search with POST" },
            },
          ] as ChatMessage["parts"],
          sources,
        )}
      />,
    );

    expect(document.querySelector("[data-streamdown]")).toHaveTextContent("Here is the answer.");

    const [toolsDetails] = container.querySelectorAll("details");
    expect(toolsDetails).not.toHaveAttribute("open");
    expect(toolsDetails.querySelector("summary")).toHaveTextContent("Searching \u201Cquery\u201D\u2026");

    fireEvent.click(toolsDetails.querySelector("summary")!);
    expect(screen.getByText("Searching \u201Cquery\u201D")).toBeInTheDocument();
    expect(screen.getByText("Searched docs")).toBeInTheDocument();
    expect(screen.getByText("Search failed")).toBeInTheDocument();
    expect(screen.getByText("Reading releases")).toBeInTheDocument();
    expect(screen.getByText("Read releases")).toBeInTheDocument();
    expect(screen.getByText("Could not read releases")).toBeInTheDocument();
    expect(screen.getByText("Reading /getting_started/overview")).toBeInTheDocument();
    expect(screen.getByText("Read Overview")).toBeInTheDocument();
    expect(screen.getByText("Could not read page")).toBeInTheDocument();
    expect(screen.getByText("Read Search with POST")).toBeInTheDocument();

    expect(toolsDetails.querySelectorAll('[data-icon="search"]')).toHaveLength(3);
    expect(toolsDetails.querySelectorAll('[data-icon="document"]')).toHaveLength(7);

    expect(screen.getByText(/1 source/)).toBeInTheDocument();
    const link = screen.getByRole("link", { name: /Filters/ });
    expect(link).toHaveAttribute("href", `${window.location.origin}/reference/api/search`);
    expect(screen.getByText("API")).toBeInTheDocument();
  });

  it("keeps a blank text part from opening a gap in the reply and summarizes settled steps", () => {
    const { container } = render(
      <Message
        streaming={false}
        message={message("assistant", [
          {
            type: "tool-search",
            toolCallId: "search-one",
            state: "output-available",
            input: { q: "one" },
            output: {},
          },
          { type: "text", text: "   " },
          {
            type: "tool-search",
            toolCallId: "search-two",
            state: "output-available",
            input: { q: "two" },
            output: {},
          },
          { type: "text", text: "Answer." },
        ] as ChatMessage["parts"])}
      />,
    );

    expect(document.querySelectorAll("[data-streamdown]")).toHaveLength(1);
    const details = container.querySelector("details")!;
    expect(details).not.toHaveAttribute("open");
    expect(details.querySelector("summary")).toHaveTextContent("2 steps");
    expect(screen.getByText("Searched \u201Cone\u201D")).toBeInTheDocument();
    expect(screen.getByText("Searched \u201Ctwo\u201D")).toBeInTheDocument();
    expect(container.querySelector(".gap-5")?.children).toHaveLength(2);
    expect(details.querySelectorAll("li")).toHaveLength(2);
  });
});
