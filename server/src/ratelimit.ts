import type { NextFunction, Request, Response } from "express";
import type { RateRule } from "./config.js";

/**
 * Fixed-window, in-memory rate limiter. Good for one process; a multi-instance deploy would move the
 * counters to Redis or the database. `key` picks what is limited (IP for sign-in, user id elsewhere).
 */
export function rateLimit(name: string, rule: RateRule, key: (req: Request) => string) {
  const hits = new Map<string, { count: number; resetAt: number }>();
  let lastSweep = Date.now();
  return (req: Request, res: Response, next: NextFunction) => {
    if (rule.limit <= 0) return next();
    const now = Date.now();
    if (now - lastSweep > rule.windowMs) {
      for (const [k, v] of hits) if (v.resetAt <= now) hits.delete(k);
      lastSweep = now;
    }
    const k = key(req);
    let e = hits.get(k);
    if (!e || e.resetAt <= now) {
      e = { count: 0, resetAt: now + rule.windowMs };
      hits.set(k, e);
    }
    e.count++;
    res.setHeader("RateLimit-Limit", String(rule.limit));
    res.setHeader("RateLimit-Remaining", String(Math.max(0, rule.limit - e.count)));
    if (e.count > rule.limit) {
      const retryAfterSeconds = Math.max(1, Math.ceil((e.resetAt - now) / 1000));
      res.setHeader("Retry-After", String(retryAfterSeconds));
      const what = name === "auth" ? "sign-in attempts" : name === "upload" ? "uploads" : "questions";
      return void res.status(429).json({ error: `Too many ${what}. Please wait ${retryAfterSeconds} seconds and try again.`, retryAfterSeconds });
    }
    next();
  };
}
