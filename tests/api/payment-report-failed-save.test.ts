/**
 * Package 70: a payment report whose save failed must not block the person for 24 hours.
 *
 * The report route takes the 24-hour claim for "this email about this recipient" BEFORE it saves the
 * report (the claim is what stops two concurrent copies). Before this package a failed save left the
 * claim in place: nothing was stored, and every retry was refused as "already received" for a day.
 *
 * The route under test is the real one, with the real limits (in-memory backend) and the S3 stand-in.
 * Every address, email and identifier here is fictitious.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { resetS3, s3Calls, s3Faults, s3Store } from './helpers/aws-s3-mock';

vi.mock('@aws-sdk/client-s3', () => import('./helpers/aws-s3-mock'));
const mail = vi.hoisted(() => ({ sent: [] as { to: string; reportId: string }[], fail: false }));
vi.mock('@/lib/payment-safety-emails', () => ({
  sendPaymentReportVerification: async (input: { to: string; reportId: string }) => {
    if (mail.fail) throw new Error('mail transport down');
    mail.sent.push({ to: input.to, reportId: input.reportId });
  },
}));

import { POST } from '@/app/api/non-crypto-scam-database/report/route';
import { issueSubmissionSession } from '@/lib/payment-report-abuse';

process.env.AWS_S3_BUCKET ||= 'fictional-bucket';
const REPORTS = 'non-crypto-scam-database/reports/';
const IDENTITIES = 'non-crypto-scam-database/identities/';

let serial = 0;
/** A fresh person, recipient and network per test: the real limits keep their counters between tests. */
function person() {
  serial += 1;
  const tag = `${Date.now().toString(36)}${serial}`;
  return {
    ip: `198.51.100.${(serial % 250) + 1}`,
    reporterEmail: `reporter-${tag}@example.invalid`,
    paymentIdentifier: `seller-${tag}@example.invalid`,
  };
}

/** One submission as the form sends it, each with its own security session (a session allows one submit). */
async function submit(who: ReturnType<typeof person>, over: Record<string, unknown> = {}) {
  const response = await POST(new NextRequest('https://example.invalid/api/non-crypto-scam-database/report', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-forwarded-for': who.ip,
      'x-submission-token': issueSubmissionSession(who.ip),
    },
    body: JSON.stringify({
      country: 'US',
      rail: 'zelle',
      paymentIdentifier: who.paymentIdentifier,
      category: 'non_delivery_goods',
      saleChannel: 'facebook_marketplace',
      itemOrService: 'Fictitious sofa',
      amount: '300',
      currency: 'USD',
      description: 'A fictitious report used by the tests: the seller took the payment for a sofa and stopped answering.',
      reporterEmail: who.reporterEmail,
      locale: 'en',
      evidenceTypes: [],
      evidenceFiles: [],
      ...over,
    }),
  }));
  return { status: response.status, body: await response.json() as Record<string, unknown> };
}

const storedReports = () => Array.from(s3Store.keys()).filter((key) => key.startsWith(REPORTS));
const s3Failure = (name: string, status?: number) =>
  Object.assign(new Error(name), { name, ...(status ? { $metadata: { httpStatusCode: status, attempts: 1 } } : {}) });
const isReportPut = (command: string, input: Record<string, unknown>) =>
  command === 'PutObjectCommand' && String(input.Key).startsWith(REPORTS);
const isReportGet = (command: string, input: Record<string, unknown>) =>
  command === 'GetObjectCommand' && String(input.Key).startsWith(REPORTS);
/** A fault that applies to the first matching command only. */
function once(match: (command: string, input: Record<string, unknown>) => boolean, make: (input: Record<string, unknown>) => Error) {
  let used = false;
  s3Faults.push((command, input) => {
    if (used || !match(command, input)) return null;
    used = true;
    return make(input);
  });
}

beforeEach(() => {
  resetS3();
  mail.sent.length = 0;
  mail.fail = false;
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

describe('payment report: what is unchanged', () => {
  it('saves one report, sends the verification email, and refuses the same email about the same recipient for 24 hours', async () => {
    const who = person();
    const first = await submit(who);
    expect(first.status).toBe(200);
    expect(first.body.verificationEmailSent).toBe(true);
    expect(storedReports()).toEqual([`${REPORTS}${first.body.reportId}.json`]);
    expect(mail.sent).toEqual([{ to: who.reporterEmail, reportId: first.body.reportId }]);

    const second = await submit(who);
    expect(second.status).toBe(429);
    expect(second.body.code).toBe('duplicate_report');
    // A refused duplicate does not free the claim of the report that holds it.
    const third = await submit(who);
    expect(third.body.code).toBe('duplicate_report');
    expect(storedReports()).toHaveLength(1);
  });

  it('keeps the claim when the report is saved and only the email fails', async () => {
    const who = person();
    mail.fail = true;
    const first = await submit(who);
    expect(first.status).toBe(200);
    expect(first.body.verificationEmailSent).toBe(false);
    expect(typeof first.body.reportId).toBe('string');
    mail.fail = false;
    expect((await submit(who)).body.code).toBe('duplicate_report');
    expect(storedReports()).toHaveLength(1);
  });
});

describe('payment report: a save that failed', () => {
  it('stores nothing, says so with its own code, and lets the same person send again', async () => {
    const who = person();
    once(isReportPut, () => s3Failure('AccessDenied', 403));
    const failed = await submit(who);
    expect(failed.status).toBe(503);
    expect(failed.body).toEqual({ error: 'Failed to submit report', code: 'report_not_saved', canRetry: true });
    expect(storedReports()).toEqual([]);
    expect(mail.sent).toEqual([]);

    // Before package 70 this retry was refused as duplicate_report for 24 hours.
    const retry = await submit(who);
    expect(retry.status).toBe(200);
    expect(storedReports()).toEqual([`${REPORTS}${retry.body.reportId}.json`]);
    expect(mail.sent).toEqual([{ to: who.reporterEmail, reportId: retry.body.reportId }]);
    // The retry holds the claim as any saved report does.
    expect((await submit(who)).body.code).toBe('duplicate_report');
    expect(storedReports()).toHaveLength(1);
  });

  it('confirms that nothing was stored by reading the report key, and reads nothing else for that', async () => {
    const who = person();
    once(isReportPut, () => s3Failure('SlowDown', 503));
    await submit(who);
    const afterPut = s3Calls.slice(s3Calls.findIndex((call) => call.command === 'PutObjectCommand') + 1);
    const failedKey = String(s3Calls.find((call) => call.command === 'PutObjectCommand')!.input.Key);
    expect(afterPut.map((call) => [call.command, call.input.Key])).toEqual([['GetObjectCommand', failedKey]]);
  });

  it('treats a write whose answer was lost, but which is in storage, as saved', async () => {
    const who = person();
    // The object arrives in storage and the answer is lost on the way back.
    once(isReportPut, (input) => {
      s3Store.set(String(input.Key), { body: String(input.Body), modified: new Date(), input, etag: '"lost-answer"' });
      return s3Failure('TimeoutError');
    });
    const first = await submit(who);
    expect(first.status).toBe(200);
    expect(storedReports()).toEqual([`${REPORTS}${first.body.reportId}.json`]);
    expect(mail.sent).toEqual([{ to: who.reporterEmail, reportId: first.body.reportId }]);
    // Saved, so the claim stays: no second record.
    expect((await submit(who)).body.code).toBe('duplicate_report');
    expect(storedReports()).toHaveLength(1);
  });

  it('a 404 after a timeout does not release a PUT which commits later', async () => {
    const who = person();
    let pending: Record<string, unknown> | undefined;
    once(isReportPut, input => { pending = input; return s3Failure('TimeoutError'); });
    const unknown = await submit(who);
    expect(unknown.status).toBe(500);
    expect(unknown.body.code).toBe('report_save_unknown');
    expect(storedReports()).toEqual([]);
    s3Store.set(String(pending!.Key), { body:String(pending!.Body),modified:new Date(),input:pending!,etag:'"late-write"' });
    expect((await submit(who)).body.code).toBe('duplicate_report');
    expect(storedReports()).toHaveLength(1);
  });

  it.each([
    s3Failure('InternalError',500), s3Failure('SlowDown',503),
    Object.assign(s3Failure('AccessDenied',403), { $metadata:{httpStatusCode:403,attempts:2} }),
    Object.assign(s3Failure('AccessDenied',403), { $metadata:{httpStatusCode:403} }),
    s3Failure('UnexpectedError',400),
  ])('keeps the claim after an absent read with an ambiguous PUT: %s', async error => {
    const who=person();once(isReportPut,()=>error);
    expect((await submit(who)).body.code).toBe('report_save_unknown');
    expect((await submit(who)).body.code).toBe('duplicate_report');
  });

  it('keeps the claim when it cannot tell whether the report was stored', async () => {
    const who = person();
    once(isReportPut, () => s3Failure('TimeoutError'));
    once(isReportGet, () => s3Failure('TimeoutError'));
    const unknown = await submit(who);
    expect(unknown.status).toBe(500);
    expect(unknown.body).toEqual({ error: 'Failed to submit report', code: 'report_save_unknown' });
    // Not known to be absent: a retry could make a second record, so it stays refused (as before package 70).
    expect((await submit(who)).body.code).toBe('duplicate_report');
  });

  it('keeps the claim when the key holds something that is not this report', async () => {
    const who = person();
    once(isReportPut, (input) => {
      s3Store.set(String(input.Key), { body: JSON.stringify({ id: 'SOMETHING-ELSE' }), modified: new Date(), input: {}, etag: '"other"' });
      return s3Failure('TimeoutError');
    });
    const unknown = await submit(who);
    expect(unknown.status).toBe(500);
    expect(unknown.body.code).toBe('report_save_unknown');
    expect(mail.sent).toEqual([]);
    expect((await submit(who)).body.code).toBe('duplicate_report');
  });

  it('answers a failed save without the person\'s data or storage details', async () => {
    const who = person();
    once(isReportPut, () => s3Failure('AccessDenied', 403));
    const failed = await submit(who);
    const text = JSON.stringify(failed.body);
    for (const secret of [who.reporterEmail, who.paymentIdentifier, 'AccessDenied', 'fictional-bucket', 'reports/']) {
      expect(text).not.toContain(secret);
    }
  });

  it('does not fail a saved report when the recipient summary cannot be read afterwards', async () => {
    const who = person();
    once((command, input) => command === 'GetObjectCommand' && String(input.Key).startsWith(IDENTITIES), () => s3Failure('InternalError', 500));
    // Before package 70: the report was stored, the answer was 500, no email went out and the retry was refused.
    const first = await submit(who);
    expect(first.status).toBe(200);
    expect(storedReports()).toEqual([`${REPORTS}${first.body.reportId}.json`]);
    expect(mail.sent).toEqual([{ to: who.reporterEmail, reportId: first.body.reportId }]);
    expect((first.body.identity as Record<string, unknown>).publicLevel).toBe('private_intake');
    expect(JSON.stringify(first.body)).not.toContain(who.paymentIdentifier);
  });

  it('frees only the claim of the failed attempt: another person about the same recipient is not affected', async () => {
    const first = person();
    const other = { ...person(), paymentIdentifier: first.paymentIdentifier };
    expect((await submit(other)).status).toBe(200);
    once(isReportPut, () => s3Failure('AccessDenied', 403));
    expect((await submit(first)).body.code).toBe('report_not_saved');
    // The other person's saved report still holds its own claim.
    expect((await submit(other)).body.code).toBe('duplicate_report');
    expect((await submit(first)).status).toBe(200);
    expect(storedReports()).toHaveLength(2);
  });

  it('still counts a failed attempt against the daily limit of the email', async () => {
    const who = person();
    for (let attempt = 0; attempt < 3; attempt += 1) {
      once(isReportPut, () => s3Failure('AccessDenied', 403));
      expect((await submit(who)).body.code).toBe('report_not_saved');
    }
    const fourth = await submit(who);
    expect(fourth.status).toBe(429);
    expect(fourth.body.code).toBe('email_day_limit');
    expect(storedReports()).toEqual([]);
  });
});
