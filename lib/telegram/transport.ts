import type {Reply} from './engine';
import {readSmallJson} from './protocol';
export class DeliveryError extends Error {
  constructor(readonly kind:'uncertain'|'retry'|'rejected'){super('TelegramDelivery'+kind);}
}
export interface Transport {send(chatId:number,reply:Reply):Promise<number>;answer(callbackId:string,text?:string):Promise<void>}
export class TelegramTransport implements Transport {
  constructor(private token:string,private request:typeof fetch=fetch){}
  private async call(method:'sendMessage'|'answerCallbackQuery',body:unknown):Promise<any>{
    let response:Response;
    try{response=await this.request(`https://api.telegram.org/bot${this.token}/${method}`,{
      method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body),cache:'no-store',signal:AbortSignal.timeout(8000),redirect:'error',
    });}catch{throw new DeliveryError('uncertain');}
    let data:any;try{data=await readSmallJson(response,65536);}catch{throw new DeliveryError('uncertain');}
    if(!response.ok||data.ok!==true){
      if(response.status===429&&data.ok===false)throw new DeliveryError('retry');
      if(response.status>=400&&response.status<500&&data.ok===false)throw new DeliveryError('rejected');
      throw new DeliveryError('uncertain');
    }
    return data.result;
  }
  async send(chatId:number,reply:Reply){
    const result=await this.call('sendMessage',{chat_id:chatId,...reply,link_preview_options:{is_disabled:true}});
    if(!Number.isSafeInteger(result?.message_id)||result.message_id<=0)throw new DeliveryError('uncertain');
    return result.message_id;
  }
  async answer(callbackId:string,text?:string){await this.call('answerCallbackQuery',{callback_query_id:callbackId,...(text?{text}:{})});}
}
