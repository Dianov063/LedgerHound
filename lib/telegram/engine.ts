import {randomBytes} from 'crypto';
import {PAYMENT_RAIL_OPTIONS,ISO_COUNTRY_CODES} from '@/lib/payment-report-fields';
import {paymentSearchNeedsCountry} from '@/lib/payment-recipient-search';
import {translatePaymentSafety} from '@/lib/payment-safety-i18n';
import {copy,languageNames,localeOf,LOCALES,type Locale} from './copy';
import type {ActorUpdate} from './protocol';

export type Markup={inline_keyboard?:Record<string,unknown>[][];force_reply?:boolean;selective?:boolean};
export interface Reply {text:string;reply_markup?:Markup}
export interface State {
  v:1;nonce:string;revision:number;locale:Locale;phase:'menu'|'method'|'country'|'countryCode'|'recipient';
  rail:string;country:string;expiresAt:number;lastUpdateId:number;promptMessageId?:number;
  pending?:{updateId:number;status:'queued'|'sending'|'delivered'|'uncertain'|'failed';reply:Reply;at:number;owner?:string;attempts:number};
}
export interface PublicMatch{identityHash:string;identityMask:string;country:string;rail:string;reportCount:number}
export type Search=(input:{rail:string;country:string;paymentIdentifier:string;actor:string})=>Promise<PublicMatch[]>;
export const SESSION_MS=20*60*1000;
export function initial(language:unknown,now:number):State {
  return{v:1,nonce:randomBytes(6).toString('hex'),revision:0,locale:localeOf(language),phase:'menu',rail:'all',country:'all',expiresAt:now+SESSION_MS,lastUpdateId:-1};
}
const code=(s:State,action:string,value='')=>`lh:${s.nonce}:${s.revision.toString(36)}:${action}:${value}`;
const button=(s:State,text:string,action:string,value='')=>({text,callback_data:code(s,action,value)});
const rows=(buttons:Record<string,unknown>[])=>Array.from({length:Math.ceil(buttons.length/2)},(_,n)=>buttons.slice(n*2,n*2+2));
const formUrl=(s:State,origin:string)=>`${origin}${s.locale==='en'?'':'/'+s.locale}/payment-safety?mode=report`;
export function menu(s:State,origin:string):Reply {
  const t=copy(s.locale);
  return{text:`LedgerHound\n${t.welcome}\n\n${t.privacy}`,reply_markup:{inline_keyboard:[
    [button(s,t.recipient,'check')],[{text:t.report,web_app:{url:formUrl(s,origin)}}],
    [button(s,t.language,'language'),{text:t.website,url:`${origin}${s.locale==='en'?'':'/'+s.locale}`}],
  ]}};
}
function prompt(s:State,origin:string):Reply {
  const t=copy(s.locale);
  if(s.phase==='menu')return menu(s,origin);
  if(s.phase==='method')return{text:t.questions.searchRail,reply_markup:{inline_keyboard:rows([
    button(s,t.allMethods,'rail','all'),...PAYMENT_RAIL_OPTIONS.map(o=>button(s,translatePaymentSafety(s.locale,o.label),'rail',o.value))])}};
  if(s.phase==='country')return{text:t.questions.searchCountry,reply_markup:{inline_keyboard:rows([
    button(s,t.allCountries,'country','all'),...['US','GB','CA','DE','FR','ES','RU','UA','AE','CN'].map(c=>button(s,new Intl.DisplayNames([s.locale],{type:'region'}).of(c)||c,'country',c)),button(s,t.otherCountry,'country','OTHER'),button(s,t.country,'custom')])}};
  return{text:s.phase==='countryCode'?t.countryCode:t.questions.paymentIdentifier,reply_markup:{force_reply:true,selective:true}};
}
function results(s:State,matches:PublicMatch[],origin:string):Reply {
  const t=copy(s.locale);
  const lines=matches.slice(0,8).map(m=>`${m.identityMask.slice(0,160)}\n${m.country.slice(0,5)} · ${PAYMENT_RAIL_OPTIONS.find(p=>p.value===m.rail)?.label||m.rail} · ${t.reportsCount.replace('{count}',String(m.reportCount))}`);
  return{text:[matches.length?t.matches:t.noMatch,...lines,t.notGuarantee,matches.length>8?t.more:''].filter(Boolean).join('\n\n').slice(0,4000),reply_markup:menu(s,origin).reply_markup};
}
/** No report POST: complaint intake stays in the existing secure Web App form. */
export async function transition(previous:State,u:ActorUpdate,search:Search,actor:string,origin:string,now:number):Promise<{state:State;reply?:Reply;stale?:boolean}> {
  const s:State={...previous,revision:previous.revision+1,expiresAt:now+SESSION_MS,pending:undefined,promptMessageId:undefined};
  const t=copy(s.locale), text=u.text?.trim()||'', command=text.split(/\s/)[0].toLowerCase().replace(/@ledgerhoundbot$/,'');
  if(['method','country','countryCode','recipient'].includes(previous.phase)&&previous.expiresAt<now&&!command.startsWith('/')){
    s.phase='menu';s.nonce=randomBytes(6).toString('hex');return{state:s,reply:{...menu(s,origin),text:t.stale+'\n\n'+menu(s,origin).text}};
  }
  if(['/start','/cancel'].includes(command)){s.phase='menu';s.nonce=randomBytes(6).toString('hex');return{state:s,reply:menu(s,origin)};}
  if(command==='/check'){s.phase='method';s.rail='all';s.country='all';return{state:s,reply:prompt(s,origin)};}
  if(command==='/report'){s.phase='menu';return{state:s,reply:{...menu(s,origin),text:t.reportInfo}};}
  if(command==='/help'||command==='/privacy'){s.phase='menu';return{state:s,reply:{...menu(s,origin),text:`${t.intro}\n\n${t.privacy}\n\n${t.reportInfo}`}};}
  if(command==='/language')return{state:s,reply:{text:'Language / Язык',reply_markup:{inline_keyboard:rows(LOCALES.map(l=>button(s,languageNames[l],'locale',l)))}}};
  if(u.callback){
    const [prefix,nonce,revision,action,value,extra]=u.callback.data.split(':');
    if(prefix!=='lh'||nonce!==previous.nonce||revision!==previous.revision.toString(36)||extra!==undefined||u.callback.messageId!==previous.promptMessageId)return{state:previous,stale:true};
    if(action==='check'){s.phase='method';s.rail='all';s.country='all';}
    else if(action==='language')return{state:s,reply:{text:'Language / Язык',reply_markup:{inline_keyboard:rows(LOCALES.map(l=>button(s,languageNames[l],'locale',l)))}}};
    else if(action==='locale'&&LOCALES.includes(value as Locale)){s.locale=value as Locale;s.phase='menu';}
    else if(action==='rail'&&previous.phase==='method'&&(value==='all'||PAYMENT_RAIL_OPTIONS.some(o=>o.value===value))){s.rail=value;s.phase='country';}
    else if(action==='country'&&previous.phase==='country'&&(value==='all'||value==='OTHER'||(ISO_COUNTRY_CODES as readonly string[]).includes(value))){s.country=value;s.phase='recipient';}
    else if(action==='custom'&&previous.phase==='country')s.phase='countryCode';
    else return{state:previous,stale:true};
    return{state:s,reply:prompt(s,origin)};
  }
  if(previous.phase==='countryCode'||previous.phase==='recipient'){
    if(!text||u.replyTo!==previous.promptMessageId)return{state:s,reply:{...prompt(s,origin),text:t.reply+'\n\n'+prompt(s,origin).text}};
    if(previous.phase==='countryCode'){
      const country=text.toUpperCase();if(!(ISO_COUNTRY_CODES as readonly string[]).includes(country))return{state:s,reply:prompt(s,origin)};
      s.country=country;s.phase='recipient';return{state:s,reply:prompt(s,origin)};
    }
    if(text.length<3||text.length>320)return{state:s,reply:{...prompt(s,origin),text:t.errors.invalid+'\n\n'+prompt(s,origin).text}};
    if(paymentSearchNeedsCountry(s.country,s.rail==='all'?undefined:s.rail,text)){
      s.phase='country';return{state:s,reply:{...prompt(s,origin),text:t.errors.countryNeeded+'\n\n'+prompt(s,origin).text}};
    }
    s.phase='menu';
    try{return{state:s,reply:results(s,await search({rail:s.rail,country:s.country,paymentIdentifier:text,actor}),origin)};}
    catch{return{state:s,reply:{...menu(s,origin),text:t.errors.checkFailed+'\n\n'+t.notGuarantee}};}
  }
  s.phase='menu';return{state:s,reply:menu(s,origin)};
}
