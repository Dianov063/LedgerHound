// @vitest-environment node
import {expect,it,vi} from 'vitest';
import {TelegramTransport} from '@/lib/telegram/transport';
const token='1234567890:'+ 'X'.repeat(35);
it('uses native entities, styled inline buttons, a separate ForceReply, photo and keyboard retirement',async()=>{
  const calls:any[]=[],request=vi.fn(async(url,options)=>{
    const body=JSON.parse(options.body);calls.push({url:String(url).split('/').at(-1),body,redirect:options.redirect});
    return Response.json({ok:true,result:{message_id:body.message_id||42}});
  });
  const t=new TelegramTransport(token,request as any);
  await t.photo(7,'https://www.ledgerhound.vip/logo-mark-transparent.png','LedgerHound');
  await t.edit(7,42,{text:'A <mask> & B',entities:[{type:'bold',offset:0,length:1}],reply_markup:{inline_keyboard:[[{text:'Check',callback_data:'test',style:'primary'}]]}});
  await t.send(7,{text:'Reply here',reply_markup:{force_reply:true,selective:true}});await t.clear(7,42);
  expect(calls.map(c=>c.url)).toEqual(['sendPhoto','editMessageText','sendMessage','editMessageReplyMarkup']);
  expect(calls[1].body.text).toBe('A <mask> & B');expect(calls[1].body.parse_mode).toBeUndefined();
  expect(calls[1].body.entities).toEqual([{type:'bold',offset:0,length:1}]);
  expect(calls[1].body.reply_markup.inline_keyboard[0][0].style).toBe('primary');
  expect(calls[2].body.reply_markup.inline_keyboard).toBeUndefined();
  expect(calls[3].body.reply_markup.inline_keyboard).toEqual([]);expect(calls.every(c=>c.redirect==='error')).toBe(true);
});
it.each([
  ['Bad Request: message is not modified','success'],
  ['Bad Request: message to edit not found','notEditable'],
  ["Bad Request: message can't be edited",'notEditable'],
  ['private provider error','rejected'],
])('handles definitive edit response %s without leaking descriptions',async(description,kind)=>{
  const t=new TelegramTransport(token,async()=>Response.json({ok:false,description},{status:400}));
  if(kind==='success')expect(await t.edit(7,42,{text:'test'})).toBe(42);
  else await expect(t.edit(7,42,{text:'test'})).rejects.toMatchObject({kind});
});
it.each(['network','5xx','malformed','wrong-id'])('never treats an ambiguous edit (%s) as a safe send fallback',async mode=>{
  const request=async()=>{
    if(mode==='network')throw new Error('private '+token);
    if(mode==='malformed')return new Response('not json');
    if(mode==='wrong-id')return Response.json({ok:true,result:{message_id:43}});
    return Response.json({ok:false,description:'private'},{status:502});
  };
  await expect(new TelegramTransport(token,request).edit(7,42,{text:'test'})).rejects.toMatchObject({kind:'uncertain'});
});
