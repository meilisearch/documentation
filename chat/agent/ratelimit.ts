import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";
import { ipAddress, waitUntil } from "@vercel/functions";
import type { ChatConfig } from "./config.js";

export type LimitResult = { ok: true } | { ok: false; retryAfter: number };
export type Limiter = (key: string) => Promise<LimitResult>;

let cached: { key: string; limiter: Limiter } | null = null;

export function createLimiter(config: ChatConfig): Limiter | null {
  if (!config.redisUrl || !config.redisToken) return null;
  const redis = new Redis({ url: config.redisUrl, token: config.redisToken });
  const burst = new Ratelimit({
    redis,
    prefix: "chat:burst",
    limiter: Ratelimit.slidingWindow(10, "1 m"),
    ephemeralCache: new Map(),
  });
  const daily = new Ratelimit({
    redis,
    prefix: "chat:day",
    limiter: Ratelimit.slidingWindow(100, "1 d"),
  });
  return async (key) => {
    try {
      for (const rl of [burst, daily]) {
        const r = await rl.limit(key);
        waitUntil(r.pending);
        if (!r.success) {
          return { ok: false, retryAfter: Math.max(1, Math.ceil((r.reset - Date.now()) / 1000)) };
        }
      }
      return { ok: true };
    } catch (error) {
      console.error("[chat] rate limiter unavailable", error);
      return { ok: true };
    }
  };
}

/** Reuses the limiter (and its in-memory ephemeral cache) across warm invocations. */
export function getLimiter(config: ChatConfig): Limiter | null {
  if (!config.redisUrl || !config.redisToken) return null;
  const key = `${config.redisUrl}\0${config.redisToken}`;
  if (cached?.key === key) return cached.limiter;
  const limiter = createLimiter(config);
  if (limiter) cached = { key, limiter };
  return limiter;
}

export function limitKey(request: Request): string {
  return ipAddress(request) ?? "unknown";
}
