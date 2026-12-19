import type {EmailMessage} from './email-message';
import {sendMailHubMessage,EmailNotSentError,type MailHubSendOptions,type SendResult} from './mailhub-client';
import logger from './logger';
export {EmailNotSentError};
export type {SendResult};
export type EmailTransport='mailhub'|'log';
export type SendEmailOptions=MailHubSendOptions&{transport?:EmailTransport};

export class FrozenEmailTransportError extends Error {
 readonly code='frozen_email_transport_unavailable';
 constructor(){super('Frozen email has an unknown or retired transport; reconcile it manually before sending');}
}
function production(){return [process.env.NODE_ENV,process.env.APP_ENV,process.env.PLATFORM_ENV].some(v=>v?.toLowerCase()==='production');}
export function getEmailTransport(override?:EmailTransport):EmailTransport {
 const value=(override||process.env.EMAIL_TRANSPORT||'mailhub').toLowerCase();
 if(value==='log'&&!production())return 'log';
 if(value==='mailhub')return 'mailhub';
 throw new EmailNotSentError('invalid_email_transport','Only MailHub is available for real delivery');
}
export function frozenEmailTransport(value:unknown):'mailhub'{if(value!=='mailhub')throw new FrozenEmailTransportError();return 'mailhub';}
export function isEmailDeliveryConfigured(){try{return getEmailTransport()==='log'||Boolean(process.env.MAILHUB_API_KEY);}catch{return false;}}
export async function sendEmail(payload:EmailMessage,key?:string,options:SendEmailOptions={}):Promise<SendResult>{
 if(getEmailTransport(options.transport)==='log'){logger.info({transport:'log',idempotency:Boolean(key)},'[email] Local log mode; no external delivery');return 'logged';}
 const timeout=Number(process.env.MAILHUB_TIMEOUT_MS||'10000');
 if(!Number.isFinite(timeout)||timeout<1||timeout>30000)throw new EmailNotSentError('invalid_mailhub_timeout','Invalid MailHub timeout');
 let origin:string;
 try{const u=new URL(process.env.MAILHUB_API_URL||'https://api.hubmail.vip');if(u.protocol!=='https:'||u.username||u.password||u.pathname!=='/'||u.search||u.hash)throw Error();origin=u.origin;}catch{throw new EmailNotSentError('invalid_mailhub_url','Invalid MailHub endpoint');}
 return sendMailHubMessage(payload,key,options,{origin,apiKey:process.env.MAILHUB_API_KEY||'',timeoutMs:timeout});
}
export const sendEmailOnce=sendEmail;
