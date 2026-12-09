export type ChatErrorInfo = {
  message: string;
  retryable: boolean;
};

export function describeChatError(error: Error): ChatErrorInfo {
  if (error.message.includes("rate_limited")) {
    return {
      message: "You've reached the message limit. Try again later.",
      retryable: false,
    };
  }
  return {
    message: "Something went wrong.",
    retryable: true,
  };
}
