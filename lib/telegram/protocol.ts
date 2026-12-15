export interface ActorUpdate {
  updateId:number; userId:number; chatId:number; language?:string;
  text?:string; replyTo?:number; callback?:{id:string;data:string;messageId:number};
}
const positive=(v:unknown):v is number=>Number.isSafeInteger(v)&&Number(v)>0;
/** Telegram bodies are untrusted even after the webhook secret check. Private chats only. */
export function decodeUpdate(raw:unknown):ActorUpdate|null {
  if(!raw||typeof raw!=='object')return null;
  const u=raw as Record<string,any>;
  if(!Number.isSafeInteger(u.update_id)||u.update_id<0)return null;
  const callback=u.callback_query;
  const m=callback?callback.message:u.message;
  const user=callback?callback.from:m?.from;
  if(!m||m.chat?.type!=='private'||!positive(m.chat.id)||!positive(user?.id)||user.is_bot===true||m.chat.id!==user.id||!positive(m.message_id))return null;
  const result:ActorUpdate={updateId:u.update_id,userId:user.id,chatId:m.chat.id,language:typeof user.language_code==='string'?user.language_code:undefined};
  if(callback){
    if(typeof callback.id!=='string'||callback.id.length>256||typeof callback.data!=='string'||Buffer.byteLength(callback.data)>64)return null;
    result.callback={id:callback.id,data:callback.data,messageId:m.message_id};
  }else if(typeof m.text==='string'&&m.text.length<=4096){
    result.text=m.text;result.replyTo=positive(m.reply_to_message?.message_id)?m.reply_to_message.message_id:undefined;
  }
  return result;
}
export async function readSmallJson(req:Request|Response,limit=32768):Promise<unknown>{
  if(Number(req.headers.get('content-length')||0)>limit)throw new Error('PayloadTooLarge');
  if(!req.body)throw new Error('InvalidBody');
  const reader=req.body.getReader(),chunks:Uint8Array[]=[];let total=0;
  try{while(true){const r=await reader.read();if(r.done)break;total+=r.value.byteLength;
    if(total>limit){await reader.cancel();throw new Error('PayloadTooLarge');}chunks.push(r.value);}}
  finally{reader.releaseLock();}
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
