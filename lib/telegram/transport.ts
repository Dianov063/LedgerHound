import type {Reply} from './engine';
import {readSmallJson} from './protocol';
export class DeliveryError extends Error {
  constructor(readonly kind:'uncertain'|'retry'|'rejected'|'notEditable'){super('TelegramDelivery'+kind);}
}
export interface Transport {
  send(chatId:number,reply:Reply):Promise<number>;
  edit(chatId:number,messageId:number,reply:Reply):Promise<number>;
  clear(chatId:number,messageId:number):Promise<void>;
  photo(chatId:number,url:string,caption:string):Promise<number>;
  answer(callbackId:string,text?:string):Promise<void>;
}
export class TelegramTransport implements Transport {
  constructor(private token:string,private request:typeof fetch=fetch){}
  private async call(method:'sendMessage'|'editMessageText'|'editMessageReplyMarkup'|'sendPhoto'|'answerCallbackQuery',body:any):Promise<any>{
    let response:Response;
    try{response=await this.request(`https://api.telegram.org/bot${this.token}/${method}`,{
      method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body),cache:'no-store',signal:AbortSignal.timeout(8000),redirect:'error',
    });}catch{throw new DeliveryError('uncertain');}
    let data:any;try{data=await readSmallJson(response,65536);}catch{throw new DeliveryError('uncertain');}
    if(!response.ok||data.ok!==true){
      if(response.status===429&&data.ok===false)throw new DeliveryError('retry');
      // Only exact, definitive edit errors permit a send fallback. Provider text never escapes this method.
      if(response.status===400&&data.ok===false&&method.startsWith('editMessage')){
        if(data.description==='Bad Request: message is not modified')return{message_id:body.message_id};
        if(['Bad Request: message to edit not found',"Bad Request: message can't be edited"].includes(data.description))throw new DeliveryError('notEditable');
      }
      if(response.status>=400&&response.status<500&&data.ok===false)throw new DeliveryError('rejected');
      throw new DeliveryError('uncertain');
    }
    return data.result;
  }
  private messageId(result:any){
    if(!Number.isSafeInteger(result?.message_id)||result.message_id<=0)throw new DeliveryError('uncertain');
    return result.message_id as number;
  }
  async send(chatId:number,reply:Reply){return this.messageId(await this.call('sendMessage',{chat_id:chatId,...reply,link_preview_options:{is_disabled:true}}));}
  async edit(chatId:number,messageId:number,reply:Reply){
    const result=await this.call('editMessageText',{chat_id:chatId,message_id:messageId,...reply,link_preview_options:{is_disabled:true}});
    const actual=this.messageId(result);if(actual!==messageId)throw new DeliveryError('uncertain');return actual;
  }
  async clear(chatId:number,messageId:number){await this.call('editMessageReplyMarkup',{chat_id:chatId,message_id:messageId,reply_markup:{inline_keyboard:[]}});}
  async photo(chatId:number,url:string,caption:string){return this.messageId(await this.call('sendPhoto',{chat_id:chatId,photo:url,caption}));}
  async answer(callbackId:string,text?:string){await this.call('answerCallbackQuery',{callback_query_id:callbackId,...(text?{text}:{})});}
}
