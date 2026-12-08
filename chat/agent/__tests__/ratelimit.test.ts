import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readConfig } from "../config.ts";

const { limitMock, slidingWindowMock, RatelimitMock, RedisMock, ipAddressMock, waitUntilMock } = vi.hoisted(() => {
  const limitMock = vi.fn();
  const slidingWindowMock = vi.fn((tokens: number, window: string) => ({ tokens, window }));
  const RatelimitMock = Object.assign(
    vi.fn(function (this: { limit: typeof limitMock }) {
      this.limit = limitMock;
    }),
    { slidingWindow: slidingWindowMock },
  );
  const RedisMock = vi.fn(function () {});
  const ipAddressMock = vi.fn();
  const waitUntilMock = vi.fn();
  return { limitMock, slidingWindowMock, RatelimitMock, RedisMock, ipAddressMock, waitUntilMock };
});

vi.mock("@upstash/ratelimit", () => ({ Ratelimit: RatelimitMock }));
vi.mock("@upstash/redis", () => ({ Redis: RedisMock }));
vi.mock("@vercel/functions", () => ({ ipAddress: ipAddressMock, waitUntil: waitUntilMock }));

import { createLimiter, limitKey } from "../ratelimit.ts";

beforeEach(() => {
  limitMock.mockReset();
  slidingWindowMock.mockClear();
  RatelimitMock.mockClear();
  RedisMock.mockClear();
  ipAddressMock.mockReset();
  waitUntilMock.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.mocked(console.error).mockRestore();
  vi.useRealTimers();
});

describe("createLimiter", () => {
  it("returns null when Redis configuration is missing", () => {
    expect(createLimiter(readConfig({}))).toBeNull();
    expect(createLimiter(readConfig({ KV_REST_API_URL: "https://redis.test" }))).toBeNull();
    expect(createLimiter(readConfig({ KV_REST_API_TOKEN: "token" }))).toBeNull();
    expect(RedisMock).not.toHaveBeenCalled();
  });

  it("allows the request when burst and daily limits pass and flushes pending promises", async () => {
    const pending1 = Promise.resolve();
    const pending2 = Promise.resolve();
    limitMock
      .mockResolvedValueOnce({ success: true, reset: Date.now() + 60_000, pending: pending1 })
      .mockResolvedValueOnce({ success: true, reset: Date.now() + 86_400_000, pending: pending2 });

    const limiter = createLimiter(
      readConfig({ KV_REST_API_URL: "https://redis.test", KV_REST_API_TOKEN: "secret" }),
    );
    expect(limiter).not.toBeNull();

    const result = await limiter!("203.0.113.10");

    expect(result).toEqual({ ok: true });
    expect(limitMock).toHaveBeenCalledTimes(2);
    expect(limitMock).toHaveBeenCalledWith("203.0.113.10");
    expect(waitUntilMock).toHaveBeenCalledWith(pending1);
    expect(waitUntilMock).toHaveBeenCalledWith(pending2);
  });

  it("reports retryAfter in whole seconds when over the limit", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-07T12:00:00.000Z"));
    const pending = Promise.resolve();
    limitMock.mockResolvedValueOnce({
      success: false,
      reset: Date.now() + 12_300,
      pending,
    });

    const limiter = createLimiter(
      readConfig({ KV_REST_API_URL: "https://redis.test", KV_REST_API_TOKEN: "secret" }),
    );

    const result = await limiter!("203.0.113.10");

    expect(result).toEqual({ ok: false, retryAfter: 13 });
    expect(limitMock).toHaveBeenCalledTimes(1);
    expect(waitUntilMock).toHaveBeenCalledWith(pending);
  });

  it("fails open when Redis throws", async () => {
    limitMock.mockRejectedValueOnce(new Error("redis timeout"));

    const limiter = createLimiter(
      readConfig({ KV_REST_API_URL: "https://redis.test", KV_REST_API_TOKEN: "secret" }),
    );

    const result = await limiter!("203.0.113.10");

    expect(result).toEqual({ ok: true });
    expect(console.error).toHaveBeenCalledWith("[chat] rate limiter unavailable", expect.any(Error));
  });
});

describe("limitKey", () => {
  it("uses ipAddress when available and falls back to unknown", () => {
    const req = new Request("https://chat.test/api/chat", { method: "POST" });
    ipAddressMock.mockReturnValueOnce("198.51.100.7");
    expect(limitKey(req)).toBe("198.51.100.7");

    ipAddressMock.mockReturnValueOnce(undefined);
    expect(limitKey(req)).toBe("unknown");
  });
});
