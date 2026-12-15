import {Redis} from '@upstash/redis';
import {Ratelimit} from '@upstash/ratelimit';
import {searchPublicPaymentIdentities,type PaymentRail} from '@/lib/non-crypto-scam-db';
import type {Search} from './engine';
import {decodeSearch} from '@/lib/assistant/decode';
/** Search public summaries only; bot transport IP is never passed as a victim's network identity. */
export const search:Search=async input=>{
  if(!process.env.UPSTASH_REDIS_REST_URL||!process.env.UPSTASH_REDIS_REST_TOKEN)throw new Error('TelegramSearchUnavailable');
  const redis=new Redis({url:process.env.UPSTASH_REDIS_REST_URL,token:process.env.UPSTASH_REDIS_REST_TOKEN,retry:false,signal:()=>AbortSignal.timeout(3000)});
  for(const [prefix,actor,limit]of [['telegram-recipient-search',input.actor,60],['telegram-recipient-search-global','all',6000]] as const){
    const result=await new Ratelimit({redis,prefix,limiter:Ratelimit.fixedWindow(limit,'1 h'),analytics:false,timeout:3500}).limit(actor);
    if(!result.success||result.reason==='timeout')throw new Error('TelegramSearchUnavailable');
  }
  const rows=await searchPublicPaymentIdentities({rail:input.rail==='all'?undefined:input.rail as PaymentRail,country:input.country==='all'?undefined:input.country,paymentIdentifier:input.paymentIdentifier,signal:AbortSignal.timeout(9000)});
  const decoded=decodeSearch({matched:rows.length>0,identities:rows});
  if(decoded.kind!=='recipient')throw new Error('TelegramSearchUnavailable');
  return decoded.matches;
};
