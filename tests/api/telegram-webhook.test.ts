// @vitest-environment node
import {beforeEach,afterEach,expect,it,vi} from 'vitest';
import {NextRequest} from 'next/server';
const fake=vi.hoisted(()=>({data:new Map<string,string>(),failGet:false,loseWrite:false,sends:[] as any[],configs:[] as any[]}));
vi.mock('@upstash/redis',()=>({Redis:class{
  constructor(config:any){fake.configs.push(config);}
  async get(key:string){if(fake.failGet)throw new Error('private store URL and token');const raw=fake.data.get(key);return raw?JSON.parse(raw):null;}
  async eval(script:string,keys:string[],args:string[]){
    expect(script).toContain("redis.call('GET', KEYS[1])");expect(args[3]).toBe('86400');
    const old=fake.data.get(keys[0]);if(args[0]==='absent'?old!==undefined:old!==args[1])return 0;
    fake.data.set(keys[0],args[2]);if(fake.loseWrite){fake.loseWrite=false;throw new Error('reply lost after writing');}return 1;
  }
}}));
import {POST} from '@/app/api/telegram/webhook/route';
import {decodeUpdate,readSmallJson} from '@/lib/telegram/protocol';
import {DeliveryError,TelegramTransport} from '@/lib/telegram/transport';
import {parseState,RedisStateStore} from '@/lib/telegram/store';
import {initial} from '@/lib/telegram/engine';
const secret='fictional-webhook-'.repeat(4),token='1234567890:'+ 'X'.repeat(35);
const update=(id=1)=>({update_id:id,message:{message_id:200+id,chat:{id:42,type:'private'},from:{id:42,is_bot:false,language_code:'ru'},text:'/start'}});
const req=(body:any=update(),auth=secret)=>new NextRequest('https://www.ledgerhound.vip/api/telegram/webhook',{method:'POST',headers:{'x-telegram-bot-api-secret-token':auth,'content-type':'application/json'},body:typeof body==='string'?body:JSON.stringify(body)});
beforeEach(()=>{
  fake.data.clear();fake.sends=[];fake.configs=[];fake.failGet=false;fake.loseWrite=false;
  for(const [key,value]of Object.entries({TELEGRAM_BOT_ENABLED:'true',TELEGRAM_WEBHOOK_SECRET:secret,TELEGRAM_BOT_TOKEN:token,TELEGRAM_BOT_ID:'1234567890',TELEGRAM_STATE_SECRET:'fictional-state-'.repeat(4),UPSTASH_REDIS_REST_URL:'https://fictional.example.invalid',UPSTASH_REDIS_REST_TOKEN:'fictional-redis-token',LEDGERHOUND_PUBLIC_ORIGIN:'https://www.ledgerhound.vip'}))vi.stubEnv(key,value);
  vi.stubGlobal('fetch',vi.fn(async(url:any,options:any)=>{
    expect(String(url)).toMatch(/^https:\/\/api\.telegram\.org\/bot1234567890:/);
    const payload=JSON.parse(options.body);fake.sends.push(payload);
    return Response.json({ok:true,result:{message_id:700+fake.sends.length}});
  }));
});
afterEach(()=>{vi.unstubAllGlobals();vi.unstubAllEnvs();vi.restoreAllMocks();});
it('is opt-in and rejects unauthenticated requests before reading state or sending',async()=>{
  vi.stubEnv('TELEGRAM_BOT_ENABLED','false');expect((await POST(req())).status).toBe(404);
  vi.stubEnv('TELEGRAM_BOT_ENABLED','true');expect((await POST(req(update(),'wrong'))).status).toBe(403);
  expect(fake.data.size).toBe(0);expect(fake.sends).toHaveLength(0);
});
it('accepts a real private update, persists the reply and ignores redelivery',async()=>{
  expect((await POST(req())).status).toBe(200);expect(fake.sends).toHaveLength(2);
  expect(fake.sends[0].photo).toBe('https://www.ledgerhound.vip/logo-mark-transparent.png');
  expect(fake.sends[1].chat_id).toBe(42);expect(fake.sends[1].text).toContain('LedgerHound');
  expect(fake.sends[1].entities).toEqual([{type:'bold',offset:0,length:11}]);
  expect(fake.sends[1].parse_mode).toBeUndefined();
  expect((await POST(req())).status).toBe(200);expect(fake.sends).toHaveLength(2);
  expect(fake.configs[0].retry).toBe(false);expect(fake.configs[0].signal()).toBeInstanceOf(AbortSignal);
});
it('recovers a lost CAS response using the persisted reply, without duplicating it',async()=>{
  fake.loseWrite=true;expect((await POST(req())).status).toBe(503);expect(fake.sends).toHaveLength(0);
  expect((await POST(req())).status).toBe(200);expect(fake.sends).toHaveLength(2);
});
it.each(['TELEGRAM_BOT_TOKEN','TELEGRAM_STATE_SECRET','UPSTASH_REDIS_REST_URL','UPSTASH_REDIS_REST_TOKEN'])('refuses missing %s with no memory fallback',async name=>{
  vi.stubEnv(name,'');expect((await POST(req())).status).toBe(503);expect(fake.sends).toHaveLength(0);
});
it('state failure is 503 with no secrets/raw inputs in logs or responses',async()=>{
  fake.failGet=true;const log=vi.spyOn(console,'error').mockImplementation(()=>{});
  const r=await POST(req());expect(r.status).toBe(503);const all=JSON.stringify(log.mock.calls)+await r.text();
  for(const value of [token,secret,'private store URL','fictional-redis-token'])expect(all).not.toContain(value);
});
it('refuses malformed or oversized JSON including an undeclared streaming payload',async()=>{
  expect((await POST(req('{'))).status).toBe(400);
  expect((await POST(req('x'.repeat(33000)))).status).toBe(413);
  const body=new ReadableStream({start(c){c.enqueue(new Uint8Array(20000));c.enqueue(new Uint8Array(20000));c.close();}});
  const r=new Request('https://example.invalid',{method:'POST',body,duplex:'half'} as RequestInit);
  await expect(readSmallJson(r)).rejects.toThrow('PayloadTooLarge');expect(fake.sends).toHaveLength(0);
});
it.each([
  {...update(),message:{...update().message,chat:{id:42,type:'group'}}},
  {...update(),message:{...update().message,from:{id:43,is_bot:false}}},
  {...update(),message:{...update().message,from:{id:42,is_bot:true}}},
  {...update(),update_id:-1}, {...update(),update_id:1.5},
  {update_id:5,callback_query:{id:'cb',from:{id:42,is_bot:false},message:{message_id:6,chat:{id:43,type:'private'}},data:'x'}},
])('ignores unsupported or cross-user updates without replying %#',async body=>{
  expect(decodeUpdate(body)).toBeNull();expect((await POST(req(body))).status).toBe(200);expect(fake.sends).toHaveLength(0);
});
it('transport never leaks token URLs or untrusted provider descriptions in thrown errors',async()=>{
  const transport=new TelegramTransport(token,vi.fn(async()=>{throw new Error('https://api.telegram.org/bot'+token+'/sendMessage');}));
  try{await transport.send(42,{text:'hello'});throw new Error('unexpected success');}catch(e){expect(e).toBeInstanceOf(DeliveryError);expect(String(e)).not.toContain(token);}
});
it.each([
  [429,{ok:false,description:'private-description'},'retry'],
  [403,{ok:false,description:'private-description'},'rejected'],
  [500,{ok:false,description:'private-description'},'uncertain'],
  [200,{ok:true,result:{}},'uncertain'],
] as const)('classifies Telegram response %s conservatively',async(status,body,kind)=>{
  const transport=new TelegramTransport(token,vi.fn(async()=>Response.json(body,{status})));
  await expect(transport.send(42,{text:'hello'})).rejects.toMatchObject({kind});
});
it('store refuses corrupt state and unknown CAS results',async()=>{
  expect(()=>parseState({v:1})).toThrow('TelegramStateInvalid');
  const store=new RedisStateStore({get:async()=>null,eval:async()=>2} as any);
  await expect(store.cas('key',null,initial('en',Date.now()))).rejects.toThrow('TelegramStateWriteUnknown');
});
