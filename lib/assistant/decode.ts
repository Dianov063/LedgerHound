import type { Receipt, Result, SearchMatch } from './script';
import { PAYMENT_RAIL_OPTIONS } from '@/lib/payment-report-fields';
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const strings = (v: unknown): v is string[] => Array.isArray(v) && v.every(x => typeof x === 'string');
export function decodeSearch(value: unknown): Result {
  if (!object(value) || typeof value.matched !== 'boolean' || !Array.isArray(value.identities) || value.matched !== (value.identities.length > 0)) throw new Error('malformed');
  const matches: SearchMatch[] = value.identities.map(v => {
    if (!object(v) || v.publicEligible !== true || v.publicationPaused === true || typeof v.identityHash !== 'string' || !/^[a-f0-9]{64}$/.test(v.identityHash) || typeof v.identityMask !== 'string' || typeof v.country !== 'string' || !PAYMENT_RAIL_OPTIONS.some(o => o.value === v.rail) || !Number.isSafeInteger(v.reportCount) || Number(v.reportCount) < 1) throw new Error('malformed');
    return { identityHash: v.identityHash, identityMask: v.identityMask, country: v.country, rail: v.rail as string, reportCount: Number(v.reportCount) };
  });
  return { kind: 'recipient', matches };
}
export function decodeCrypto(value: unknown): Result {
  if (!object(value) || typeof value.isFlagged !== 'boolean' || typeof value.incomplete !== 'boolean' || !Array.isArray(value.sources) || !strings(value.unavailableSources) || value.incomplete !== (value.unavailableSources.length > 0) || value.isFlagged !== (value.sources.length > 0)) throw new Error('malformed');
  const sources = value.sources.map(v => { if (!object(v) || typeof v.source !== 'string' || typeof v.label !== 'string') throw new Error('malformed'); return `${v.source}: ${v.label}`; });
  return { kind: 'crypto', flagged: value.isFlagged, incomplete: value.incomplete, sources, unavailable: value.unavailableSources };
}
export function decodeReceipt(value: unknown): Receipt {
  if (!object(value) || typeof value.reportId !== 'string' || !/^[A-Z0-9]{6,20}-[A-Z0-9]{1,10}$/.test(value.reportId) || value.verificationRequired !== true || typeof value.verificationEmailSent !== 'boolean') throw new Error('malformed');
  return { reportId: value.reportId, verificationEmailSent: value.verificationEmailSent };
}
export class ApiFailure extends Error {
  constructor(public status: number, public code: string, public canRetry = false) { super(code); }
}
export async function jsonResponse(response: Response): Promise<unknown> {
  let value: unknown;
  try { value = await response.json(); } catch { throw new ApiFailure(response.status, 'unavailable'); }
  if (!response.ok) {
    const code = object(value) && typeof value.code === 'string' ? value.code : response.status === 429 ? 'limited' : response.status === 403 ? 'session' : response.status === 400 ? 'invalid' : 'unavailable';
    throw new ApiFailure(response.status, code, object(value) && value.canRetry === true);
  }
  return value;
}
