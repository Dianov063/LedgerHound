/** Token/configuration arrive on stdin, never argv or logs. Default is a no-network plan. */
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
export const WEBHOOK='https://www.ledgerhound.vip/api/telegram/webhook';
const LANGUAGES=['en','ru','es','fr','ar','zh'];
export async function configure(config,mode='verify',request=fetch){
  if(!['verify','apply'].includes(mode)||!/^\d{6,12}:[A-Za-z0-9_-]{20,}$/.test(config.token||''))throw new Error('InvalidSetupConfig');
  if(config.botId!=='9201131167'||config.username!=='LedgerHoundBot')throw new Error('WrongSetupIdentity');
  async function api(method,payload={}){
    let response,body;
    try{response=await request(`https://api.telegram.org/bot${config.token}/${method}`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(payload),signal:AbortSignal.timeout(10000),redirect:'error',cache:'no-store'});
      body=await response.json();}catch{throw new Error('TelegramSetupRequestFailed');}
    if(!response.ok||body.ok!==true)throw new Error('TelegramSetupRequestFailed');return body.result;
  }
  const me=await api('getMe');
  if(String(me.id)!==config.botId||me.is_bot!==true||String(me.username).toLowerCase()!==config.username.toLowerCase())throw new Error('WrongTelegramBot');
  const before=await api('getWebhookInfo');
  if(before.url&&before.url!==WEBHOOK)throw new Error('ExistingWebhookNeedsReview');
  if(mode==='verify')return{verified:true,id:me.id,username:me.username,webhook:before.url||null,pending:before.pending_update_count,hasDeliveryError:!!before.last_error_date};
  if(!/^[A-Za-z0-9_-]{32,256}$/.test(config.webhookSecret||''))throw new Error('MissingWebhookSecret');
  // Proves the new private endpoint/configuration is live before changing Telegram delivery.
  let probe;try{probe=await request(WEBHOOK,{method:'POST',headers:{'content-type':'application/json','x-telegram-bot-api-secret-token':config.webhookSecret},body:JSON.stringify({update_id:0}),signal:AbortSignal.timeout(10000),redirect:'error'});}catch{throw new Error('WebhookNotReady');}
  if(!probe.ok||(await probe.json()).ok!==true)throw new Error('WebhookNotReady');
  for(const language of ['',...LANGUAGES]){
    const locale=language||'en';
    const {assistant:t}=JSON.parse(readFileSync(new URL(`../../messages/${locale}.json`,import.meta.url),'utf8'));
    const commands=[['start',t.welcome],['check',t.recipient],['report',t.report],['language','Language / Язык'],['help',t.title],['privacy',t.privacy],['cancel',t.cancel]].map(([command,description])=>({command,description:description.slice(0,256)}));
    await api('setMyCommands',{commands,language_code:language,scope:{type:'all_private_chats'}});
    await api('setMyDescription',{language_code:language,description:`LedgerHound\n${t.recipient}. ${t.report}.\n${t.notGuarantee}`.slice(0,512)});
    await api('setMyShortDescription',{language_code:language,short_description:`LedgerHound: ${t.recipient}. ${t.report}.`.slice(0,120)});
  }
  await api('setChatMenuButton',{menu_button:{type:'commands'}});
  await api('setWebhook',{url:WEBHOOK,secret_token:config.webhookSecret,max_connections:1,allowed_updates:['message','callback_query'],drop_pending_updates:false});
  const after=await api('getWebhookInfo');
  if(after.url!==WEBHOOK||after.max_connections!==1)throw new Error('WebhookConfirmationFailed');
  return{verified:true,configured:true,id:me.id,username:me.username,webhook:after.url,pending:after.pending_update_count,hasDeliveryError:!!after.last_error_date};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const mode=process.argv[2];
  if(!mode||mode==='--plan')console.log(JSON.stringify({bot:'LedgerHoundBot',webhook:WEBHOOK,actions:['verify identity','verify live webhook endpoint','configure private-chat commands and descriptions','register webhook without dropping pending updates'],networkRequests:0}));
  else if(['--verify','--apply'].includes(mode)){
    try{const input=readFileSync(0,'utf8');if(Buffer.byteLength(input)>8192)throw new Error('large');console.log(JSON.stringify(await configure(JSON.parse(input),mode.slice(2))));}
    catch{console.error('Telegram setup could not be confirmed. Credentials and provider details were not printed.');process.exitCode=1;}
  }else{console.error('Use --plan, --verify or --apply');process.exitCode=2;}
}
