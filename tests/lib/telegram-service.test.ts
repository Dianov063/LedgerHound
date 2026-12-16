// @vitest-environment node
import {beforeEach,expect,it,vi} from 'vitest';
import {mkdirSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {handleUpdate,actorKey,type Dependencies} from '@/lib/telegram/service';
import {initial,type State,type Reply} from '@/lib/telegram/engine';
import {copy,LOCALES} from '@/lib/telegram/copy';
import {chatCopy} from '@/lib/telegram/chat-copy';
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
  const touched=new Map<number,typeof messages[number]>(),photos:unknown[]=[],operations:unknown[]=[];
  let now=Date.now();
  const deps:Dependencies={store,search,stateSecret:'fictional-state-secret-'.repeat(3),botId:'1234567890',origin:'https://www.ledgerhound.vip',now:()=>now,
    transport:{
      async send(chatId,reply){const messageId=messages.length+1;const message={chatId,reply,messageId};messages.push(message);touched.set(chatId,message);operations.push({kind:'send',messageId});return messageId;},
      async edit(chatId,messageId,reply){const message=messages.find(m=>m.chatId===chatId&&m.messageId===messageId);if(!message)throw new DeliveryError('notEditable');message.reply=reply;touched.set(chatId,message);operations.push({kind:'edit',messageId});return messageId;},
      async clear(chatId,messageId){const message=messages.find(m=>m.chatId===chatId&&m.messageId===messageId);if(message)message.reply={...message.reply,reply_markup:{inline_keyboard:[]}};operations.push({kind:'clear',messageId});},
      async photo(...args){photos.push(args);return 10000+photos.length;},async answer(...args){acks.push(args);}
    }};
  const state=async(userId:number)=>(await store.read(actorKey(deps.stateSecret,deps.botId,userId)))!.state;
  const current=(chatId:number)=>touched.get(chatId)!;
  const panel=(chatId:number)=>{const s=JSON.parse(store.data.get(actorKey(deps.stateSecret,deps.botId,chatId))!);return messages.find(m=>m.chatId===chatId&&m.messageId===s.panelMessageId)!;};
  let sequence=1000;
  const text=(userId:number,text:string,language='en',replyTo?:number):ActorUpdate=>({updateId:++sequence,userId,chatId:userId,text,language,replyTo});
  const click=(userId:number,action:string,value=''):ActorUpdate=>{
    const message=panel(userId);const buttons=message.reply.reply_markup?.inline_keyboard?.flat()||[];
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
  return{store,messages,acks,photos,operations,deps,state,current,panel,text,click,check,setNow:(value:number)=>now=value};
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
  await handleUpdate(f.text(44,'qa@example.invalid'),f.deps);expect((await f.state(44)).phase).toBe('recipient');expect(f.panel(44).reply.text).toContain(copy('en').reply);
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
  expect(await handleUpdate(u,f.deps)).toBe('retry');expect((await f.state(42)).outbox!.actions.find(a=>a.role==='panel')!.status).toBe('queued');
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
  for(let n=0;n<30;n++){await Promise.resolve();if((await f.store.read(actorKey(f.deps.stateSecret,f.deps.botId,42)))?.state.outbox?.actions.some(a=>a.role==='panel'&&a.status==='sending'))break;}
  const before=await f.state(42);f.setNow(before.outbox!.actions.find(a=>a.role==='panel')!.at+25000);
  await handleUpdate(u,f.deps);expect((await f.state(42)).pending!.status).toBe('uncertain');
  release!(777);await first;expect((await f.state(42)).pending!.status).toBe('uncertain');
});
it('state read/write failure sends nothing, and raw actor/query is absent from storage keys',async()=>{
  const f=fixture();f.deps.store.read=async()=>{throw new Error('store unavailable');};
  await expect(handleUpdate(f.text(42,'/start'),f.deps)).rejects.toThrow();expect(f.messages).toHaveLength(0);
  expect(actorKey(f.deps.stateSecret,f.deps.botId,42)).toMatch(/^lh:telegram:v1:1234567890:[a-f0-9]{64}$/);
});

it.each(LOCALES)('%s: Back/Home work at every step, preserve filters and close stale input prompts',async locale=>{
  const f=fixture(),user=42,c=chatCopy[locale];
  await handleUpdate(f.text(user,'/start',locale),f.deps);
  const menuId=f.panel(user).messageId;
  expect(f.current(user).reply.text).toContain(c.welcome);
  await handleUpdate(f.click(user,'check'),f.deps);
  expect(f.panel(user).messageId).toBe(menuId);expect(f.panel(user).reply.text).toBe(c.method);
  await handleUpdate(f.click(user,'rail','phone'),f.deps);
  expect(f.panel(user).reply.text).toContain(c.country);
  await handleUpdate(f.click(user,'custom'),f.deps);
  const oldPrompt=f.current(user).messageId;
  expect(f.current(user).reply.text).toBe(c.codeInput);
  expect(f.current(user).reply.reply_markup?.force_reply).toBe(true);
  expect(f.current(user).reply.reply_markup?.inline_keyboard).toBeUndefined();
  await handleUpdate(f.click(user,'back'),f.deps);
  expect((await f.state(user)).phase).toBe('country');
  expect(f.messages.find(m=>m.messageId===oldPrompt)!.reply.text).toBe(c.closed);
  await handleUpdate(f.click(user,'country','US'),f.deps);
  const prompt=f.current(user).messageId;
  expect(f.current(user).reply.text).toBe(c.recipientInput);
  expect(f.panel(user).reply.text).toContain(c.recipient);
  await handleUpdate(f.click(user,'back'),f.deps);
  expect((await f.state(user)).rail).toBe('phone');expect((await f.state(user)).country).toBe('US');
  await handleUpdate(f.click(user,'back'),f.deps);expect((await f.state(user)).phase).toBe('method');
  await handleUpdate(f.click(user,'back'),f.deps);expect((await f.state(user)).phase).toBe('menu');
  await handleUpdate(f.click(user,'check'),f.deps);await handleUpdate(f.click(user,'rail','email'),f.deps);
  await handleUpdate(f.click(user,'country','all'),f.deps);
  const search=vi.fn(async()=>[]);f.deps.search=search;
  await handleUpdate(f.text(user,'stale@example.invalid',locale,prompt),f.deps);
  expect(search).not.toHaveBeenCalled();expect(f.current(user).messageId).not.toBe(prompt);
  await handleUpdate(f.click(user,'home'),f.deps);expect((await f.state(user)).phase).toBe('menu');
  expect((await f.state(user)).promptMessageId).toBeUndefined();
  await handleUpdate(f.click(user,'language'),f.deps);await handleUpdate(f.click(user,'back'),f.deps);
  await handleUpdate(f.click(user,'about'),f.deps);expect(f.panel(user).reply.text).toContain(copy(locale).privacy);
  await handleUpdate(f.click(user,'home'),f.deps);expect(f.panel(user).reply.text).toContain(c.welcome);
  expect(f.photos).toHaveLength(1);
  for(const message of f.messages){for(const b of message.reply.reply_markup?.inline_keyboard?.flat()||[])if(b.callback_data)expect(Buffer.byteLength(String(b.callback_data))).toBeLessThanOrEqual(64);}
});
it('result is below the submitted answer, Back opens a fresh question without repeating the search',async()=>{
  const f=fixture();f.deps.search=vi.fn(async()=>[]);
  await f.check(42,'query@example.invalid','email','OTHER');
  const result=f.panel(42).messageId;expect(f.current(42).messageId).toBe(result);
  expect(f.messages.filter(m=>m.reply.reply_markup?.inline_keyboard?.length)).toHaveLength(1);
  await handleUpdate(f.click(42,'back'),f.deps);
  expect((await f.state(42)).phase).toBe('recipient');expect((await f.state(42)).country).toBe('OTHER');
  expect(f.panel(42).messageId).toBe(result);expect(f.current(42).messageId).toBeGreaterThan(result);
  expect(f.deps.search).toHaveBeenCalledTimes(1);
  await handleUpdate(f.click(42,'home'),f.deps);expect(f.deps.search).toHaveBeenCalledTimes(1);
});
it('a logo timeout is optional, does not suppress the menu and is not automatically retried',async()=>{
  const f=fixture(),photo=vi.fn(async()=>{throw new DeliveryError('uncertain');});f.deps.transport.photo=photo;
  const u=f.text(42,'/start');expect(await handleUpdate(u,f.deps)).toBe('ok');
  expect(f.panel(42).reply.text).toContain('LedgerHound');
  await handleUpdate(u,f.deps);await handleUpdate(f.text(42,'/start'),f.deps);expect(photo).toHaveBeenCalledTimes(1);
});
it('only a definitive uneditable response permits a frozen panel to fall back to send',async()=>{
  const f=fixture();await handleUpdate(f.text(42,'/start'),f.deps);const previous=f.panel(42).messageId;
  f.deps.transport.edit=vi.fn(async()=>{throw new DeliveryError('notEditable');});
  await handleUpdate(f.click(42,'check'),f.deps);
  expect(f.panel(42).messageId).not.toBe(previous);expect(f.panel(42).reply.text).toBe(chatCopy.en.method);
  expect((await f.state(42)).pending!.status).toBe('delivered');
});
it('unknown edit invalidates its target; a late edit cannot overwrite a recovered menu',async()=>{
  const f=fixture();await handleUpdate(f.text(42,'/start'),f.deps);
  const oldPanel=f.panel(42).messageId,edit=f.deps.transport.edit;
  let finish!:()=>void;const held=new Promise<void>(r=>finish=r);
  f.deps.transport.edit=async(...args)=>{await held;return edit(...args);};
  const u=f.click(42,'check'),first=handleUpdate(u,f.deps);
  for(let n=0;n<30;n++){await Promise.resolve();if((await f.state(42)).outbox!.actions.some(a=>a.status==='sending'))break;}
  const at=(await f.state(42)).outbox!.actions.find(a=>a.status==='sending')!.at;f.setNow(at+25000);
  expect(await handleUpdate(u,f.deps)).toBe('ok');
  expect((await f.state(42)).pending!.status).toBe('uncertain');expect((await f.state(42)).panelMessageId).toBeUndefined();
  await handleUpdate(f.text(42,'/start'),f.deps);const newPanel=f.panel(42).messageId;expect(newPanel).not.toBe(oldPanel);
  finish();await first;
  expect(f.panel(42).messageId).toBe(newPanel);expect(f.panel(42).reply.text).toContain(chatCopy.en.welcome);
  expect((await f.state(42)).pending!.status).toBe('delivered');
});
it('a lost input delivery is never resent; navigation recovers with a new prompt',async()=>{
  const f=fixture();await handleUpdate(f.text(42,'/start'),f.deps);await handleUpdate(f.click(42,'check'),f.deps);await handleUpdate(f.click(42,'rail','email'),f.deps);
  const original=f.deps.transport.send;const send=vi.fn(async()=>{throw new DeliveryError('uncertain');});f.deps.transport.send=send;
  const u=f.click(42,'country','all');await handleUpdate(u,f.deps);await handleUpdate(u,f.deps);
  expect(send).toHaveBeenCalledTimes(1);expect((await f.state(42)).promptMessageId).toBeUndefined();
  f.deps.transport.send=original;await handleUpdate(f.click(42,'back'),f.deps);await handleUpdate(f.click(42,'country','all'),f.deps);
  expect((await f.state(42)).promptMessageId).toBeGreaterThan(0);
});
it('restarts after a lost completion CAS without duplicating any known or ambiguous action',async()=>{
  const f=fixture(),cas=f.store.cas.bind(f.store);let lose=true;
  f.store.cas=async(...args)=>{const result=await cas(...args);if(lose&&args[2].outbox?.actions.some(a=>a.role==='panel'&&a.status==='done')){lose=false;throw new Error('CAS response lost');}return result;};
  const u=f.text(42,'/start');await expect(handleUpdate(u,f.deps)).rejects.toThrow('CAS response lost');
  await handleUpdate(u,{...f.deps});expect(f.messages).toHaveLength(1);expect(f.photos).toHaveLength(1);
});
it('resumes a legacy queued reply, then accepts its existing inline button after upgrade',async()=>{
  const f=fixture(),u=f.text(42,'/start'),s=initial('en',f.deps.now());s.lastUpdateId=u.updateId;
  s.pending={updateId:u.updateId,status:'queued',reply:{text:'Legacy menu',reply_markup:{inline_keyboard:[[{text:'Check',callback_data:`lh:${s.nonce}:0:check:`}]]}},at:f.deps.now(),attempts:0};
  const key=actorKey(f.deps.stateSecret,f.deps.botId,42);f.store.data.set(key,JSON.stringify(s));
  await handleUpdate(u,f.deps);const legacy=(await f.state(42)).promptMessageId!;
  await handleUpdate({updateId:u.updateId+1,userId:42,chatId:42,callback:{id:'legacy',messageId:legacy,data:`lh:${s.nonce}:0:check:`}},f.deps);
  expect((await f.state(42)).phase).toBe('method');expect(f.panel(42).reply.text).toBe(chatCopy.en.method);
  expect(f.panel(42).messageId).not.toBe(legacy);expect(f.photos).toHaveLength(1);
});
it('re-upgrade ignores an outbox inherited unchanged by the rollback release',async()=>{
  const f=fixture();await handleUpdate(f.text(42,'/start'),f.deps);const key=actorKey(f.deps.stateSecret,f.deps.botId,42),s=await f.state(42);
  const oldUpdate=s.lastUpdateId;s.lastUpdateId++;s.pending={...s.pending!,updateId:s.lastUpdateId,status:'delivered'};s.promptMessageId=1234;
  f.store.data.set(key,JSON.stringify(s));const read=await f.store.read(key);
  expect(read!.state.outbox).toBeUndefined();expect(read!.state.panelMessageId).toBeUndefined();expect(read!.raw).toContain(`"updateId":${oldUpdate}`);
});
