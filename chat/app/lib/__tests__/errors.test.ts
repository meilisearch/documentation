import { describe, expect, it } from "vitest";
import { describeChatError } from "../errors.ts";

describe("describeChatError", () => {
  it("identifies rate_limited errors and disables retry", () => {
    expect(describeChatError(new Error('{"error":"rate_limited"}'))).toEqual({
      message: "You've reached the message limit. Try again later.",
      retryable: false,
    });
  });

  it("returns the generic retryable message for other errors", () => {
    expect(describeChatError(new Error("Network error"))).toEqual({
      message: "Something went wrong.",
      retryable: true,
    });
  });
});
