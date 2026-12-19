import {createHash} from 'node:crypto';
import type {EmailMessage} from '@/lib/email-message';
import type {SendEmailOptions,SendResult} from '@/lib/idempotent-email';
type Actual=typeof import('@/lib/idempotent-email');

/** Business-boundary stand-in. Actual MailHub wire mapping is tested separately. */
export const sentEmails:EmailMessage[]=[];
export const mailFailures:({name:string;message:string}|null)[]=[];
const accepted=new Map<string,string>();
let wire=false;
export function resetMailHub(){sentEmails.length=0;mailFailures.length=0;accepted.clear();wire=false;}
export function useRealMailHubTransport(){wire=true;}
export function mockMailHubModule(actual:Actual){
 const send=async(payload:EmailMessage,key?:string,options?:SendEmailOptions):Promise<SendResult>=>{
  if(wire)return actual.sendEmail(payload,key,options);
  if(actual.getEmailTransport(options?.transport)==='log')return 'logged';
  const failure=mailFailures.shift();if(failure)throw new actual.EmailNotSentError(failure.name,failure.message);
  const fingerprint=createHash('sha256').update(JSON.stringify({...payload,attachments:payload.attachments?.map(a=>({...a,content:createHash('sha256').update(a.content).digest('hex')}))})).digest('hex');
  if(key&&accepted.has(key)){
   if(accepted.get(key)!==fingerprint)throw new actual.EmailNotSentError('idempotency_key_conflict','Different payload under the same key');
   return 'already-sent';
  }
  if(key)accepted.set(key,fingerprint);
  sentEmails.push({...payload,attachments:payload.attachments?.map(a=>({...a,content:typeof a.content==='string'?a.content:Buffer.from(a.content)}))});
  return 'sent';
 };
 return {...actual,sendEmail:send,sendEmailOnce:send};
}
