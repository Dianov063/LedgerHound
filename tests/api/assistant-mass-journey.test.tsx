/** 100 complete launcher → inputs → report → verification/moderation → search journeys.
 * Only external boundaries are replaced: CAPTCHA, email and S3. No production access.
 */
import { afterAll, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { NextRequest } from 'next/server';
import { webcrypto } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import en from '@/messages/en.json';
import ru from '@/messages/ru.json';
import es from '@/messages/es.json';
import fr from '@/messages/fr.json';
import ar from '@/messages/ar.json';
import zh from '@/messages/zh.json';

const harness = vi.hoisted(() => {
  // Set before application modules initialize clients. All credentials are fictional.
  const environment = {...process.env};
  for (const key of Object.keys(process.env)) if (/UPSTASH|STRIPE|MAILHUB|RESEND|SMTP|AWS_|TURNSTILE|ADMIN_PASSWORD/.test(key)) delete process.env[key];
  process.env.AWS_S3_BUCKET = 'assistant-100-fictional-only';
  process.env.AWS_ACCESS_KEY_ID = 'QATESTKEY';
  process.env.AWS_SECRET_ACCESS_KEY = 'fictional-local-only';
  process.env.ADMIN_PASSWORD = 'fictional-local-admin';
  process.env.TURNSTILE_SECRET_KEY = 'fictional-local-turnstile';
  process.env.NEXT_PUBLIC_SITE_URL = 'https://example.invalid';
  return { controller: null as unknown, mail: [] as {to:string;reportId:string;token:string}[], failMail: false, environment };
});
vi.mock('@aws-sdk/client-s3', () => import('./helpers/aws-s3-mock'));
vi.mock('@/lib/payment-safety-emails', () => ({
  sendPaymentReportVerification: vi.fn(async (message: {to:string;reportId:string;token:string}) => {
    if (harness.failMail) throw new Error('fictional mail outage');
    harness.mail.push(message);
  }), sendPaymentCorrectionResolution: vi.fn(),
}));
vi.mock('@/lib/assistant/controller', async importOriginal => {
  const original = await importOriginal<typeof import('@/lib/assistant/controller')>();
  return {...original, getAssistantController: () => harness.controller};
});
vi.mock('next/navigation', () => ({usePathname: () => '/'}));
// Replace only Next's lazy loader; the actual Panel and Conversation are rendered.
vi.mock('next/dynamic', async () => {
  const Panel = (await import('@/components/assistant/AssistantPanel')).default;
  return {default: () => Panel};
});
vi.mock('@/components/TurnstileWidget', () => ({default: ({onToken}:{onToken:(token:string)=>void}) =>
  <button onClick={() => onToken('fictional-user-solved')}>Local CAPTCHA stand-in</button>}));

import AssistantLauncher from '@/components/assistant/AssistantLauncher';
import { AssistantController } from '@/lib/assistant/controller';
import { questions } from '@/lib/assistant/script';
import { PAYMENT_RAIL_OPTIONS, CATEGORY_OPTIONS, SALE_CHANNEL_OPTIONS } from '@/lib/payment-report-fields';
import { resetS3, s3Store, s3Faults, s3Calls } from './helpers/aws-s3-mock';
import { POST as reportPost } from '@/app/api/non-crypto-scam-database/report/route';
import { POST as challengePost } from '@/app/api/non-crypto-scam-database/challenge/route';
import { GET as searchGet } from '@/app/api/non-crypto-scam-database/search/route';
import { GET as verifyGet, POST as resendPost } from '@/app/api/non-crypto-scam-database/verify-email/route';
import { GET as adminGet, POST as adminPost } from '@/app/api/non-crypto-scam-database/admin/route';
import { POST as uploadPost } from '@/app/api/non-crypto-scam-database/upload/route';
import { GET as statsGet } from '@/app/api/non-crypto-scam-database/stats/route';

const messages = {en,ru,es,fr,ar,zh};
type Locale = keyof typeof messages;
const locales = Object.keys(messages) as Locale[];
const manifest: any[] = [], results: any[] = [], requests: any[] = [];
const run = new Date().toISOString().replace(/[:.]/g,'-');
const output = resolve('qa-output/assistant-100', run);
let ip = '192.0.2.1', capturedBody: any, lastResponse: any, securityReject = false, lostResponse = false;
let activeLocale: Locale = 'en';
const a = () => messages[activeLocale].assistant;
const storedReports = () => [...s3Store.entries()].filter(([key]) => key.startsWith('non-crypto-scam-database/reports/')).map(([,v]) => JSON.parse(v.body));

function request(path:string, init:RequestInit = {}, admin=false) {
  const headers = new Headers(init.headers); headers.set('x-forwarded-for',ip);
  if (admin) headers.set('x-admin-key','fictional-local-admin');
  return new NextRequest('https://example.invalid'+path,{...init,headers});
}
async function dispatch(url:RequestInfo|URL, init:RequestInit = {}):Promise<Response> {
  const path = String(url);
  if (path === 'https://challenges.cloudflare.com/turnstile/v0/siteverify') {
    return Response.json({success:!securityReject,hostname:'example.invalid',action:'payment_report'});
  }
  if (!path.startsWith('/api/non-crypto-scam-database/')) throw new Error('External access forbidden: '+path);
  const req = request(path,init);
  let res:Response;
  if (path.endsWith('/challenge')) res = await challengePost(req);
  else if (path.endsWith('/report')) {
    capturedBody = JSON.parse(String(init.body)); res = await reportPost(req);
    lastResponse = {status:res.status,body:await res.clone().json()};
    if (lostResponse) throw new Error('fictional lost POST response');
  } else if (path.includes('/search?')) res = await searchGet(req);
  else if (path.endsWith('/verify-email')) res = await resendPost(req);
  else if (path.endsWith('/upload')) {
    // Preserve actual handler/body/file logic; jsdom FormData is not Node's HTTP serializer.
    vi.spyOn(req,'formData').mockResolvedValue(init.body as FormData); res = await uploadPost(req);
  } else throw new Error('Unmapped local route: '+path);
  requests.push({path:path.split('?')[0],status:res.status}); return res;
}
function open(locale:Locale) {
  cleanup(); sessionStorage.clear(); localStorage.clear(); activeLocale = locale;
  const c = new AssistantController({fetch:dispatch as typeof fetch,now:Date.now,session:sessionStorage,drafts:localStorage});
  harness.controller = c;
  render(<NextIntlClientProvider locale={locale} messages={messages[locale]}><AssistantLauncher/></NextIntlClientProvider>);
  fireEvent.click(screen.getByRole('button',{name:a().launcher})); return c;
}
async function begin(locale:Locale, mode:'report'|'recipient') {
  const c = open(locale);
  fireEvent.click(await screen.findByRole('button',{name:a()[mode]})); return c;
}
function answer(c:AssistantController, values:Record<string,string>) {
  let count=0;
  while(c.getSnapshot().state.phase === 'answer') {
    const state=c.getSnapshot().state, key=questions(state)[state.step];
    const input=document.querySelector('#assistant-answer') as HTMLInputElement;
    expect(input, key).not.toBeNull();
    fireEvent.change(input,{target:{value:values[key]}});
    fireEvent.click(screen.getByRole('button',{name:a().next}));
    expect(c.getSnapshot().state.error, key).toBeUndefined();
    if(++count>20) throw new Error('Conversation did not advance');
  }
  expect(c.getSnapshot().state.phase).toBe('review');
}
async function send(c:AssistantController) {
  expect(screen.getByRole('button',{name:a().send})).toBeDisabled();
  fireEvent.click(screen.getByRole('button',{name:'Local CAPTCHA stand-in'}));
  fireEvent.click(screen.getByRole('button',{name:a().send}));
  await waitFor(() => expect(['result','review','unknown']).toContain(c.getSnapshot().state.phase),{timeout:15000});
}
function fields(n:number) {
  const group=Math.floor(n/5), rail=PAYMENT_RAIL_OPTIONS[group%15].value;
  const country=rail==='iban'?'DE':['US','GB','CA','FR','DE','ES','AU','BR','IN','OTHER'][group%10];
  const identifier=['phone','zelle','apple_cash'].includes(rail)?`+1202555${String(1000+group)}`:
    rail==='iban'?`DE89${String(370400440532013000+group).padStart(18,'0')}`:
    rail==='bank_account'?String(9100000000+group):['email','paypal'].includes(rail)?`recipient-${group}@example.invalid`:
    rail==='marketplace_profile'?`https://shop-${group}.example.invalid/profile`:`qa_recipient_${group}`;
  return {country,rail,paymentIdentifier:identifier,paymentMethodDetails:'Fictional payment channel',
    category:CATEGORY_OPTIONS[n%8].value,categoryDetails:'Fictional incident category',
    saleChannel:SALE_CHANNEL_OPTIONS[n%11].value,saleChannelDetails:'Fictional sale channel',
    itemOrService:`QA-${n} fictional service`,amount:n%4===0?'':n%9===0?'0':`${100+n}.25`,
    currency:['USD','EUR','GBP','CAD','JPY'][n%5],incidentDate:`2026-11-${String(1+n%28).padStart(2,'0')}`,
    description:n%17===0?`QA-${n} `+'Ж'.repeat(4994-String(n).length):
      `QA-${n}: This is a fictional test complaint, not a real allegation. `+
      ['Товар не доставлен, продавец не отвечает. ','A promised service was not delivered. ','No recibí el producto anunciado. ',
       'Le service promis n’a pas été fourni. ','لم تصل السلعة المتفق عليها. ','约定的商品未送达。'][n%6].repeat(4),
    reporterEmail:`qa-person-${n}@example.invalid`};
}
async function searchThroughLauncher(f:Record<string,string>, locale:Locale, expected:number) {
  const c=await begin(locale,'recipient');
  answer(c,{searchRail:f.rail,searchCountry:f.country,paymentIdentifier:f.paymentIdentifier});
  fireEvent.click(screen.getByRole('button',{name:a().check}));
  await waitFor(() => expect(c.getSnapshot().state.phase).toBe('result'));
  const result=c.getSnapshot().state.result;
  expect(result?.kind).toBe('recipient');
  if(result?.kind!=='recipient') throw new Error('Wrong search result');
  expect(result.matches).toHaveLength(expected>=3?1:0);
  if(expected>=3) expect(result.matches[0].reportCount).toBe(expected);
  return result.matches;
}

afterAll(() => {
  cleanup();
  const beforeCleanup=s3Store.size;
  const reconciliation={run,scope:'isolated component-to-real-route integration; no external requests',
    sourceSha:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),manifest,results,requests,
    reports:storedReports(),objectsBeforeCleanup:beforeCleanup,mailStandInCount:harness.mail.length};
  resetS3();
  mkdirSync(output,{recursive:true});
  writeFileSync(resolve(output,'reconciliation.json'),JSON.stringify({...reconciliation,objectsAfterCleanup:s3Store.size},null,2));
  vi.unstubAllGlobals();
  for (const key of Object.keys(process.env)) if (!(key in harness.environment)) delete process.env[key];
  Object.assign(process.env,harness.environment);
});

it('100 different complaints through the actual launcher and dialog, with persistence, gates, moderation, search and cleanup',async()=>{
  resetS3(); Element.prototype.scrollIntoView=vi.fn(); vi.stubGlobal('fetch',dispatch);
  vi.stubGlobal('crypto',webcrypto);
  const unauthorized=await adminGet(request('/api/non-crypto-scam-database/admin'));
  expect(unauthorized.status).toBe(401);
  for(let n=0;n<100;n++) {
    ip=`192.0.${Math.floor(n/250)}.${n%250+1}`;
    const f=fields(n), locale=locales[n%6], c=await begin(locale,'report');
    answer(c,f);
    if(n%4===0) {
      const type=['application/pdf','image/png','image/jpeg','image/webp'][Math.floor(n/4)%4];
      const bytes=new TextEncoder().encode(`Fictional evidence QA-${n}`);
      const file=new File([bytes],`qa-${n}.fixture`,{type});
      Object.defineProperty(file,'arrayBuffer',{value:async()=>bytes.buffer});
      fireEvent.change(document.querySelector('#assistant-files')!,{target:{files:[file]}});
    }
    await send(c);
    expect(c.getSnapshot().state.phase,JSON.stringify(lastResponse)).toBe('result');
    const receipt=c.getSnapshot().state.result;
    if(receipt?.kind!=='receipt') throw new Error('No receipt');
    const id=receipt.receipt.reportId, stored=storedReports().find(r=>r.id===id);
    expect(stored).toMatchObject({country:f.country,rail:f.rail,category:f.category,saleChannel:f.saleChannel,
      itemOrService:f.itemOrService,currency:f.currency,incidentDate:f.incidentDate,description:f.description.trim(),
      reporterEmail:f.reporterEmail,status:'pending'});
    expect(stored.amount).toBe(f.amount===''?undefined:Number(f.amount));
    expect(stored.evidenceFiles).toHaveLength(n%4===0?1:0);
    expect(stored.reporterEmailVerifiedAt).toBeUndefined();
    expect(screen.getByText(id,{exact:true})).toBeInTheDocument();
    const count=storedReports().length;
    // A rapid second send cannot issue another report from the receipt state.
    await c.send('fictional-user-solved',locale); expect(storedReports()).toHaveLength(count);
    const entry={n,group:Math.floor(n/5),locale,fields:f,ip,reportId:id,payload:capturedBody};
    manifest.push(entry); results.push({n,stored:true,uiReceipt:true,duplicateClientSendPrevented:true,attachment:n%4===0});
  }
  expect(storedReports()).toHaveLength(100);
  expect(new Set(manifest.map(r=>r.reportId)).size).toBe(100);
  expect(harness.mail).toHaveLength(100);
  expect((await statsGet()).status).toBe(200);
  expect((await (await statsGet()).json()).totalReports).toBe(0);
  // All 100 remain invisible before verification/moderation, including through broad search.
  for(const entry of manifest) {
    ip=entry.ip;
    const r=await searchGet(request('/api/non-crypto-scam-database/search?'+new URLSearchParams({
      country:entry.fields.country,rail:entry.fields.rail,paymentIdentifier:entry.fields.paymentIdentifier})));
    expect(await r.json()).toMatchObject({matched:false,identities:[]});
  }
  const first=manifest[0]; ip=first.ip;
  const unverified=await adminPost(request('/api/non-crypto-scam-database/admin',{method:'POST',
    body:JSON.stringify({action:'updateReportStatus',reportId:first.reportId,status:'accepted'})},true));
  expect(unverified.status).toBe(500); expect(storedReports()[0].status).toBe('pending');
  for(const entry of manifest) {
    ip=entry.ip; const pos=entry.n%5, mode=entry.group%4;
    const status=mode===0?'accepted':mode===1?(pos<3?'accepted':pos===3?'rejected':'pending'):
      mode===2?(pos<2?'accepted':'pending'):'rejected';
    if(status!=='pending') {
      const email=harness.mail.find(m=>m.reportId===entry.reportId)!;
      const verified=await verifyGet(request('/api/non-crypto-scam-database/verify-email?token='+encodeURIComponent(email.token)));
      expect(verified.status).toBe(307); expect(verified.headers.get('location')).toContain('emailVerified=1');
      const replay=await verifyGet(request('/api/non-crypto-scam-database/verify-email?token='+encodeURIComponent(email.token)));
      expect(replay.headers.get('location')).toContain('emailVerificationError=1');
      const accepted=await adminPost(request('/api/non-crypto-scam-database/admin',{method:'POST',
        body:JSON.stringify({action:'updateReportStatus',reportId:entry.reportId,status})},true));
      expect(accepted.status).toBe(200);
    }
    results[entry.n].finalStatus=status;
  }
  for(const entry of manifest) {
    ip=entry.ip;
    const expected=[5,3,2,0][entry.group%4];
    await searchThroughLauncher(entry.fields,entry.locale,expected);
    results[entry.n].searchPassed=true;
  }
  const snapshot=await (await adminGet(request('/api/non-crypto-scam-database/admin',{},true))).json();
  expect(snapshot.reports).toHaveLength(100);
  expect(snapshot.reports.filter((r:any)=>r.status==='accepted')).toHaveLength(50);
  expect(snapshot.reports.filter((r:any)=>r.status==='rejected')).toHaveLength(30);
  expect(snapshot.reports.filter((r:any)=>r.status==='pending')).toHaveLength(20);
  const stats=await (await statsGet()).json();
  expect(stats).toMatchObject({totalReports:50,totalIdentities:15,publicEligibleIdentities:10,indexedEligibleIdentities:5});
  ip='198.51.100.201';
  const publicRes=await searchGet(request('/api/non-crypto-scam-database/search'));
  const publicBody=await publicRes.json(); expect(publicBody.identities).toHaveLength(10);
  const publicText=JSON.stringify(publicBody);
  for(const e of manifest) {expect(publicText).not.toContain(e.fields.reporterEmail);expect(publicText).not.toContain(e.fields.description);}
  expect(publicText).not.toMatch(/reporterFingerprint|reporterNetworkFingerprint|privateIdentifier|evidenceFiles/);
  // Representative all-country/all-method search uses the same real controller and route.
  const broad=await begin('ru','recipient'); answer(broad,{searchRail:'all',searchCountry:'all',paymentIdentifier:manifest[0].fields.paymentIdentifier});
  fireEvent.click(screen.getByRole('button',{name:a().check}));
  await waitFor(()=>expect(broad.getSnapshot().state.phase).toBe('result'));
  const broadResult=broad.getSnapshot().state.result;
  expect(broadResult?.kind==='recipient' && broadResult.matches.some(m=>m.reportCount===5)).toBe(true);
  results.push({aggregateStats:stats,publicPrivacyChecked:true,broadSearchPassed:true,
    realChallengeCalls:requests.filter(r=>r.path.endsWith('/challenge')).length,
    realReportCalls:requests.filter(r=>r.path.endsWith('/report')).length,
    conditionalStoreOperations:s3Calls.filter(c=>c.input.IfMatch||c.input.IfNoneMatch).length});
},180000);

it('refuses duplicate reports and reused sessions through the actual protection code',async()=>{
  const f=fields(0); ip='198.51.100.41';
  const c=await begin('ru','report'); answer(c,f);
  const before=storedReports().length; await send(c);
  expect(c.getSnapshot().state).toMatchObject({phase:'review',error:'duplicate'});
  expect(storedReports()).toHaveLength(before);
  const challenge=await challengePost(request('/api/non-crypto-scam-database/challenge',{method:'POST',body:JSON.stringify({token:'local'})}));
  const token=(await challenge.json()).submissionToken;
  const init={method:'POST',headers:{'x-submission-token':token},body:JSON.stringify({...fields(120),amount:12})};
  const one=await reportPost(request('/api/non-crypto-scam-database/report',init)); expect(one.status).toBe(200);
  const two=await reportPost(request('/api/non-crypto-scam-database/report',init));
  expect(two.status).toBe(409); expect(await two.json()).toMatchObject({code:'submission_session_used'});
  results.push({duplicateRefused:true,reusedSessionRefused:true});
});

it('CAPTCHA refusal saves nothing; email failure can resend without creating a second complaint',async()=>{
  ip='198.51.100.42'; let c=await begin('en','report'); answer(c,fields(121));
  securityReject=true; const before=storedReports().length; await send(c); securityReject=false;
  expect(c.getSnapshot().state.phase).toBe('review'); expect(storedReports()).toHaveLength(before);
  harness.failMail=true; await send(c); harness.failMail=false;
  expect(c.getSnapshot().state.result).toMatchObject({kind:'receipt',receipt:{verificationEmailSent:false}});
  expect(storedReports()).toHaveLength(before+1);
  fireEvent.click(screen.getByRole('button',{name:a().resend}));
  await waitFor(()=>expect(c.getSnapshot().resend).toBe('sent'));
  expect(storedReports()).toHaveLength(before+1);
  results.push({captchaRefusalSavedNothing:true,resendCreatedNoDuplicate:true});
});

it('lost POST response remains unknown, does not silently resubmit, and keeps the saved complaint',async()=>{
  ip='198.51.100.43'; const c=await begin('fr','report'); answer(c,fields(122));
  const before=storedReports().length; lostResponse=true; await send(c); lostResponse=false;
  expect(c.getSnapshot().state.phase).toBe('unknown'); expect(storedReports()).toHaveLength(before+1);
  const postCount=requests.filter(r=>r.path.endsWith('/report')).length;
  await c.send('fictional-user-solved','fr');
  expect(requests.filter(r=>r.path.endsWith('/report'))).toHaveLength(postCount);
  expect(screen.queryByRole('button',{name:a().send})).toBeNull();
  results.push({lostPostResponseRetainsComplaint:true,noAutomaticRetry:true});
});

it('storage failure is not reported as a saved complaint; search failure is not reported as no match',async()=>{
  ip='198.51.100.44'; const c=await begin('es','report'); answer(c,fields(123));
  const before=storedReports().length;
  s3Faults.push((command,input)=>command==='PutObjectCommand' && String(input.Key).includes('/reports/')?
    Object.assign(new Error('fictional store unavailable'),{name:'AccessDenied',$metadata:{httpStatusCode:403}}):null);
  await send(c); s3Faults.length=0;
  expect(storedReports()).toHaveLength(before); expect(c.getSnapshot().state.phase).not.toBe('result');
  const check=await begin('ar','recipient'); answer(check,{searchRail:'all',searchCountry:'all',paymentIdentifier:'qa_recipient_1'});
  s3Faults.push((command)=>command==='GetObjectCommand'?Object.assign(new Error('fictional read failure'),{name:'ServiceUnavailable',$metadata:{httpStatusCode:503}}):null);
  fireEvent.click(screen.getByRole('button',{name:a().check}));
  await waitFor(()=>expect(check.getSnapshot().state).toMatchObject({phase:'review',error:'checkFailed'}));
  s3Faults.length=0;
  expect(screen.queryByText(a().noMatch,{exact:true})).toBeNull();
  results.push({writeFailureNotSaved:true,readFailureNotClean:true});
});
