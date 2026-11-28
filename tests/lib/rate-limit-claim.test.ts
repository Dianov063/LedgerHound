/**
 * Package 70: releaseClaim gives back a claim taken with claimOnce, in the in-memory store and in
 * Upstash. The Upstash client is a stand-in; no network is used.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { enforceReportLimits, releaseDuplicateReportClaim } from '@/lib/payment-report-abuse';

const upstash = vi.hoisted(() => ({
  keys: new Map<string, string>(),
  calls: [] as { op: string; key: string }[],
  failSet: false,
  failDel: false,
  /** The key is stored and the answer is lost. */
  loseSetAnswer: false,
}));

vi.mock('@upstash/redis', () => ({
  Redis: class {
    async set(key: string, value: string, options: { nx?: boolean }) {
      upstash.calls.push({ op: 'set', key });
      if (upstash.failSet) throw new Error('upstash unreachable');
      if (options.nx && upstash.keys.has(key)) return null;
      upstash.keys.set(key, value);
      if (upstash.loseSetAnswer) throw new Error('upstash answer lost');
      return 'OK';
    }
    async del(key: string) {
      upstash.calls.push({ op: 'del', key });
      if (upstash.failDel) throw new Error('upstash unreachable');
      return upstash.keys.delete(key) ? 1 : 0;
    }
  },
}));
vi.mock('@upstash/ratelimit', () => ({
  Ratelimit: class {
    static fixedWindow() { return {}; }
    async limit() { return { success: true, remaining: 1 }; }
  },
}));

const CONFIG = { name: 'package70-test', ttlSec: 3600 };
let serial = 0;
const id = () => `claim-${Date.now().toString(36)}-${++serial}`;

async function load(withUpstash: boolean) {
  vi.resetModules();
  if (withUpstash) {
    process.env.UPSTASH_REDIS_REST_URL = 'https://upstash.invalid';
    process.env.UPSTASH_REDIS_REST_TOKEN = 'fictional-token';
  } else {
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
  }
  return import('@/lib/rate-limit');
}

beforeEach(() => {
  upstash.keys.clear();
  upstash.calls.length = 0;
  upstash.failSet = upstash.failDel = upstash.loseSetAnswer = false;
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
});

describe('releaseClaim, in-memory store', () => {
  it('lets the identifier be claimed again, and only that identifier', async () => {
    const { claimOnce, releaseClaim } = await load(false);
    const a = id(), b = id();
    expect((await claimOnce(a, CONFIG)).success).toBe(true);
    expect((await claimOnce(b, CONFIG)).success).toBe(true);
    expect((await claimOnce(a, CONFIG)).success).toBe(false);

    expect(await releaseClaim(a, CONFIG)).toEqual({ released: true });
    expect((await claimOnce(a, CONFIG)).success).toBe(true);
    expect((await claimOnce(b, CONFIG)).success).toBe(false);
    expect(upstash.calls).toEqual([]);
  });

  it('does not free a claim of the same identifier under another name', async () => {
    const { claimOnce, releaseClaim } = await load(false);
    const a = id();
    await claimOnce(a, CONFIG);
    await releaseClaim(a, { name: 'another-claim' });
    expect((await claimOnce(a, CONFIG)).success).toBe(false);
  });

  it('is harmless for a claim that was never taken', async () => {
    const { claimOnce, releaseClaim } = await load(false);
    const a = id();
    expect(await releaseClaim(a, CONFIG)).toEqual({ released: true });
    expect((await claimOnce(a, CONFIG)).success).toBe(true);
  });
});

describe('releaseClaim, Upstash', () => {
  it('deletes exactly the key claimOnce set', async () => {
    const { claimOnce, releaseClaim } = await load(true);
    const a = id();
    expect(await claimOnce(a, CONFIG)).toEqual({ success: true, backend: 'upstash' });
    expect((await claimOnce(a, CONFIG)).success).toBe(false);
    expect(await releaseClaim(a, CONFIG)).toEqual({ released: true });
    const key = `claim:${CONFIG.name}:${a}`;
    expect(upstash.calls).toEqual([{ op: 'set', key }, { op: 'set', key }, { op: 'del', key }]);
    expect(upstash.keys.size).toBe(0);
    expect(await claimOnce(a, CONFIG)).toEqual({ success: true, backend: 'upstash' });
  });

  it('reports a release that Upstash did not confirm, without throwing; the claim then stays', async () => {
    const { claimOnce, releaseClaim } = await load(true);
    const a = id();
    await claimOnce(a, CONFIG);
    upstash.failDel = true;
    expect(await releaseClaim(a, CONFIG)).toEqual({ released: false });
    upstash.failDel = false;
    expect((await claimOnce(a, CONFIG)).success).toBe(false);
  });

  it('clears both stores when the claim fell back to memory after Upstash had stored the key', async () => {
    const { claimOnce, releaseClaim } = await load(true);
    const a = id();
    upstash.loseSetAnswer = true;
    expect(await claimOnce(a, CONFIG)).toEqual({ success: true, backend: 'memory' });
    upstash.loseSetAnswer = false;
    expect(upstash.keys.size).toBe(1);

    expect(await releaseClaim(a, CONFIG)).toEqual({ released: true });
    expect(upstash.keys.size).toBe(0);
    expect(await claimOnce(a, CONFIG)).toEqual({ success: true, backend: 'upstash' });
  });

  it('clears a memory-only claim when Upstash is unreachable for both calls', async () => {
    const { claimOnce, releaseClaim } = await load(true);
    const a = id();
    upstash.failSet = upstash.failDel = true;
    expect(await claimOnce(a, CONFIG)).toEqual({ success: true, backend: 'memory' });
    expect(await releaseClaim(a, CONFIG)).toEqual({ released: false });
    // Not confirmed in Upstash, but the local claim is gone: the next attempt is decided by the stores as they are.
    expect(await claimOnce(a, CONFIG)).toEqual({ success: true, backend: 'memory' });
  });
});

describe('releaseDuplicateReportClaim', () => {
  // Separate tests and networks: an email may report 3 times a day and a network 5 times an hour,
  // and those counters are checked before the claim.
  it('frees the claim enforceReportLimits took, and not the claim of another email about the same recipient', async () => {
    const tag = id();
    const mine = { ip: '192.0.2.71', reporterEmail: `reporter-${tag}@example.invalid`, identityHash: `identity-${tag}` };
    const otherEmail = { ...mine, ip: '192.0.2.73', reporterEmail: `other-${tag}@example.invalid` };
    await enforceReportLimits(mine);
    await enforceReportLimits(otherEmail);

    expect(await releaseDuplicateReportClaim({ reporterEmail: mine.reporterEmail, identityHash: mine.identityHash })).toBe(true);
    await expect(enforceReportLimits(mine)).resolves.toBeUndefined();
    await expect(enforceReportLimits(mine)).rejects.toMatchObject({ code: 'duplicate_report' });
    await expect(enforceReportLimits(otherEmail)).rejects.toMatchObject({ code: 'duplicate_report' });
  });

  it('does not free the claim of the same email about another recipient', async () => {
    const tag = id();
    const mine = { ip: '192.0.2.75', reporterEmail: `reporter-${tag}@example.invalid`, identityHash: `identity-${tag}` };
    const otherRecipient = { ...mine, ip: '192.0.2.74', identityHash: `other-identity-${tag}` };
    await enforceReportLimits(mine);
    await enforceReportLimits(otherRecipient);

    expect(await releaseDuplicateReportClaim({ reporterEmail: mine.reporterEmail, identityHash: mine.identityHash })).toBe(true);
    await expect(enforceReportLimits(otherRecipient)).rejects.toMatchObject({ code: 'duplicate_report' });
  });

  it('matches the email as enforceReportLimits does: case and outer spaces do not matter', async () => {
    const tag = id();
    const input = { ip: '192.0.2.72', reporterEmail: `reporter-${tag}@example.invalid`, identityHash: `identity-${tag}` };
    await enforceReportLimits(input);
    expect(await releaseDuplicateReportClaim({ reporterEmail: `  REPORTER-${tag}@Example.Invalid `, identityHash: input.identityHash })).toBe(true);
    await expect(enforceReportLimits(input)).resolves.toBeUndefined();
  });
});
