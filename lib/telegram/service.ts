import {createHmac,randomUUID} from 'crypto';
import {initial,transition,type State,type Search} from './engine';
import {copy} from './copy';
import {DeliveryError,type Transport} from './transport';
import type {ActorUpdate} from './protocol';
import type {StateStore,StoredState} from './store';
const SENDING_TIMEOUT_MS=20000;
export interface Dependencies {store:StateStore;transport:Transport;search:Search;stateSecret:string;botId:string;origin:string;now:()=>number}
export function actorKey(secret:string,botId:string,userId:number){return`lh:telegram:v1:${botId}:`+createHmac('sha256',secret).update(String(userId)).digest('hex');}
const snapshot=(s:State):StoredState=>({state:s,raw:JSON.stringify(s)});
async function deliver(key:string,current:StoredState,u:ActorUpdate,d:Dependencies):Promise<'ok'|'retry'> {
  const pending=current.state.pending!;
  if(pending.status==='sending'){
    if(d.now()-pending.at<SENDING_TIMEOUT_MS)return'retry';
    // The first sender might already have delivered. Never blindly re-send after lease expiry.
    const uncertain={...current.state,pending:{...pending,status:'uncertain' as const,owner:undefined}};
    return await d.store.cas(key,current.raw,uncertain)?'ok':'retry';
  }
  if(pending.status!=='queued')return'ok';
  const owner=randomUUID();
  const claimed:State={...current.state,pending:{...pending,status:'sending',owner,at:d.now(),attempts:pending.attempts+1}};
  if(!await d.store.cas(key,current.raw,claimed))return'retry';
  let status:'delivered'|'uncertain'|'failed'|'queued'='delivered',messageId:number|undefined;
  try{messageId=await d.transport.send(u.chatId,pending.reply);}
  catch(e){status=e instanceof DeliveryError&&e.kind==='retry'?(claimed.pending!.attempts<4?'queued':'failed'):e instanceof DeliveryError&&e.kind==='rejected'?'failed':'uncertain';}
  const completed:State={...claimed,...(messageId?{promptMessageId:messageId}:{}),pending:{...claimed.pending!,status,owner:undefined,at:d.now()}};
  // Fencing: an expired sender cannot overwrite a newer conversation or its delivery outcome.
  if(!await d.store.cas(key,JSON.stringify(claimed),completed))return'retry';
  return status==='queued'?'retry':'ok';
}
/** A replay cannot re-run an already committed search or duplicate its message delivery attempt. */
export async function handleUpdate(u:ActorUpdate,d:Dependencies):Promise<'ok'|'retry'> {
  const key=actorKey(d.stateSecret,d.botId,u.userId),stored=await d.store.read(key);
  const previous=stored?.state||initial(u.language,d.now());
  if(previous.pending&&['queued','sending'].includes(previous.pending.status)){
    const result=await deliver(key,stored!,u,d);
    return result==='ok'&&u.updateId===previous.lastUpdateId?'ok':'retry';
  }
  if(u.updateId<=previous.lastUpdateId)return'ok';
  const change=await transition(previous,u,d.search,key,d.origin,d.now());
  if(change.stale){
    if(u.callback)try{await d.transport.answer(u.callback.id,copy(previous.locale).stale);}catch{/* no state change for a stale button */}
    return'ok';
  }
  const next:State={...change.state,lastUpdateId:u.updateId,...(change.reply?{pending:{updateId:u.updateId,status:'queued',reply:change.reply,at:d.now(),attempts:0}}:{})};
  if(!await d.store.cas(key,stored?.raw||null,next))return'retry';
  if(u.callback)try{await d.transport.answer(u.callback.id);}catch{/* callback spinner is not a data receipt */}
  return next.pending?deliver(key,snapshot(next),u,d):'ok';
}
