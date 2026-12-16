import {createHmac,randomUUID} from 'crypto';
import {initial,transition,type State,type Search,type Action,type Change} from './engine';
import {chatCopy} from './chat-copy';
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

function plan(previous:State,change:Change,u:ActorUpdate,now:number):State {
  const actions:Action[]=[],s:State={...change.state,lastUpdateId:u.updateId};
  const add=(a:Omit<Action,'status'|'at'|'attempts'>)=>actions.push({...a,status:'queued',at:now,attempts:0});
  const oldPanel=previous.panelMessageId??(previous.pending?.reply.reply_markup?.inline_keyboard?previous.promptMessageId:undefined);
  if(!previous.brandAttempted){s.brandAttempted=true;add({kind:'photo',role:'brand',reply:{text:chatCopy[s.locale].brand}});}
  // Retired IDs are never reused: a late edit can touch only a closed question/old keyboard.
  if(previous.promptMessageId&&previous.promptMessageId!==oldPanel){
    add({kind:'edit',role:'retired',messageId:previous.promptMessageId,reply:{text:chatCopy[s.locale].closed}});
  }
  if(change.reply){
    // On upgrade the first brand image is a new message. Put its navigation below it.
    const editing=!!oldPanel&&!change.freshPanel&&!!previous.brandAttempted;
    if(oldPanel&&!editing)add({kind:'clear',role:'retired',messageId:oldPanel,reply:{text:''}});
    s.panelMessageId=undefined;
    add({kind:editing?'edit':'send',role:'panel',...(editing?{messageId:oldPanel}:{}),reply:change.reply});
    if(change.input)add({kind:'send',role:'prompt',reply:change.input});
  }
  s.outbox={updateId:u.updateId,actions};
  // A rollback to the previous release sees a non-retryable pending delivery.
  s.pending={updateId:u.updateId,status:'uncertain',reply:change.reply!,at:now,attempts:0};
  return s;
}
const unfinished=(s:State)=>s.outbox?.updateId===s.lastUpdateId&&s.outbox.actions.some(a=>a.status==='queued'||a.status==='sending');
async function deliverActions(key:string,current:StoredState,u:ActorUpdate,d:Dependencies):Promise<'ok'|'retry'> {
  while(unfinished(current.state)){
    const index=current.state.outbox!.actions.findIndex(a=>a.status==='queued'||a.status==='sending');
    const action=current.state.outbox!.actions[index];
    if(action.status==='sending'&&d.now()-action.at<SENDING_TIMEOUT_MS)return'retry';
    const claimed:State=structuredClone(current.state),a=claimed.outbox!.actions[index];
    let messageId:number|undefined;
    if(action.status==='sending'){
      // No retry after a lost response, including edits. An old edit may still finish late.
      a.status='uncertain';
    }else{
      a.status='sending';a.owner=randomUUID();a.at=d.now();a.attempts++;
      if(!await d.store.cas(key,current.raw,claimed))return'retry';
      current=snapshot(claimed);
      try{
        if(a.kind==='send')messageId=await d.transport.send(u.chatId,a.reply);
        else if(a.kind==='edit')messageId=await d.transport.edit(u.chatId,a.messageId!,a.reply);
        else if(a.kind==='clear')await d.transport.clear(u.chatId,a.messageId!);
        else messageId=await d.transport.photo(u.chatId,d.origin+'/logo-mark-transparent.png',a.reply.text);
        a.status='done';
      }catch(e){
        if(a.role==='panel'&&a.kind==='edit'&&e instanceof DeliveryError&&e.kind==='notEditable'){
          a.kind='send';a.messageId=undefined;a.status='queued';a.attempts=0;
        }else a.status=e instanceof DeliveryError&&e.kind==='retry'?(a.attempts<4?'queued':'failed'):
          e instanceof DeliveryError&&['rejected','notEditable'].includes(e.kind)?'failed':'uncertain';
      }
    }
    a.owner=undefined;a.at=d.now();
    if(a.role==='panel')claimed.panelMessageId=a.status==='done'?messageId:undefined;
    if(a.role==='prompt')claimed.promptMessageId=a.status==='done'?messageId:undefined;
    if(['panel','prompt'].includes(a.role)&&['uncertain','failed'].includes(a.status)){
      // Do not send an input prompt under an unconfirmed screen.
      for(const rest of claimed.outbox!.actions.slice(index+1))if(rest.status==='queued')rest.status='failed';
    }
    const critical=claimed.outbox!.actions.filter(x=>x.role==='panel'||x.role==='prompt');
    claimed.pending={...claimed.pending!,status:critical.every(x=>x.status==='done')?'delivered':
      critical.some(x=>x.status==='uncertain')?'uncertain':critical.some(x=>x.status==='failed')?'failed':'uncertain',at:d.now(),attempts:Math.max(...critical.map(x=>x.attempts))};
    if(!await d.store.cas(key,current.raw,claimed))return'retry';
    current=snapshot(claimed);
    if(a.status==='queued'&&a.attempts>0)return'retry';
  }
  return'ok';
}
/** A replay cannot re-run an already committed search or duplicate its message delivery attempt. */
export async function handleUpdate(u:ActorUpdate,d:Dependencies):Promise<'ok'|'retry'> {
  const key=actorKey(d.stateSecret,d.botId,u.userId),stored=await d.store.read(key);
  const previous=stored?.state||initial(u.language,d.now());
  if(unfinished(previous)){
    const result=await deliverActions(key,stored!,u,d);
    return result==='ok'&&u.updateId===previous.lastUpdateId?'ok':'retry';
  }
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
  const next=plan(previous,change,u,d.now());
  if(!await d.store.cas(key,stored?.raw||null,next))return'retry';
  if(u.callback)try{await d.transport.answer(u.callback.id);}catch{/* callback spinner is not a data receipt */}
  return deliverActions(key,snapshot(next),u,d);
}
