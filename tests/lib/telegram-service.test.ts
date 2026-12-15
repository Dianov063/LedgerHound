// @vitest-environment node
import {beforeEach,expect,it,vi} from 'vitest';
import {mkdirSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {handleUpdate,actorKey,type Dependencies} from '@/lib/telegram/service';
import {initial,type State,type Reply} from '@/lib/telegram/engine';
import {copy,LOCALES} from '@/lib/telegram/copy';
import {parseState,type StateStore,type StoredState} from '@/lib/telegram/store';
import {DeliveryError} from '@/lib/telegram/transport';
import type {ActorUpdate} from '@/lib/telegram/protocol';
import {resetS3,putJson,s3Calls,s3Faults} from '../api/helpers/aws-s3-mock';
vi.mock('@aws-sdk/client-s3',()=>import('../api/helpers/aws-s3-mock'));
const rate=vi.hoisted(()=>({backend:'upstash',success:true}));
vi.mock('@upstash/redis',()=>({Redis:class{}}));
vi.mock('@upstash/ratelimit',()=>({Ratelimit:class{static fixedWindow(){return{};}async limit(){return{success:rate.success,reason:rate.backend==='memory'?'timeout':undefined};}}}));
import {search} from '@/lib/telegram/search';
import {normalizePaymentIdentifier,publicView,type PaymentRail} from '@/lib/non-crypto-scam-db';

class Memory implements StateStore {
  data=new Map<string,string>();
  async read(key:string):Promise<StoredState|null>{const raw=this.data.get(key);return raw===undefined?null:parseState(raw);}
  async cas(key:string,expected:string|null,state:State){if((this.data.get(key)||null)!==expected)return false;this.data.set(key,JSON.stringify(state));return true;}
}
function fixture(){
  const store=new Memory(),messages:{chatId:number;reply:Reply;messageId:number}[]=[],acks:unknown[]=[];
  let now=Date.now();
  const deps:Dependencies={store,search,stateSecret:'fictional-state-secret-'.repeat(3),botId:'1234567890',origin:'https://www.ledgerhound.vip',now:()=>now,
    transport:{async send(chatId,reply){const messageId=messages.length+1;messages.push({chatId,reply,messageId});return messageId;},async answer(...args){acks.push(args);}}};
  const state=async(userId:number)=>(await store.read(actorKey(deps.stateSecret,deps.botId,userId)))!.state;
  const current=(chatId:number)=>messages.filter(m=>m.chatId===chatId).at(-1)!;
  let sequence=1000;
  const text=(userId:number,text:string,language='en',replyTo?:number):ActorUpdate=>({updateId:++sequence,userId,chatId:userId,text,language,replyTo});
  const click=(userId:number,action:string,value=''):ActorUpdate=>{
    const message=current(userId);const buttons=message.reply.reply_markup?.inline_keyboard?.flat()||[];
    const button=buttons.find(b=>typeof b.callback_data==='string'&&b.callback_data.endsWith(`:${action}:${value}`));
    if(!button)throw new Error('Missing button '+action+':'+value);
    return{updateId:++sequence,userId,chatId:userId,callback:{id:'cb'+sequence,data:String(button.callback_data),messageId:message.messageId}};
  };
  const check=async(userId:number,query:string,rail='all',country='all',locale='en')=>{
    await handleUpdate(text(userId,'/start',locale),deps);
    await handleUpdate(click(userId,'check'),deps);
    await handleUpdate(click(userId,'rail',rail),deps);
    await handleUpdate(click(userId,'country',country),deps);
    const update=text(userId,query,locale,current(userId).messageId);
    expect(await handleUpdate(update,deps)).toBe('ok');return update;
  };
  return{store,messages,acks,deps,state,current,text,click,check,setNow:(value:number)=>now=value};
}
function seed(n:number,rail:PaymentRail,country:string,value:string,visible=true,paused=false){
  const id=normalizePaymentIdentifier(rail,value,country);
  const row={identityHash:id.hash,identityMask:id.mask,country,rail,categories:['fake_service'],paymentMethodDetails:[],categoryDetails:[],aliases:[],states:[],
    reportIds:['PRIVATE_REPORT'],independentReporterKeys:['PRIVATE_REPORTER'],reportCount:3+n%5,independentReporters:3,paymentProofCount:0,totalReportedAmount:500,currency:'USD',
    firstReported:'2026-11-01',lastReported:'2026-12-15',publicLevel:'multiple_reports',publicEligible:visible,indexedEligible:false,publicationPaused:paused};
  putJson(`non-crypto-scam-database/identities/${id.hash}.json`,row);return publicView(row as any);
}
beforeEach(()=>{resetS3();rate.backend='upstash';rate.success=true;process.env.UPSTASH_REDIS_REST_URL='https://fictional.example.invalid';process.env.UPSTASH_REDIS_REST_TOKEN='fictional';});

it('100 real bot conversations: six locales, all payment methods, privacy gates, report form and replay/restart',async()=>{
  const f=fixture(),rails=['zelle','cashapp','venmo','paypal','apple_cash','chime','wise','revolut','iban','bank_account','phone','email','social_handle','marketplace_profile','other'] as PaymentRail[];
  const report:any[]=[];
  for(let n=0;n<100;n++){
    resetS3();const user=800000+n,locale=LOCALES[n%6],rail=rails[n%15],country=rail==='iban'?'DE':n%7===0?'OTHER':'US';
    const value=['zelle','apple_cash','phone'].includes(rail)?`+1202555${String(1000+n)}`:rail==='bank_account'?String(9876500000+n):rail==='iban'?`DE8937040044053201${String(n).padStart(4,'0')}`:
      ['paypal','email'].includes(rail)?`qa-${n}@example.invalid`:`qa_recipient_${n}`;
    const row=seed(n,rail,country,value,n%4!==0,n%4===1);
    putJson('non-crypto-scam-database/index/identities.json',[row]);
    const update=await f.check(user,value,rail,country,locale);
    const message=f.current(user),t=copy(locale),visible=n%4>=2;
    expect(message.reply.text).toContain(visible?t.matches:t.noMatch);
    expect(message.reply.text).toContain(t.notGuarantee);
    expect(message.reply.text.length).toBeLessThanOrEqual(4096);
    expect(JSON.stringify(message)).not.toContain('PRIVATE_');
    const link=message.reply.reply_markup!.inline_keyboard!.flat().find(b=>b.web_app)!.web_app as {url:string};
    expect(link.url).toBe(`https://www.ledgerhound.vip${locale==='en'?'':'/'+locale}/payment-safety?mode=report`);
    expect(link.url).not.toContain(value);
    const before=f.messages.length;
    // Fresh handler invocation over the persisted state, as after a process restart.
    for(let retry=0;retry<4;retry++)expect(await handleUpdate({...update}, {...f.deps})).toBe('ok');
    expect(f.messages).toHaveLength(before);
    expect(JSON.stringify([...f.store.data.entries()])).not.toContain(value);
    expect(s3Calls.every(c=>c.command==='GetObjectCommand'&&!String(c.input.Key).includes('/reports/'))).toBe(true);
    report.push({n,locale,rail,country,publicMatch:visible,passed:true,replaySuppressed:true,reportForm:link.url});
  }
  const out=resolve('qa-output/telegram-100');mkdirSync(out,{recursive:true});
  writeFileSync(resolve(out,'report.json'),JSON.stringify({cases:report,passed:report.every(c=>c.passed),newComplaintsFromBot:0,
    reporting:'existing form inside Telegram, with unchanged challenge/verification/moderation',stores:'isolated stand-ins',realTelegramCalls:0},null,2));
});
it('preserves All filters, country requirements and explicit OTHER territory',async()=>{
  const f=fixture();const a=seed(1,'paypal','US','qa@example.invalid'),b=seed(2,'email','OTHER','qa@example.invalid');
  putJson('non-crypto-scam-database/index/identities.json',[a,b]);
  await f.check(42,'qa@example.invalid');expect(f.current(42).reply.text).toContain('US');expect(f.current(42).reply.text).toContain('OTHER');
  await f.check(43,'qa@example.invalid','email','OTHER');expect(f.current(43).reply.text).not.toContain('US ·');
  await f.check(44,'2025550199');expect((await f.state(44)).phase).toBe('country');expect(f.current(44).reply.text).toContain(copy('en').errors.countryNeeded);
});
it.each(['storage','limiter','memory'])('does not turn %s failure into no match',async kind=>{
  const f=fixture();if(kind==='storage')s3Faults.push(()=>new Error('fictional S3 outage'));
  if(kind==='limiter')rate.success=false;if(kind==='memory')rate.backend='memory';
  await f.check(42,'qa@example.invalid');expect(f.current(42).reply.text).toContain(copy('en').errors.checkFailed);expect(f.current(42).reply.text).not.toContain(copy('en').noMatch);
});
it('rejects stale/cross-chat buttons and requires replies to the current prompt',async()=>{
  const f=fixture();await handleUpdate(f.text(42,'/start'),f.deps);const stale=f.click(42,'check');
  await handleUpdate(f.text(42,'/start'),f.deps);const count=f.messages.length;await handleUpdate({...stale,updateId:stale.updateId+10000},f.deps);
  expect(f.messages).toHaveLength(count);expect(f.acks.length).toBeGreaterThan(0);
  await handleUpdate(f.text(43,'/start'),f.deps);await handleUpdate({...stale,userId:43,chatId:43,updateId:9999},f.deps);expect((await f.state(43)).phase).toBe('menu');
  await f.check(44,'qa@example.invalid');await handleUpdate(f.text(44,'/check'),f.deps);await handleUpdate(f.click(44,'rail','all'),f.deps);await handleUpdate(f.click(44,'country','all'),f.deps);
  await handleUpdate(f.text(44,'qa@example.invalid'),f.deps);expect((await f.state(44)).phase).toBe('recipient');expect(f.current(44).reply.text).toContain(copy('en').reply);
});
it('only one worker sends a concurrently committed reply',async()=>{
  const f=fixture(),u=f.text(42,'/start');
  const outcomes=await Promise.all([handleUpdate(u,f.deps),handleUpdate(u,f.deps)]);
  expect(outcomes).toContain('ok');expect(f.messages).toHaveLength(1);
  await handleUpdate(u,f.deps);expect(f.messages).toHaveLength(1);
});
it('only one worker delivers an already queued reply after a restart',async()=>{
  const f=fixture(),u=f.text(42,'/start'),original=f.deps.transport.send;
  f.deps.transport.send=async()=>{throw new DeliveryError('retry');};
  expect(await handleUpdate(u,f.deps)).toBe('retry');expect((await f.state(42)).pending!.status).toBe('queued');
  f.deps.transport.send=original;
  await Promise.all([handleUpdate(u,{...f.deps}),handleUpdate(u,{...f.deps}),handleUpdate(u,{...f.deps})]);
  expect(f.messages).toHaveLength(1);expect((await f.state(42)).pending!.status).toBe('delivered');
});
it('a lost delivery response is recorded uncertain and never automatically resent',async()=>{
  const f=fixture();const send=vi.fn(async()=>{throw new DeliveryError('uncertain');});f.deps.transport.send=send;
  const u=f.text(42,'/start');expect(await handleUpdate(u,f.deps)).toBe('ok');expect((await f.state(42)).pending!.status).toBe('uncertain');
  await handleUpdate(u,f.deps);expect(send).toHaveBeenCalledTimes(1);
});
it('a definitive throttle retries its frozen reply and stops a different update until delivery is settled',async()=>{
  const f=fixture(),original=f.deps.transport.send;
  f.deps.transport.send=vi.fn().mockRejectedValueOnce(new DeliveryError('retry')).mockImplementation(original);
  const u=f.text(42,'/start');expect(await handleUpdate(u,f.deps)).toBe('retry');
  expect(await handleUpdate(u,f.deps)).toBe('ok');expect(f.messages).toHaveLength(1);
});
it('stops retrying an explicitly throttled reply after four attempts',async()=>{
  const f=fixture(),send=vi.fn(async()=>{throw new DeliveryError('retry');});f.deps.transport.send=send;
  const u=f.text(42,'/start');
  for(let n=0;n<3;n++)expect(await handleUpdate(u,f.deps)).toBe('retry');
  expect(await handleUpdate(u,f.deps)).toBe('ok');expect((await f.state(42)).pending!.status).toBe('failed');
  await handleUpdate(u,f.deps);expect(send).toHaveBeenCalledTimes(4);
});
it('does not acknowledge a newer update while settling an older queued reply',async()=>{
  const f=fixture(),original=f.deps.transport.send;f.deps.transport.send=vi.fn().mockRejectedValueOnce(new DeliveryError('retry')).mockImplementation(original);
  const old=f.text(42,'/start');await handleUpdate(old,f.deps);const next=f.text(42,'/check');
  expect(await handleUpdate(next,f.deps)).toBe('retry');expect((await f.state(42)).lastUpdateId).toBe(old.updateId);
  expect(await handleUpdate(next,f.deps)).toBe('ok');expect((await f.state(42)).phase).toBe('method');expect(f.messages).toHaveLength(2);
});
it('an expired sender is fenced from overwriting a new state',async()=>{
  const f=fixture();let release:(id:number)=>void;const pending=new Promise<number>(r=>release=r);f.deps.transport.send=()=>pending;
  const u=f.text(42,'/start');const first=handleUpdate(u,f.deps);
  for(let n=0;n<10;n++){await Promise.resolve();if((await f.store.read(actorKey(f.deps.stateSecret,f.deps.botId,42)))?.state.pending?.status==='sending')break;}
  const before=await f.state(42);f.setNow(before.pending!.at+25000);
  await handleUpdate(u,f.deps);expect((await f.state(42)).pending!.status).toBe('uncertain');
  release!(777);await first;expect((await f.state(42)).pending!.status).toBe('uncertain');
});
it('state read/write failure sends nothing, and raw actor/query is absent from storage keys',async()=>{
  const f=fixture();f.deps.store.read=async()=>{throw new Error('store unavailable');};
  await expect(handleUpdate(f.text(42,'/start'),f.deps)).rejects.toThrow();expect(f.messages).toHaveLength(0);
  expect(actorKey(f.deps.stateSecret,f.deps.botId,42)).toMatch(/^lh:telegram:v1:1234567890:[a-f0-9]{64}$/);
});
