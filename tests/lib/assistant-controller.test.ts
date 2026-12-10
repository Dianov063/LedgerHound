import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { webcrypto } from 'node:crypto';
import { File as NodeFile } from 'node:buffer';
import { AssistantController, SESSION_KEY, SESSION_TTL } from '@/lib/assistant/controller';
import { questions } from '@/lib/assistant/script';
import { REPORT_DRAFT_STORAGE_KEY } from '@/lib/payment-report-draft';
// Fixtures are separate from test modules so importing them never registers tests twice.
const answers: Record<string,string> = { country:'US',rail:'paypal',paymentIdentifier:'seller@example.invalid',category:'fake_service',saleChannel:'direct_website',itemOrService:'Fictional service',amount:'123.45',currency:'USD',incidentDate:'2026-11-20',description:'A fictitious service was promised. The payment was sent, but nothing was delivered and the seller stopped responding.',reporterEmail:'owner@example.invalid',searchRail:'all',searchCountry:'all',address:'0x'+'1'.repeat(40) };
class MemoryStorage implements Storage { private data = new Map<string,string>(); get length(){return this.data.size;} clear(){this.data.clear();} getItem(k:string){return this.data.get(k)??null;} key(i:number){return [...this.data.keys()][i]??null;} removeItem(k:string){this.data.delete(k);} setItem(k:string,v:string){this.data.set(k,v);} }
const ok=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status});
const receipt={reportId:'MJK12345-ABC123',verificationRequired:true,verificationEmailSent:true};
let session:MemoryStorage,drafts:MemoryStorage,now:number;
function make(fetcher: (url:string,init?:RequestInit)=>Promise<Response>) {return new AssistantController({fetch:vi.fn((u,i)=>fetcher(String(u),i)) as typeof fetch,now:()=>now,session,drafts});}
function fill(c:AssistantController,mode:'report'|'crypto'|'recipient'='report') {c.hydrate();c.dispatch({type:'start',mode});let count=0;while(c.getSnapshot().state.phase==='answer'){const s=c.getSnapshot().state;c.dispatch({type:'answer',value:answers[questions(s)[s.step]]});if(++count>20)throw new Error('invalid fixture');}}
function deferred<T>() {let resolve!:(value:T)=>void; const promise=new Promise<T>(r=>{resolve=r;});return{promise,resolve};}
beforeEach(()=>{session=new MemoryStorage();drafts=new MemoryStorage();now=Date.now();vi.stubGlobal('crypto',webcrypto);});
afterEach(()=>vi.unstubAllGlobals());
describe('browser transport and persistence',()=>{
  it('one send for a double click; protects edits/reset; reload during POST becomes unknown; tokens never persist',async()=>{
    const held=deferred<Response>(),calls:string[]=[];
    const c=make(async u=>{calls.push(u);return u.endsWith('/challenge')?ok({submissionToken:'SECRET_SESSION',expiresIn:600}):held.promise;});fill(c);
    const send=c.send('SECRET_CAPTCHA','en');await vi.waitFor(()=>expect(c.getSnapshot().state.phase).toBe('submitting'));
    c.dispatch({type:'reset'});c.dispatch({type:'edit',key:'amount'});await c.send('other','en');expect(c.getSnapshot().state.phase).toBe('submitting');expect(calls.filter(x=>x.endsWith('/report'))).toHaveLength(1);
    expect(session.getItem(SESSION_KEY)).not.toMatch(/SECRET|submissionToken/);
    const reload=make(async()=>ok({}));reload.hydrate();expect(reload.getSnapshot().state.phase).toBe('unknown');
    held.resolve(ok(receipt));await send;expect(c.getSnapshot().state.result?.kind).toBe('receipt');expect(c.getSnapshot().state.fields.description).toBeUndefined();
    const again=make(async()=>ok({}));again.hydrate();expect(again.getSnapshot().state.result?.kind).toBe('receipt');
  });
  it.each([[{code:'report_not_saved',canRetry:true},503,'review','notSavedRetry'],[{code:'report_not_saved',canRetry:false},503,'unknown','notSavedBlocked'],[{code:'report_save_unknown'},500,'unknown','unknown'],[{code:'submission_session_used'},409,'unknown','unknown'],[{code:'duplicate_report'},429,'review','duplicate'],[{code:'duplicate_guard_unavailable'},503,'review','guardUnavailable'],...['network_hour_limit','network_day_limit','email_day_limit','identity_day_limit'].map(code=>[{code},429,'review',code]),[{code:'submission_session_expired'},403,'review','session']])('handles the server outcome %j accurately',async(body,status,phase,error)=>{
    const c=make(async u=>u.endsWith('/challenge')?ok({submissionToken:'t',expiresIn:600}):ok(body,Number(status)));fill(c);await c.send('raw','en');expect(c.getSnapshot().state).toMatchObject({phase,error});
  });
  it.each(['network','html','badReceipt'])('keeps a %s report outcome unknown without automatic retry',async fault=>{
    let posts=0;const c=make(async u=>{if(u.endsWith('/challenge'))return ok({submissionToken:'t',expiresIn:600});posts++;if(fault==='network')throw new TypeError('lost');return fault==='html'?new Response('<html>'):ok({});});fill(c);await c.send('raw','ru');expect(c.getSnapshot().state.phase).toBe('unknown');expect(posts).toBe(1);
  });
  it('resends a failed verification email using only the saved receipt, including after reload',async()=>{
    const sent:unknown[]=[];const c=make(async u=>u.endsWith('/challenge')?ok({submissionToken:'t',expiresIn:600}):ok({...receipt,verificationEmailSent:false}));fill(c);await c.send('raw','ru');
    const reload=make(async(u,i)=>{expect(u).toContain('/verify-email');sent.push(JSON.parse(String(i?.body)));return ok({sent:true});});reload.hydrate();await Promise.all([reload.resend('ru'),reload.resend('ru')]);expect(sent).toEqual([{reportId:receipt.reportId,email:answers.reporterEmail,locale:'ru'}]);expect(reload.getSnapshot().resend).toBe('sent');
    const again=make(async()=>ok({}));again.hydrate();expect(again.getSnapshot().state.result).toMatchObject({kind:'receipt',receipt:{verificationEmailSent:true}});
  });
  it('discards a delayed resend after the conversation was reset',async()=>{
    const held=deferred<Response>();const c=make(async u=>u.endsWith('/challenge')?ok({submissionToken:'t',expiresIn:600}):u.endsWith('/verify-email')?held.promise:ok({...receipt,verificationEmailSent:false}));fill(c);await c.send('raw','en');const pending=c.resend('en');c.dispatch({type:'reset'});held.resolve(ok({sent:true}));await pending;expect(c.getSnapshot().state.phase).toBe('menu');expect(c.getSnapshot().resend).toBe('idle');
  });
  it('retains successful uploads after a partial failure, then sends only the remainder',async()=>{
    // jsdom FormData only accepts jsdom Blobs; keep the Node File/arrayBuffer intact at the mocked network boundary.
    vi.stubGlobal('FormData',class { values=new Map(); set(k:string,v:unknown){this.values.set(k,v);} get(k:string){return this.values.get(k);} });
    let fail=true,uploads=0,posts=0;const names:string[]=[];
    const c=make(async(u,i)=>{
      if(u.endsWith('/challenge'))return ok({submissionToken:'t',expiresIn:600});
      if(u.endsWith('/upload')){uploads++;const file=(i?.body as FormData).get('file') as File;names.push(file.name);if(file.name==='b.png'&&fail)return ok({},503);const hash=Array.from(new Uint8Array(await webcrypto.subtle.digest('SHA-256',await file.arrayBuffer())),x=>x.toString(16).padStart(2,'0')).join('');return ok({key:`non-crypto-scam-database/evidence/${hash}.png`,fileHash:hash});}
      posts++;expect(JSON.parse(String(i?.body)).evidenceFiles).toHaveLength(2);return ok(receipt);
    });fill(c);c.setFiles([new NodeFile(['a'],'a.png',{type:'image/png'}) as unknown as File,new NodeFile(['b'],'b.png',{type:'image/png'}) as unknown as File]);
    await c.send('first','en');expect(posts).toBe(0);expect(c.getSnapshot().uploaded).toHaveLength(1);expect(c.getSnapshot().files.map(f=>f.name)).toEqual(['b.png']);
    fail=false;await c.send('second','en');expect(posts).toBe(1);expect(uploads).toBe(3);expect(names).toEqual(['a.png','b.png','b.png']);
  });
  it('rejects too many, oversized and unsupported files without uploading',()=>{
    const c=make(async()=>ok({}));fill(c);c.setFiles([new NodeFile(['x'],'x.exe',{type:'application/octet-stream'}) as unknown as File]);expect(c.getSnapshot().fileError).toBe('filesInvalid');expect(c.getSnapshot().files).toHaveLength(0);
    c.setFiles(Array.from({length:6},()=>new NodeFile(['a'],'a.png',{type:'image/png'}) as unknown as File));expect(c.getSnapshot().files).toHaveLength(0);
    c.setFiles([{name:'big.png',type:'image/png',size:10*1024*1024+1} as File]);expect(c.getSnapshot().files).toHaveLength(0);
  });
  it('refuses expired local app sessions before POST even if upload took ten minutes',async()=>{
    let posts=0;const c=make(async u=>{if(u.endsWith('/challenge')){now+=601000;return ok({submissionToken:'t',expiresIn:600});}posts++;return ok(receipt);});fill(c);
    // The timer starts when the exchange response is received; simulate expiry during a file read.
    c.setFiles([{name:'a.png',type:'image/png',size:1,arrayBuffer:async()=>{now+=601000;return new Uint8Array([1]).buffer;}} as File]);await c.send('raw','en');expect(posts).toBe(0);expect(c.getSnapshot().state.phase).toBe('review');
  });
  it('does not let a late check overwrite an edited/reset conversation and deduplicates check clicks',async()=>{
    const held=deferred<Response>();let calls=0;const c=make(async()=>{calls++;return held.promise;});fill(c,'recipient');const first=c.check();await c.check();expect(calls).toBe(1);c.dispatch({type:'reset'});held.resolve(ok({matched:false,identities:[]}));await first;expect(c.getSnapshot().state.phase).toBe('menu');
  });
  it.each([new Response('<html>'),ok({},500),ok({},429),ok({}),ok({matched:false,identities:[{}]})])('never displays an unavailable search as empty',async response=>{const c=make(async()=>response);fill(c,'recipient');await c.check();expect(c.getSnapshot().state.phase).toBe('review');expect(c.getSnapshot().state.result).toBeUndefined();});
  it('hands off exact Unicode, 5000 characters, amount and date; refuses to replace a draft without a choice',()=>{
    const c=make(async()=>ok({}));fill(c);c.dispatch({type:'edit',key:'description'});c.dispatch({type:'answer',value:'Ж'.repeat(5000)});
    drafts.setItem(REPORT_DRAFT_STORAGE_KEY,'EXISTING');expect(c.handoff(false)).toBe('exists');expect(drafts.getItem(REPORT_DRAFT_STORAGE_KEY)).toBe('EXISTING');expect(c.handoff(true)).toBe('ok');
    const draft=JSON.parse(drafts.getItem(REPORT_DRAFT_STORAGE_KEY)!);expect(draft.fields).toEqual({...c.getSnapshot().state.fields,refundRequested:false});expect(draft.fields.description).toBe('Ж'.repeat(5000));expect(draft.fields.amount).toBe('123.45');expect(draft.fields.incidentDate).toBe('2026-11-20');expect(draft.step).toBe(5);expect(draft.fields.evidenceFiles).toBeUndefined();
  });
  it('handles blocked/full storage and a failed handoff without losing the answers',()=>{
    session.setItem=()=>{throw new Error('quota');};drafts.setItem=()=>{throw new Error('quota');};const c=make(async()=>ok({}));fill(c);expect(c.getSnapshot().storageWarning).toBe(true);expect(c.handoff(false)).toBe('failed');expect(c.getSnapshot().state.fields.description).toBe(answers.description);
  });
  it.each(['{',JSON.stringify({v:2}),JSON.stringify({v:1,savedAt:0,state:{}})])('ignores malformed/versioned/expired state',raw=>{session.setItem(SESSION_KEY,raw);const c=make(async()=>ok({}));c.hydrate();expect(c.getSnapshot().state.phase).toBe('menu');});
  it('expires a valid conversation after 24 hours',()=>{const c=make(async()=>ok({}));fill(c);now+=SESSION_TTL+1;const reload=make(async()=>ok({}));reload.hydrate();expect(reload.getSnapshot().state.phase).toBe('menu');});
});
