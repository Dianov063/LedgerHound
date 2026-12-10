import { describe, it, expect } from 'vitest';
import { initialState, reduce, questions, validAnswer, type AssistantState } from '@/lib/assistant/script';
import { decodeSearch, decodeCrypto, decodeReceipt, jsonResponse } from '@/lib/assistant/decode';
import { CATEGORY_OPTIONS, PAYMENT_RAIL_OPTIONS, SALE_CHANNEL_OPTIONS } from '@/lib/payment-report-fields';

export const answers: Record<string,string> = { country:'US', rail:'paypal', paymentIdentifier:'seller@example.invalid', category:'fake_service', saleChannel:'direct_website', itemOrService:'Fictional service', amount:'123.45', currency:'USD', incidentDate:'2026-11-20', description:'A fictitious service was promised. The payment was sent, but nothing was delivered and the seller stopped responding.', reporterEmail:'owner@example.invalid', paymentMethodDetails:'Fictional rail', categoryDetails:'Fictional category', saleChannelDetails:'Fictional channel', searchRail:'all', searchCountry:'all', address:'0x'+'1'.repeat(40) };
export function complete(mode: 'report'|'recipient'|'crypto' = 'report', overrides: Record<string,string> = {}) {
  let state = reduce(initialState(), {type:'start',mode});
  while (state.phase === 'answer') state = reduce(state,{type:'answer',value:{...answers,...overrides}[questions(state)[state.step]]});
  return state;
}
describe('assistant script', () => {
  it.each(['recipient','crypto','report'] as const)('completes the %s path and supports back/edit for every answer', mode => {
    const state = complete(mode); expect(state.phase).toBe('review');
    for (const key of questions(state)) { let edited = reduce(state,{type:'edit',key}); expect(questions(edited)[edited.step]).toBe(key); edited=reduce(edited,{type:'answer',value:state.fields[key]}); expect(edited.phase).toBe('review'); }
    let back = reduce(state,{type:'back'}); expect(questions(back)[back.step]).toBe(questions(state).at(-1));
    while (back.step) { const step=back.step; back=reduce(back,{type:'back'}); expect(back.step).toBe(step-1); }
  });
  it('inserts required Other details when a reviewed selector changes', () => {
    let s=reduce(complete(),{type:'edit',key:'rail'}); s=reduce(s,{type:'answer',value:'other'});
    expect(s.phase).toBe('answer'); expect(questions(s)[s.step]).toBe('paymentMethodDetails');
    expect(reduce(s,{type:'answer',value:'x'}).error).toBe('invalid');
    s=reduce(s,{type:'answer',value:'other rail'}); expect(s.phase).toBe('review');
  });
  it('requires country for a bare phone/account without guessing; supports + country code', () => {
    const state=complete('recipient');
    expect(validAnswer('paymentIdentifier','2125550199',state)).toBe(false);
    expect(validAnswer('paymentIdentifier','+12125550199',state)).toBe(true);
    expect(validAnswer('paymentIdentifier','2125550199',{...state,fields:{...state.fields,searchCountry:'US'}})).toBe(true);
    expect(validAnswer('paymentIdentifier','GB33BUKB20201555555555',{...state,fields:{...state.fields,searchRail:'bank_account'}})).toBe(false);
  });
  it.each([['country','all'],['rail','all'],['category','missing'],['description','x'.repeat(79)],['description','x'.repeat(5001)],['reporterEmail','invalid'],['amount','NaN'],['amount','-1'],['incidentDate','2026-02-31']])('rejects invalid %s', (key,value) => expect(validAnswer(key,value,complete())).toBe(false));
  it('accepts every offered route enum, blank unknown loss/date, and exact description boundaries', () => {
    for (const o of PAYMENT_RAIL_OPTIONS) expect(validAnswer('rail',o.value,complete())).toBe(true);
    for (const o of CATEGORY_OPTIONS) expect(validAnswer('category',o.value,complete())).toBe(true);
    for (const o of SALE_CHANNEL_OPTIONS) expect(validAnswer('saleChannel',o.value,complete())).toBe(true);
    for (const [key,value] of [['description','Ж'.repeat(80)],['description','Ж'.repeat(5000)],['amount',''],['incidentDate','']]) expect(validAnswer(key,value,complete())).toBe(true);
  });
  it('blocks reset, edits and another send while uploading/posting', () => {
    let s=reduce(complete(),{type:'begin',phase:'preparing'});
    for (const action of [{type:'reset'},{type:'edit',key:'amount'},{type:'back'},{type:'start',mode:'report'},{type:'begin',phase:'preparing'}] as const) expect(reduce(s,action)).toBe(s);
    s=reduce(s,{type:'posting',id:s.effectId!}); expect(s.phase).toBe('submitting'); expect(reduce(s,{type:'reset'})).toBe(s);
  });
  it('discards late effects after edit/reset and superseding check', () => {
    const waiting=reduce(complete('recipient'),{type:'begin',phase:'checking'});
    const reset=reduce(waiting,{type:'reset'}); expect(reduce(reset,{type:'success',id:waiting.effectId!,result:{kind:'recipient',matches:[]}})).toBe(reset);
    const edit=reduce(waiting,{type:'edit',key:'paymentIdentifier'}); expect(reduce(edit,{type:'failure',id:waiting.effectId!,error:'checkFailed'})).toBe(edit);
  });
});
describe('response decoding', () => {
  it.each([{},null,{matched:false},{matched:false,identities:[{}]},{matched:true,identities:[]},{matched:true,identities:[{publicEligible:false}]}])('does not turn malformed 200 search into no matches', value => expect(()=>decodeSearch(value)).toThrow());
  it('keeps each public match separate and strips private fields', () => {
    const result=decodeSearch({matched:true,identities:[{identityHash:'a'.repeat(64),identityMask:'p***@example.invalid',country:'US',rail:'paypal',reportCount:2,publicEligible:true,privateIdentifier:'PRIVATE'},{identityHash:'b'.repeat(64),identityMask:'p***@example.invalid',country:'GB',rail:'email',reportCount:4,publicEligible:true}]});
    expect(result.kind).toBe('recipient'); expect(JSON.stringify(result)).not.toContain('PRIVATE'); if(result.kind==='recipient')expect(result.matches.map(m=>m.reportCount)).toEqual([2,4]);
  });
  it('keeps risk and incomplete flags independent', () => expect(decodeCrypto({isFlagged:true,incomplete:true,sources:[{source:'DB',label:'scam'}],unavailableSources:['OFAC']})).toEqual({kind:'crypto',flagged:true,incomplete:true,sources:['DB: scam'],unavailable:['OFAC']}));
  it.each([{}, {isFlagged:false,incomplete:false,sources:[]}, {isFlagged:false,incomplete:false,sources:[],unavailableSources:['OFAC']}, {isFlagged:true,incomplete:false,sources:[],unavailableSources:[]}])('rejects incomplete crypto contracts', value => expect(()=>decodeCrypto(value)).toThrow());
  it('accepts a receipt even when the email failed', () => expect(decodeReceipt({reportId:'MJK12345-ABC123',verificationRequired:true,verificationEmailSent:false}).verificationEmailSent).toBe(false));
  it.each([{}, {reportId:'MJK12345-ABC123',verificationRequired:true}, {reportId:'<script>',verificationRequired:true,verificationEmailSent:true}])('rejects invalid receipts', v=>expect(()=>decodeReceipt(v)).toThrow());
  it.each([500,429,403])('does not interpret HTTP %s as a result', async status => await expect(jsonResponse(new Response('{}',{status}))).rejects.toThrow());
  it('does not interpret HTML as a result', async()=>await expect(jsonResponse(new Response('<html>login</html>'))).rejects.toThrow());
});
