import {randomBytes} from 'crypto';
import {PAYMENT_RAIL_OPTIONS,ISO_COUNTRY_CODES} from '@/lib/payment-report-fields';
import {paymentSearchNeedsCountry} from '@/lib/payment-recipient-search';
import {translatePaymentSafety} from '@/lib/payment-safety-i18n';
import {copy,languageNames,localeOf,LOCALES,type Locale} from './copy';
import {chatCopy} from './chat-copy';
import type {ActorUpdate} from './protocol';

export type Markup={inline_keyboard?:Record<string,unknown>[][];force_reply?:boolean;selective?:boolean};
export interface Reply {text:string;reply_markup?:Markup;entities?:{type:'bold';offset:number;length:number}[]}
export interface Action {
  kind:'send'|'edit'|'clear'|'photo';role:'panel'|'prompt'|'retired'|'brand';reply:Reply;messageId?:number;
  status:'queued'|'sending'|'done'|'uncertain'|'failed';at:number;attempts:number;owner?:string;
}
export interface State {
  v:1;nonce:string;revision:number;locale:Locale;phase:'menu'|'method'|'country'|'countryCode'|'recipient';
  rail:string;country:string;expiresAt:number;lastUpdateId:number;promptMessageId?:number;panelMessageId?:number;
  view?:'home'|'language'|'about'|'result';brandAttempted?:boolean;
  outbox?:{updateId:number;actions:Action[]};
  // Kept readable by the previous release. In-flight multi-action delivery is mirrored as
  // uncertain so rollback can never re-send it as a legacy single-message delivery.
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
export const titled=(text:string,reply_markup?:Markup):Reply=>({text,entities:[{type:'bold',offset:0,length:text.split('\n')[0].length}],...(reply_markup?{reply_markup}:{})});
const nav=(s:State)=>[button(s,chatCopy[s.locale].back,'back'),button(s,chatCopy[s.locale].home,'home')];
export function menu(s:State,origin:string):Reply {
  const t=copy(s.locale),c=chatCopy[s.locale];
  return titled(`LedgerHound\n${c.welcome}`,{inline_keyboard:[
    [{...button(s,c.check,'check'),style:'primary'}],[{text:c.report,web_app:{url:formUrl(s,origin)}}],
    [button(s,t.language,'language'),button(s,c.about,'about')],
  ]});
}
const countryLabel=(s:State)=>s.country==='all'?copy(s.locale).allCountries:s.country==='OTHER'?copy(s.locale).otherCountry:new Intl.DisplayNames([s.locale],{type:'region'}).of(s.country)||s.country;
const railLabel=(s:State)=>s.rail==='all'?copy(s.locale).allMethods:translatePaymentSafety(s.locale,PAYMENT_RAIL_OPTIONS.find(o=>o.value===s.rail)?.label||s.rail);
export function screen(s:State,origin:string):Reply {
  const t=copy(s.locale),c=chatCopy[s.locale];
  if(s.view==='language')return titled(t.language,{inline_keyboard:[...rows(LOCALES.map(l=>button(s,languageNames[l],'locale',l))),nav(s)]});
  if(s.view==='about')return titled(`${c.about}\n\n${t.privacy}\n\n${t.reportInfo}`,{inline_keyboard:[[{text:t.website,url:`${origin}${s.locale==='en'?'':'/'+s.locale}`}],nav(s)]});
  if(s.phase==='menu')return menu(s,origin);
  if(s.phase==='method')return titled(c.method,{inline_keyboard:[
    [button(s,t.allMethods,'rail','all')],...rows(PAYMENT_RAIL_OPTIONS.map(o=>button(s,translatePaymentSafety(s.locale,o.label),'rail',o.value))),nav(s)]});
  if(s.phase==='country')return titled(`${c.country}\n${c.selected}: ${railLabel(s)}`,{inline_keyboard:[
    [button(s,t.allCountries,'country','all')],...rows(['US','GB','CA','DE','FR','ES','RU','UA','AE','CN'].map(v=>button(s,new Intl.DisplayNames([s.locale],{type:'region'}).of(v)||v,'country',v))),
    [button(s,t.otherCountry,'country','OTHER'),button(s,t.country,'custom')],nav(s)]});
  return titled(`${s.phase==='countryCode'?c.country:c.recipient}\n${c.selected}: ${railLabel(s)}${s.phase==='recipient'?' · '+countryLabel(s):''}\n\n${c.enter}`,{inline_keyboard:[nav(s)]});
}
export function inputPrompt(s:State):Reply {
  return{text:s.phase==='countryCode'?chatCopy[s.locale].codeInput:chatCopy[s.locale].recipientInput,reply_markup:{force_reply:true,selective:true}};
}
function results(s:State,matches:PublicMatch[],origin:string):Reply {
  const t=copy(s.locale);
  const safe=(v:string,max:number)=>v.replace(/[\r\n\u0000-\u001f\u007f]/g,' ').slice(0,max);
  const lines=matches.slice(0,8).map(m=>`${safe(m.identityMask,160)}\n${safe(m.country,5)} · ${translatePaymentSafety(s.locale,PAYMENT_RAIL_OPTIONS.find(p=>p.value===m.rail)?.label||safe(m.rail,40))} · ${t.reportsCount.replace('{count}',String(m.reportCount))}`);
  const reply=titled([matches.length?t.matches:t.noMatch,...lines,t.notGuarantee,matches.length>8?t.more:''].filter(Boolean).join('\n\n').slice(0,4000),menu(s,origin).reply_markup);
  reply.reply_markup!.inline_keyboard!.push(nav(s));return reply;
}
export interface Change {state:State;reply?:Reply;input?:Reply;freshPanel?:boolean;stale?:boolean}
/** No report POST: complaint intake stays in the existing secure Web App form. */
export async function transition(previous:State,u:ActorUpdate,search:Search,actor:string,origin:string,now:number):Promise<Change> {
  const s:State={...previous,revision:previous.revision+1,expiresAt:now+SESSION_MS,pending:undefined,outbox:undefined,promptMessageId:undefined};
  const t=copy(s.locale),text=u.text?.trim()||'',command=text.split(/\s/)[0].toLowerCase().replace(/@ledgerhoundbot$/,'');
  const render=(prefix='',freshPanel=false):Change=>({state:s,reply:prefix?{...screen(s,origin),text:prefix+'\n\n'+screen(s,origin).text,entities:undefined}:screen(s,origin),
    ...(['recipient','countryCode'].includes(s.phase)?{input:inputPrompt(s)}:{}),freshPanel});
  if(previous.expiresAt<now&&!command.startsWith('/')){s.phase='menu';s.view='home';s.nonce=randomBytes(6).toString('hex');return render(t.stale,true);}
  if(['/start','/cancel'].includes(command)){s.phase='menu';s.view='home';s.nonce=randomBytes(6).toString('hex');return render('',true);}
  if(command==='/check'){s.phase='method';s.view='home';s.rail='all';s.country='all';return render('',true);}
  if(['/report','/help','/privacy'].includes(command)){s.phase='menu';s.view=command==='/report'?'home':'about';return render(command==='/report'?t.reportInfo:'',true);}
  if(command==='/language'){s.phase='menu';s.view='language';return render('',true);}
  if(u.callback){
    const [prefix,nonce,revision,action,value,extra]=u.callback.data.split(':');
    // Legacy non-input screens used promptMessageId for their inline keyboard.
    const panel=previous.panelMessageId??(previous.pending?.reply.reply_markup?.inline_keyboard?previous.promptMessageId:undefined);
    if(prefix!=='lh'||nonce!==previous.nonce||revision!==previous.revision.toString(36)||extra!==undefined||u.callback.messageId!==panel)return{state:previous,stale:true};
    if(action==='home'){s.phase='menu';s.view='home';}
    else if(action==='back'){
      if(previous.view==='result')s.phase='recipient';
      else if(previous.phase==='country')s.phase='method';
      else if(previous.phase==='countryCode'||previous.phase==='recipient')s.phase='country';
      else s.phase='menu';s.view='home';
    }
    else if(action==='check'){s.phase='method';s.view='home';s.rail='all';s.country='all';}
    else if(action==='language'||action==='about'){s.phase='menu';s.view=action;}
    else if(action==='locale'&&LOCALES.includes(value as Locale)){s.locale=value as Locale;s.phase='menu';s.view='home';}
    else if(action==='rail'&&previous.phase==='method'&&(value==='all'||PAYMENT_RAIL_OPTIONS.some(o=>o.value===value))){s.rail=value;s.phase='country';}
    else if(action==='country'&&previous.phase==='country'&&(value==='all'||value==='OTHER'||(ISO_COUNTRY_CODES as readonly string[]).includes(value))){s.country=value;s.phase='recipient';}
    else if(action==='custom'&&previous.phase==='country')s.phase='countryCode';
    else return{state:previous,stale:true};
    // Recover on a fresh message after an ambiguous edit, never re-use a potentially late-edited panel.
    s.panelMessageId=panel;return render();
  }
  if(previous.phase==='countryCode'||previous.phase==='recipient'){
    if(!previous.promptMessageId||!text||u.replyTo!==previous.promptMessageId)return render(t.reply,true);
    if(previous.phase==='countryCode'){
      const country=text.toUpperCase();if(!(ISO_COUNTRY_CODES as readonly string[]).includes(country))return render(t.errors.invalid,true);
      s.country=country;s.phase='recipient';return render('',true);
    }
    if(text.length<3||text.length>320)return render(t.errors.invalid,true);
    if(paymentSearchNeedsCountry(s.country,s.rail==='all'?undefined:s.rail,text)){s.phase='country';return render(t.errors.countryNeeded,true);}
    s.phase='menu';s.view='result';
    try{return{state:s,reply:results(s,await search({rail:s.rail,country:s.country,paymentIdentifier:text,actor}),origin),freshPanel:true};}
    catch{const reply=results(s,[],origin);reply.text=t.errors.checkFailed+'\n\n'+t.notGuarantee;reply.entities=undefined;return{state:s,reply,freshPanel:true};}
  }
  s.phase='menu';s.view='home';return render('',true);
}
