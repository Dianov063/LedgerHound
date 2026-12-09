import { Ratelimit } from '@upstash/ratelimit';
import { Redis } from '@upstash/redis';

/**
 * Rate limiting with Upstash (Redis) as the shared, cross-instance store and a
 * process-local in-memory fallback (fallback "A").
 *
 * Why the fallback: on Vercel serverless an in-memory-only limiter is unreliable
 * (resets on cold start, not shared between concurrent instances). Upstash fixes
 * that. But if Upstash is not configured OR is momentarily unreachable, we must
 * NOT silently drop all protection — we fall back to the in-memory limiter so a
 * (weaker, process-local) limit still applies. Service stays up either way.
 */

const redis = process.env.UPSTASH_REDIS_REST_URL
  ? new Redis({
      url: process.env.UPSTASH_REDIS_REST_URL,
      token: process.env.UPSTASH_REDIS_REST_TOKEN!,
    })
  : null;

/** True when Upstash is configured (surfaced via /api/check-env for ops). */
export const hasUpstash = !!redis;

// Cache one Upstash limiter per unique (name, limit, windowSec) so repeated
// calls reuse the same instance instead of rebuilding it per request.
const upstashCache = new Map<string, Ratelimit>();
function getUpstashLimiter(name: string, limit: number, windowSec: number): Ratelimit | null {
  if (!redis) return null;
  const key = `${name}:${limit}:${windowSec}`;
  let rl = upstashCache.get(key);
  if (!rl) {
    rl = new Ratelimit({
      redis,
      // fixedWindow matches the routes' original semantics (count resets at the
      // end of a fixed window) and is cheap on Redis.
      limiter: Ratelimit.fixedWindow(limit, `${windowSec} s`),
      analytics: true,
      prefix: `rl:${name}`,
    });
    upstashCache.set(key, rl);
  }
  return rl;
}

// ── In-memory fallback (process-local fixed window) ──
const memStore = new Map<string, { count: number; reset: number }>();
const memClaims = new Map<string, number>();
const ownedClaims = new Map<string, { owner: string; expiresAt: number }>();
setInterval(() => {
  const now = Date.now();
  Array.from(memStore.entries()).forEach(([k, v]) => { if (v.reset <= now) memStore.delete(k); });
  Array.from(memClaims.entries()).forEach(([k, expiresAt]) => { if (expiresAt <= now) memClaims.delete(k); });
  Array.from(ownedClaims.entries()).forEach(([k, v]) => { if (v.expiresAt <= now) ownedClaims.delete(k); });
}, 600000).unref?.();

function checkMemory(key: string, limit: number, windowSec: number): { success: boolean; remaining: number } {
  const now = Date.now();
  const entry = memStore.get(key);
  if (entry && entry.reset > now) {
    if (entry.count >= limit) return { success: false, remaining: 0 };
    entry.count++;
    return { success: true, remaining: limit - entry.count };
  }
  memStore.set(key, { count: 1, reset: now + windowSec * 1000 });
  return { success: true, remaining: limit - 1 };
}

export interface RateLimitConfig {
  /** Stable bucket name → Redis key prefix + in-memory namespace. */
  name: string;
  /** Max requests allowed within the window. */
  limit: number;
  /** Window length in seconds. */
  windowSec: number;
}

/**
 * Check (and consume) one unit against the limit for `identifier` (usually IP).
 * Tries Upstash first; on missing config OR runtime error falls back to the
 * in-memory limiter (fallback A). Never throws.
 */
export async function checkRateLimit(
  identifier: string,
  config: RateLimitConfig,
): Promise<{ success: boolean; remaining: number; backend: 'upstash' | 'memory' }> {
  const { name, limit, windowSec } = config;
  const limiter = getUpstashLimiter(name, limit, windowSec);
  if (limiter) {
    try {
      const r = await limiter.limit(identifier);
      return { success: r.success, remaining: r.remaining, backend: 'upstash' };
    } catch (err) {
      console.warn(`[rate-limit] Upstash error for "${name}", falling back to in-memory:`, err);
      // fall through to in-memory (fallback A)
    }
  }
  return { ...checkMemory(`${name}:${identifier}`, limit, windowSec), backend: 'memory' };
}

function claimKey(name: string, identifier: string): string {
  return `claim:${name}:${identifier}`;
}

export interface OwnedClaim {
  key: string;
  owner: string;
  backend: 'upstash' | 'memory';
}

/** Releasable duplicate guards need a receipt, unlike permanent claimOnce.
 * An ambiguous shared-store SET must not fall back to an independent local
 * claim: another worker may already hold the shared key. No token is logged.
 */
export async function claimOwned(
  identifier: string,
  config: { name: string; ttlSec: number },
): Promise<{ success: boolean; claim?: OwnedClaim; unavailable?: boolean }> {
  const key = claimKey(config.name, identifier);
  const owner = globalThis.crypto.randomUUID();
  if (redis) {
    try {
      const result = await redis.set(key, owner, { nx: true, ex: config.ttlSec });
      if (result === 'OK') return { success: true, claim: { key, owner, backend: 'upstash' } };
      if (result === null) return { success: false };
      return { success: false, unavailable: true };
    } catch {
      console.warn('[rate-limit] Shared duplicate claim could not be confirmed');
      return { success: false, unavailable: true };
    }
  }
  const now = Date.now();
  if ((memClaims.get(key) || 0) > now || (ownedClaims.get(key)?.expiresAt || 0) > now) return { success: false };
  ownedClaims.set(key, { owner, expiresAt: now + config.ttlSec * 1000 });
  return { success: true, claim: { key, owner, backend: 'memory' } };
}

// Atomic value check + delete: a late release must never delete a successor's
// claim after TTL expiry, or a key recreated while an earlier release timed out.
export const RELEASE_OWNED_CLAIM_SCRIPT = `local value = redis.call('GET', KEYS[1])
if not value then return 1 end
if value == ARGV[1] then return redis.call('DEL', KEYS[1]) end
return 0`;

export async function releaseOwnedClaim(claim: OwnedClaim): Promise<{ released: boolean }> {
  if (claim.backend === 'memory') {
    const current = ownedClaims.get(claim.key);
    if (!current) return { released: true };
    if (current.owner !== claim.owner) return { released: false };
    ownedClaims.delete(claim.key);
    return { released: true };
  }
  if (!redis) return { released: false };
  try {
    return { released: await redis.eval(RELEASE_OWNED_CLAIM_SCRIPT, [claim.key], [claim.owner]) === 1 };
  } catch {
    console.warn('[rate-limit] Duplicate claim release could not be confirmed');
    return { released: false };
  }
}

/**
 * Atomically claim an identifier for an exact TTL. This is useful for
 * deduplication windows where fixed-window rate limiting can admit a request
 * immediately before and after a bucket boundary.
 */
export async function claimOnce(
  identifier: string,
  config: { name: string; ttlSec: number },
): Promise<{ success: boolean; backend: 'upstash' | 'memory' }> {
  const key = claimKey(config.name, identifier);
  if (redis) {
    try {
      const result = await redis.set(key, '1', { nx: true, ex: config.ttlSec });
      return { success: result === 'OK', backend: 'upstash' };
    } catch (err) {
      console.warn(`[rate-limit] Upstash error for claim "${config.name}", falling back to in-memory:`, err);
    }
  }

  const now = Date.now();
  const expiresAt = memClaims.get(key);
  if (expiresAt && expiresAt > now) return { success: false, backend: 'memory' };
  memClaims.set(key, now + config.ttlSec * 1000);
  return { success: true, backend: 'memory' };
}
