import {Redis} from '@upstash/redis';
import type {State} from './engine';
import {LOCALES} from './copy';

export interface StoredState {raw:string;state:State}
export interface StateStore {read(key:string):Promise<StoredState|null>;cas(key:string,expected:string|null,state:State):Promise<boolean>}
export const STATE_TTL_SECONDS=24*60*60;
export const STATE_CAS_LUA=`local current = redis.call('GET', KEYS[1])
if ARGV[1] == 'absent' then
  if current then return 0 end
else
  if current ~= ARGV[2] then return 0 end
end
redis.call('SET', KEYS[1], ARGV[3], 'EX', ARGV[4])
return 1`;

export function parseState(value:unknown):StoredState {
  const raw=typeof value==='string'?value:JSON.stringify(value);
  let s=typeof value==='string'?JSON.parse(value):value;
  if(!s||s.v!==1||!/^\w{12}$/.test(s.nonce)||!Number.isSafeInteger(s.revision)||s.revision<0||
     !LOCALES.includes(s.locale)||!['menu','method','country','countryCode','recipient'].includes(s.phase)||
     !Number.isFinite(s.expiresAt)||!Number.isSafeInteger(s.lastUpdateId)||s.lastUpdateId< -1||
     typeof s.rail!=='string'||typeof s.country!=='string')throw new Error('TelegramStateInvalid');
  if(s.promptMessageId!==undefined&&(!Number.isSafeInteger(s.promptMessageId)||s.promptMessageId<=0))throw new Error('TelegramStateInvalid');
  // An old release preserves unknown fields when processing a new update. Never replay its
  // inherited outbox on re-upgrade; the legacy pending reply belongs to the newer update.
  if(s.outbox&&s.outbox.updateId!==s.lastUpdateId)s={...s,outbox:undefined,panelMessageId:undefined,view:undefined};
  if(s.panelMessageId!==undefined&&(!Number.isSafeInteger(s.panelMessageId)||s.panelMessageId<=0))throw new Error('TelegramStateInvalid');
  if(s.view!==undefined&&!['home','language','about','result'].includes(s.view))throw new Error('TelegramStateInvalid');
  if(s.brandAttempted!==undefined&&typeof s.brandAttempted!=='boolean')throw new Error('TelegramStateInvalid');
  if(s.outbox&&(!Array.isArray(s.outbox.actions)||s.outbox.actions.length>6||
    s.outbox.actions.some((a:any)=>!['send','edit','clear','photo'].includes(a.kind)||!['panel','prompt','retired','brand'].includes(a.role)||
      !['queued','sending','done','uncertain','failed'].includes(a.status)||typeof a.reply?.text!=='string'||a.reply.text.length>4096||
      !Number.isFinite(a.at)||!Number.isSafeInteger(a.attempts)||a.attempts<0||
      (['edit','clear'].includes(a.kind)&&(!Number.isSafeInteger(a.messageId)||a.messageId<=0)))))throw new Error('TelegramStateInvalid');
  if(s.pending&&(!['queued','sending','delivered','uncertain','failed'].includes(s.pending.status)||
    s.pending.updateId!==s.lastUpdateId||typeof s.pending.reply?.text!=='string'||s.pending.reply.text.length>4096||
    !Number.isFinite(s.pending.at)||!Number.isSafeInteger(s.pending.attempts)||s.pending.attempts<0))throw new Error('TelegramStateInvalid');
  return{raw,state:s};
}
/** No memory fallback: loss of shared state must not turn a replay into a new conversation. */
export class RedisStateStore implements StateStore {
  constructor(private redis:Pick<Redis,'get'|'eval'>){}
  async read(key:string){const value=await this.redis.get(key);return value===null?null:parseState(value);}
  async cas(key:string,expected:string|null,state:State){
    const result=await this.redis.eval(STATE_CAS_LUA,[key],[expected===null?'absent':'present',expected||'',JSON.stringify(state),String(STATE_TTL_SECONDS)]);
    if(result!==0&&result!==1)throw new Error('TelegramStateWriteUnknown');
    return result===1;
  }
}
