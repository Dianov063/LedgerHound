import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const redis = vi.hoisted(() => ({ keys: new Map<string, string>(), failSet: false, loseSet: false, failEval: false, loseEval: false, evalCalls: [] as {
    script: string;
    keys: string[];
    args: string[];
  }[] }));
vi.mock('@upstash/redis', () => ({ Redis: class {
    async set(key: string, owner: string, options: {
      nx?: boolean;
    }) {
      if (redis.failSet)
        throw Error('offline');
      if (options.nx && redis.keys.has(key))
        return null;
      redis.keys.set(key, owner);
      if (redis.loseSet)
        throw Error('lost answer');
      return 'OK';
    }
    async eval(script: string, keys: string[], args: string[]) {
      redis.evalCalls.push({ script, keys, args });
      if (redis.failEval)
        throw Error('offline');
      const value = redis.keys.get(keys[0]);
      if (value && value !== args[0])
        return 0;
      redis.keys.delete(keys[0]);
      if (redis.loseEval)
        throw Error('lost delete answer');
      return 1;
    }
  } }));
vi.mock('@upstash/ratelimit', () => ({ Ratelimit: class {
    static fixedWindow() { return {}; }
    async limit() { return { success: true, remaining: 1 }; }
  } }));
const config = { name: 'payment-report-claim-test', ttlSec: 86400 };
async function load(shared: boolean) {
  vi.resetModules();
  if (shared) {
    process.env.UPSTASH_REDIS_REST_URL = 'https://example.invalid';
    process.env.UPSTASH_REDIS_REST_TOKEN = 'fictional';
  }
  else {
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
  }
  return import('@/lib/rate-limit');
}
beforeEach(() => { redis.keys.clear(); redis.evalCalls.length = 0; redis.failSet = redis.loseSet = redis.failEval = redis.loseEval = false; vi.spyOn(console, 'warn').mockImplementation(() => { }); });
afterEach(() => { vi.restoreAllMocks(); delete process.env.UPSTASH_REDIS_REST_URL; delete process.env.UPSTASH_REDIS_REST_TOKEN; });
describe.each([false, true])('owner-bound duplicate claims (shared=%s)', shared => {
  it('releases only the exact owner/scope and cannot remove a successor', async () => {
    const m = await load(shared);
    const a = (await m.claimOwned('a', config)).claim!;
    const b = (await m.claimOwned('b', config)).claim!;
    expect((await m.claimOwned('a', config)).success).toBe(false);
    expect(await m.releaseOwnedClaim({ ...a, owner: 'another-owner' })).toEqual({ released: false });
    expect((await m.claimOwned('a', config)).success).toBe(false);
    expect(await m.releaseOwnedClaim(a)).toEqual({ released: true });
    const next = (await m.claimOwned('a', config)).claim!;
    expect(next.owner).not.toBe(a.owner);
    expect(await m.releaseOwnedClaim(a)).toEqual({ released: false });
    expect((await m.claimOwned('a', config)).success).toBe(false);
    expect((await m.claimOwned('b', config)).success).toBe(false);
    expect(await m.releaseOwnedClaim(b)).toEqual({ released: true });
  });
  it('repeating removal of an absent key is harmless', async () => {
    const m = await load(shared);
    const a = (await m.claimOwned('a', config)).claim!;
    expect(await m.releaseOwnedClaim(a)).toEqual({ released: true });
    expect(await m.releaseOwnedClaim(a)).toEqual({ released: true });
  });
  it('an expired old request cannot remove a renewed claim', async () => {
    const m = await load(shared);
    let now = 2000000000000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    const old = (await m.claimOwned('a', config)).claim!;
    now += 86400001;
    if (shared)
      redis.keys.delete(old.key);
    expect((await m.claimOwned('a', config)).claim).toBeDefined();
    expect(await m.releaseOwnedClaim(old)).toEqual({ released: false });
    expect((await m.claimOwned('a', config)).success).toBe(false);
  });
});
describe('shared-store ambiguity and compatibility', () => {
  it.each([false, true])('never falls back to memory after failed/ambiguous SET (stored=%s)', async (stored) => {
    const m = await load(true);
    redis.failSet = !stored;
    redis.loseSet = stored;
    expect(await m.claimOwned('a', config)).toEqual({ success: false, unavailable: true });
    redis.failSet = redis.loseSet = false;
    expect((await m.claimOwned('a', config)).success).toBe(!stored);
  });
  it('a retry of a lost delete answer leaves the successor in place', async () => {
    const m = await load(true);
    const old = (await m.claimOwned('a', config)).claim!;
    redis.loseEval = true;
    expect(await m.releaseOwnedClaim(old)).toEqual({ released: false });
    redis.loseEval = false;
    const next = (await m.claimOwned('a', config)).claim!;
    expect(await m.releaseOwnedClaim(old)).toEqual({ released: false });
    expect(redis.keys.get(next.key)).toBe(next.owner);
    expect((await m.claimOwned('a', config)).success).toBe(false);
  });
  it('uses exact compare-and-delete and reports unconfirmed EVAL', async () => {
    const m = await load(true);
    const a = (await m.claimOwned('a', config)).claim!;
    redis.failEval = true;
    expect(await m.releaseOwnedClaim(a)).toEqual({ released: false });
    expect(redis.evalCalls[0]).toEqual({ script: m.RELEASE_OWNED_CLAIM_SCRIPT, keys: [a.key], args: [a.owner] });
    expect(m.RELEASE_OWNED_CLAIM_SCRIPT).toContain('value == ARGV[1]');
    redis.failEval = false;
    expect((await m.claimOwned('a', config)).success).toBe(false);
  });
  it('honors old production value-1 claims until their existing TTL', async () => {
    const m = await load(true);
    expect((await m.claimOnce('a', config)).success).toBe(true);
    expect(await m.claimOwned('a', config)).toEqual({ success: false });
  });
  it('reports unavailable guard through the abuse layer', async () => {
    await load(true);
    redis.failSet = true;
    const abuse = await import('@/lib/payment-report-abuse');
    await expect(abuse.enforceReportLimits({ ip: '192.0.2.23', reporterEmail: 'person@example.invalid', identityHash: 'fake' })).rejects.toMatchObject({ code: 'duplicate_guard_unavailable', status: 503 });
  });
});
describe('payment claim receipt', () => {
  it('releases only the acquired email/recipient claim', async () => {
    await load(false);
    const abuse = await import('@/lib/payment-report-abuse');
    const input = { ip: '192.0.2.51', reporterEmail: 'person@example.invalid', identityHash: 'fake' };
    const mine = await abuse.enforceReportLimits(input);
    await abuse.enforceReportLimits({ ...input, ip: '192.0.2.52', reporterEmail: 'other@example.invalid' });
    expect(await abuse.releaseDuplicateReportClaim(mine)).toBe(true);
    expect((await abuse.enforceReportLimits(input)).owner).not.toBe(mine.owner);
    await expect(abuse.enforceReportLimits({ ...input, ip: '192.0.2.53', reporterEmail: 'other@example.invalid' })).rejects.toMatchObject({ code: 'duplicate_report' });
  });
});
