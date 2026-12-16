/** Local-only visual preview. No Telegram, storage, mail or search-provider network access. */
import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {handleUpdate,type Dependencies,actorKey} from '../../lib/telegram/service';
import {parseState,type StateStore} from '../../lib/telegram/store';
import type {Reply} from '../../lib/telegram/engine';
const values=new Map<string,string>();
const store:StateStore={async read(key){const v=values.get(key);return v?parseState(v):null;},async cas(key,expected,state){if((values.get(key)||null)!==expected)return false;values.set(key,JSON.stringify(state));return true;}};
type Message={id:number;reply?:Reply;photo?:boolean;caption?:string;user?:boolean};
let messages:Message[]=[],id=0,update=0,language='ru',mode='none';
const deps:Dependencies={store,botId:'1234567890',stateSecret:'local-preview-fictional-secret',origin:'https://www.ledgerhound.vip',now:Date.now,
  search:async()=>{if(mode==='unavailable')throw new Error('Preview outage');return mode==='match'?[{identityHash:'fictional',identityMask:'qa***@example.invalid',rail:'email',country:'US',reportCount:3}]:[];},
  transport:{async send(chatId,reply){messages.push({id:++id,reply});return id;},async edit(chatId,messageId,reply){messages.find(m=>m.id===messageId)!.reply=reply;return messageId;},
    async clear(chatId,messageId){const m=messages.find(m=>m.id===messageId);if(m?.reply)m.reply={...m.reply,reply_markup:{inline_keyboard:[]}};},
    async photo(chatId,url,caption){messages.push({id:++id,photo:true,caption});return id;},async answer(){}}};
const key=actorKey(deps.stateSecret,deps.botId,42);
const htmlPath=new URL('./preview.html',import.meta.url);
const logo=readFileSync(new URL('../../public/logo-mark-transparent.png',import.meta.url));
let busy=false;
createServer(async(req,res)=>{
  res.setHeader('Cache-Control','no-store');
  if(req.method==='GET'&&req.url==='/'){res.setHeader('Content-Type','text/html; charset=utf-8');res.end(readFileSync(htmlPath));return;}
  if(req.method==='GET'&&req.url==='/logo.png'){res.setHeader('Content-Type','image/png');res.end(logo);return;}
  if(req.method!=='POST'||req.url!=='/preview'||!['http://127.0.0.1:3089','http://localhost:3089'].includes(req.headers.origin||'')){res.writeHead(403);res.end();return;}
  if(busy){res.writeHead(409);res.end();return;}busy=true;
  try{
    let data='';for await(const chunk of req){data+=chunk;if(data.length>10000)throw new Error('large');}
    const body=JSON.parse(data);mode=['none','match','unavailable'].includes(body.mode)?body.mode:'none';
    if(body.reset){values.clear();messages=[];id=0;language=['ru','en','es','fr','ar','zh'].includes(body.locale)?body.locale:'ru';}
    const previous=(await store.read(key))?.state;
    const text=body.text||'/start';
    if(body.text)messages.push({id:++id,user:true,reply:{text:body.text}});
    await handleUpdate({userId:42,chatId:42,updateId:++update,language,...(body.callback?{callback:{id:'preview',data:body.callback,messageId:body.messageId}}:{text,replyTo:previous?.promptMessageId})},deps);
    const state=(await store.read(key))!.state;
    res.setHeader('Content-Type','application/json; charset=utf-8');res.end(JSON.stringify({messages,phase:state.phase,locale:state.locale}));
  }catch{res.writeHead(500);res.end('{"error":"Local preview failed"}');}finally{busy=false;}
}).listen(3089,'127.0.0.1',()=>console.log('Local preview: http://127.0.0.1:3089 — fictional data only; no external requests'));
