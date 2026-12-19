// @vitest-environment node
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {GET as health} from '@/app/api/health/route';
import {EmailNotSentError,getEmailTransport,isEmailDeliveryConfigured,sendEmail} from '@/lib/idempotent-email';
const message={from:'LedgerHound <noreply@ledgerhound.vip>',to:'buyer@example.invalid',subject:'Report ready',html:'<p>Download: https://signed.example/report.pdf</p>'};
const reply=(status:number,body:unknown)=>new Response(JSON.stringify(body),{status});
beforeEach(()=>{process.env.EMAIL_TRANSPORT='mailhub';process.env.MAILHUB_API_KEY='mh_test';process.env.MAILHUB_API_URL='https://mailhub.example';process.env.MAILHUB_TIMEOUT_MS='1000';});
afterEach(()=>{vi.unstubAllGlobals();vi.unstubAllEnvs();vi.restoreAllMocks();delete process.env.MAILHUB_API_URL;delete process.env.MAILHUB_TIMEOUT_MS;delete process.env.APP_ENV;delete process.env.PLATFORM_ENV;process.env.EMAIL_TRANSPORT='mailhub';});
describe('MailHub-only transport',()=>{
 it('maps the frozen payload, key, from, recipient, reply-to and attachment bytes',async()=>{
  const wire=vi.fn(async()=>reply(202,{id:'mail_1',status:'QUEUED'}));vi.stubGlobal('fetch',wire);
  expect(await sendEmail({...message,replyTo:'contact@ledgerhound.vip',attachments:[{filename:'steps.md',content:Buffer.from('# Steps')}]},'same-key')).toBe('sent');
  const [url,init]=wire.mock.calls[0] as unknown as [string,RequestInit];expect(url).toBe('https://mailhub.example/api/v1/emails');expect(init.headers).toMatchObject({Authorization:'Bearer mh_test','Idempotency-Key':'same-key'});
  expect(JSON.parse(String(init.body))).toMatchObject({from:'noreply@ledgerhound.vip',to:['buyer@example.invalid'],replyTo:'contact@ledgerhound.vip',messageCategory:'transactional',attachments:[{filename:'steps.md',contentType:'text/markdown',content:Buffer.from('# Steps').toString('base64')}]});
 });
 it('keeps an exact download link when sending a link-only oversized message',async()=>{
  const wire=vi.fn(async()=>reply(202,{id:'mail_2'}));vi.stubGlobal('fetch',wire);
  await sendEmail({...message,attachments:[{filename:'large.pdf',content:Buffer.alloc(10*1024*1024+1)}]},'big',{requiredLink:'https://signed.example/report.pdf'});
  const body=JSON.parse(String((wire.mock.calls[0] as unknown as [string,RequestInit])[1].body));expect(body.attachments).toBeUndefined();expect(body.html).toContain('https://signed.example/report.pdf');
 });
 it('refuses a different footer URL as the required download link before dispatch',async()=>{
  const wire=vi.fn();vi.stubGlobal('fetch',wire);await expect(sendEmail({...message,attachments:[{filename:'large.pdf',content:Buffer.alloc(10*1024*1024+1)}]},'big',{requiredLink:'https://signed.example/other.pdf'})).rejects.toMatchObject({code:'attachment_too_large_no_download_link'});expect(wire).not.toHaveBeenCalled();
 });
 it('handles suppression without fallback or a second request',async()=>{const wire=vi.fn(async()=>reply(422,{code:'suppressed_recipient'}));vi.stubGlobal('fetch',wire);expect(await sendEmail(message,'key')).toBe('suppressed');expect(wire).toHaveBeenCalledTimes(1);});
 it('rejects a MailHub idempotency conflict instead of marking a different payload delivered',async()=>{const wire=vi.fn(async()=>reply(409,{code:'idempotency_key_conflict'}));vi.stubGlobal('fetch',wire);await expect(sendEmail(message,'key')).rejects.toMatchObject({code:'idempotency_key_conflict'});expect(wire).toHaveBeenCalledTimes(1);});
 it('accepts an identical MailHub replay with HTTP202 and the original email id',async()=>{const wire=vi.fn(async()=>reply(202,{id:'same_email',status:'queued'}));vi.stubGlobal('fetch',wire);expect(await sendEmail(message,'key')).toBe('sent');expect(await sendEmail(message,'key')).toBe('sent');expect(wire).toHaveBeenCalledTimes(2);const calls=wire.mock.calls as unknown as [string,RequestInit][];expect(calls[1][0]).toBe(calls[0][0]);expect(calls[1][1].body).toBe(calls[0][1].body);expect(calls[1][1].headers).toEqual(calls[0][1].headers);});
 it.each([{}, {id:''}, {id:{private:'data'}}, {id:'valid',status:{private:'data'}}])('does not confirm malformed acceptance %j',async body=>{vi.stubGlobal('fetch',vi.fn(async()=>reply(202,body)));await expect(sendEmail(message,'key')).rejects.toMatchObject({code:'mailhub_response_error'});});
 it('throws on a MailHub failure without another provider or retry',async()=>{const wire=vi.fn(async()=>reply(503,{code:'temporarily_unavailable',message:'secret provider detail'}));vi.stubGlobal('fetch',wire);await expect(sendEmail(message,'key')).rejects.toBeInstanceOf(EmailNotSentError);expect(wire).toHaveBeenCalledTimes(1);});
 it('defaults to MailHub and refuses unknown/retired transports',async()=>{const wire=vi.fn(async()=>reply(202,{id:'mail_default'}));vi.stubGlobal('fetch',wire);delete process.env.EMAIL_TRANSPORT;expect(getEmailTransport()).toBe('mailhub');expect(await sendEmail(message)).toBe('sent');process.env.EMAIL_TRANSPORT='retired-provider';await expect(sendEmail(message)).rejects.toMatchObject({code:'invalid_email_transport'});expect(wire).toHaveBeenCalledTimes(1);});
 it('requires a MailHub key even if unrelated provider credentials exist',()=>{delete process.env.MAILHUB_API_KEY;expect(isEmailDeliveryConfigured()).toBe(false);});
 it('bounds a stalled request and never falls back',async()=>{process.env.MAILHUB_TIMEOUT_MS='5';const wire=vi.fn(()=>new Promise<Response>(()=>{}));vi.stubGlobal('fetch',wire);await expect(sendEmail(message)).rejects.toMatchObject({code:'mailhub_timeout'});expect(wire).toHaveBeenCalledTimes(1);});
 it('keeps local log mode isolated and production readiness closed',async()=>{
  const wire=vi.fn();vi.stubGlobal('fetch',wire);process.env.EMAIL_TRANSPORT='log';expect(await sendEmail(message)).toBe('logged');expect(wire).not.toHaveBeenCalled();
  vi.stubEnv('NODE_ENV','production');for(const name of ['STRIPE_SECRET_KEY','STRIPE_WEBHOOK_SECRET','AWS_ACCESS_KEY_ID','AWS_SECRET_ACCESS_KEY','AWS_S3_BUCKET','ADMIN_PASSWORD'])process.env[name]='test';vi.spyOn(console,'error').mockImplementation(()=>{});
  expect(()=>getEmailTransport()).toThrow(EmailNotSentError);expect(isEmailDeliveryConfigured()).toBe(false);expect((await health()).status).toBe(503);
 });
});
