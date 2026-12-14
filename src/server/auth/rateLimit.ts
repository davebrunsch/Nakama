import type { Context } from 'hono';

interface RateEntry {
  count: number;
  resetAt: number;
}

const attempts = new Map<string, RateEntry>();
const WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const MAX_ATTEMPTS = 10;
const PRUNE_THRESHOLD = 500;

function pruneExpiredEntries(now: number): void {
  if (attempts.size < PRUNE_THRESHOLD) return;
  for (const [k, v] of attempts.entries()) {
    if (now >= v.resetAt) {
      attempts.delete(k);
    }
  }
}

export function getClientIp(c: Context): string {
  const forwarded = c.req.header('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  return c.req.header('x-real-ip') ?? 'unknown';
}

export function checkLoginRateLimit(
  key: string,
  maxAttempts = MAX_ATTEMPTS,
): { allowed: boolean; retryAfterSec?: number } {
  const now = Date.now();
  pruneExpiredEntries(now);
  const entry = attempts.get(key);
  if (!entry) return { allowed: true };

  if (now >= entry.resetAt) {
    attempts.delete(key);
    return { allowed: true };
  }

  if (entry.count >= maxAttempts) {
    return {
      allowed: false,
      retryAfterSec: Math.ceil((entry.resetAt - now) / 1000),
    };
  }

  return { allowed: true };
}

export function recordLoginFailure(key: string): void {
  const now = Date.now();
  pruneExpiredEntries(now);
  const entry = attempts.get(key);
  if (!entry || now >= entry.resetAt) {
    attempts.set(key, { count: 1, resetAt: now + WINDOW_MS });
  } else {
    entry.count += 1;
  }
}

export function clearLoginFailures(key: string): void {
  attempts.delete(key);
}
