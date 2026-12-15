import {timingSafeEqual} from 'crypto';
import {Redis} from '@upstash/redis';
import {NextRequest} from 'next/server';
import {getPublicOrigin} from '@/lib/public-origin';
import {decodeUpdate,readSmallJson} from '@/lib/telegram/protocol';
import {RedisStateStore} from '@/lib/telegram/store';
import {TelegramTransport} from '@/lib/telegram/transport';
import {handleUpdate} from '@/lib/telegram/service';
import {search} from '@/lib/telegram/search';

export const dynamic='force-dynamic';
export const revalidate=0;
export const maxDuration=30;
export async function POST(req:NextRequest){
  if(process.env.TELEGRAM_BOT_ENABLED!=='true')return Response.json({error:'Not found'},{status:404});
  const secret=process.env.TELEGRAM_WEBHOOK_SECRET||'',provided=req.headers.get('x-telegram-bot-api-secret-token')||'';
  if(secret.length<32)return Response.json({error:'Unavailable'},{status:503});
  const a=Buffer.from(secret),b=Buffer.from(provided);
  if(a.length!==b.length||!timingSafeEqual(a,b))return Response.json({error:'Unauthorized'},{status:403});
  try{
    const token=process.env.TELEGRAM_BOT_TOKEN||'',stateSecret=process.env.TELEGRAM_STATE_SECRET||'';
    const botId=process.env.TELEGRAM_BOT_ID||'';
    if(!/^\d{6,12}:[A-Za-z0-9_-]{20,}$/.test(token)||token.split(':')[0]!==botId||stateSecret.length<32||
       !process.env.UPSTASH_REDIS_REST_URL||!process.env.UPSTASH_REDIS_REST_TOKEN)throw new Error('TelegramConfigInvalid');
    let body:unknown;
    try{body=await readSmallJson(req);}catch(e){
      if(e instanceof SyntaxError)return Response.json({error:'Invalid JSON'},{status:400});throw e;
    }
    const update=decodeUpdate(body);
    if(!update)return Response.json({ok:true});
    const status=await handleUpdate(update,{store:new RedisStateStore(new Redis({url:process.env.UPSTASH_REDIS_REST_URL,token:process.env.UPSTASH_REDIS_REST_TOKEN,retry:false,signal:()=>AbortSignal.timeout(3000)})),
      transport:new TelegramTransport(token),search,stateSecret,botId,origin:getPublicOrigin(req),now:Date.now});
    return Response.json({ok:status==='ok'},status==='ok'?{}:{status:503});
  }catch(error){
    const name=error instanceof Error?error.message:'';
    if(name==='PayloadTooLarge')return Response.json({error:'Payload too large'},{status:413});
    // Never log the raw update, provider URL/error, credentials, actor or recipient query.
    console.error('[telegram] update could not be completed');
    return Response.json({error:'Temporarily unavailable'},{status:503});
  }
}
