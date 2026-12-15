// @vitest-environment node
import {expect,it,vi} from 'vitest';
import {execFileSync} from 'node:child_process';
import {configure,WEBHOOK} from '../../scripts/telegram/configure.mjs';
const config={token:'9201131167:'+'X'.repeat(35),botId:'9201131167',username:'LedgerHoundBot',webhookSecret:'fictional-webhook-'.repeat(3)};
function api(options:{wrongBot?:boolean;foreign?:boolean;notReady?:boolean;badAfter?:boolean}={}){
  const calls:{method:string;payload:any}[]=[];let applied=false;
  const request=vi.fn(async(url:string,init:any)=>{
    const method=url===WEBHOOK?'endpoint':url.split('/').pop()!;
    const payload=JSON.parse(init.body);calls.push({method,payload});
    expect(init.redirect).toBe('error');expect(init.signal).toBeInstanceOf(AbortSignal);
    if(method==='endpoint'){
      expect(init.headers['x-telegram-bot-api-secret-token']).toBe(config.webhookSecret);
      expect(payload).toEqual({update_id:0});return Response.json({ok:!options.notReady},{status:options.notReady?503:200});
    }
    if(method==='getMe')return Response.json({ok:true,result:{id:options.wrongBot?123:Number(config.botId),is_bot:true,username:config.username}});
    if(method==='getWebhookInfo')return Response.json({ok:true,result:{url:options.foreign?'https://foreign.example.invalid/hook':applied?WEBHOOK:'',max_connections:options.badAfter?40:1,pending_update_count:2}});
    if(method==='setWebhook')applied=true;
    return Response.json({ok:true,result:true});
  });return{calls,request};
}
it('default CLI is a no-network plan requiring no credentials',()=>{
  const plan=JSON.parse(execFileSync(process.execPath,['scripts/telegram/configure.mjs','--plan'],{encoding:'utf8'}));
  expect(plan.networkRequests).toBe(0);expect(plan.webhook).toBe(WEBHOOK);
});
it('verify reads identity and webhook only and returns no credentials',async()=>{
  const a=api();const result=await configure(config,'verify',a.request);
  expect(a.calls.map(c=>c.method)).toEqual(['getMe','getWebhookInfo']);
  expect(result).toMatchObject({verified:true,id:9201131167,username:'LedgerHoundBot',pending:2,webhook:null});
  expect(JSON.stringify(result)).not.toContain(config.token);expect(JSON.stringify(result)).not.toContain(config.webhookSecret);
});
it('refuses another bot or a foreign webhook before any write',async()=>{
  for(const options of [{wrongBot:true},{foreign:true}]){
    const a=api(options);await expect(configure(config,'apply',a.request)).rejects.toThrow();
    expect(a.calls.every(c=>c.method.startsWith('get'))).toBe(true);
  }
});
it('requires the enabled endpoint before changing profile or delivery',async()=>{
  const a=api({notReady:true});await expect(configure(config,'apply',a.request)).rejects.toThrow('WebhookNotReady');
  expect(a.calls.map(c=>c.method)).toEqual(['getMe','getWebhookInfo','endpoint']);
});
it('sets all six locales and default commands, private scope, retained updates and one connection',async()=>{
  const a=api();expect(await configure(config,'apply',a.request)).toMatchObject({configured:true,webhook:WEBHOOK});
  const commandCalls=a.calls.filter(c=>c.method==='setMyCommands');expect(commandCalls).toHaveLength(7);
  expect(commandCalls.map(c=>c.payload.language_code)).toEqual(['','en','ru','es','fr','ar','zh']);
  for(const {payload}of commandCalls){expect(payload.scope).toEqual({type:'all_private_chats'});expect(payload.commands.map((c:any)=>c.command)).toEqual(['start','check','report','language','help','privacy','cancel']);}
  for(const method of ['setMyDescription','setMyShortDescription'])expect(a.calls.filter(c=>c.method===method)).toHaveLength(7);
  expect(a.calls.find(c=>c.method==='setWebhook')?.payload).toEqual({url:WEBHOOK,secret_token:config.webhookSecret,max_connections:1,allowed_updates:['message','callback_query'],drop_pending_updates:false});
  expect(a.calls.at(-1)?.method).toBe('getWebhookInfo');
});
it('does not claim successful setup if read-back differs',async()=>{
  const a=api({badAfter:true});await expect(configure(config,'apply',a.request)).rejects.toThrow('WebhookConfirmationFailed');
});
it('redacts provider URL/errors and refuses invalid configuration without requests',async()=>{
  const broken=vi.fn(async()=>{throw new Error('https://api.telegram.org/bot'+config.token);});
  await expect(configure(config,'verify',broken)).rejects.toThrow('TelegramSetupRequestFailed');
  try{await configure(config,'verify',broken);}catch(e){expect(String(e)).not.toContain(config.token);}
  const request=vi.fn();await expect(configure({...config,token:''},'verify',request)).rejects.toThrow('InvalidSetupConfig');expect(request).not.toHaveBeenCalled();
});
