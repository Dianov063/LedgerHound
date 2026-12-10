import { beforeEach, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { resetS3, s3Store } from './helpers/aws-s3-mock';
vi.mock('@aws-sdk/client-s3',()=>import('./helpers/aws-s3-mock'));
vi.mock('@/lib/payment-safety-emails',()=>({sendPaymentReportVerification:vi.fn(async()=>{})}));
import { POST } from '@/app/api/non-crypto-scam-database/report/route';
import { issueSubmissionSession } from '@/lib/payment-report-abuse';
import { PAYMENT_RAIL_OPTIONS } from '@/lib/payment-report-fields';
import { initialState, reduce, questions } from '@/lib/assistant/script';
import { decodeReceipt } from '@/lib/assistant/decode';
process.env.AWS_S3_BUCKET ||= 'fictional-bucket';
let sequence=0;
beforeEach(()=>resetS3());
it.each(PAYMENT_RAIL_OPTIONS.map(o=>o.value))('the actual report route accepts a complete assistant conversation for %s',async rail=>{
  sequence++;const ip=`203.0.113.${sequence}`;
  const identifier=['phone','zelle','apple_cash'].includes(rail)?'+12125550199':rail==='iban'?'DE89370400440532013000':rail==='bank_account'?'9876543210':rail==='email'||rail==='paypal'?'seller@example.invalid':'fictionalSeller';
  const values:Record<string,string>={country:'US',rail,paymentMethodDetails:'Other fictional rail',paymentIdentifier:identifier,category:'other',categoryDetails:'Other fictional incident',saleChannel:'other',saleChannelDetails:'Other fictional channel',itemOrService:'Fictional service',amount:'123.45',currency:'EUR',incidentDate:'2026-11-20',description:'Ж'.repeat(5000),reporterEmail:`reporter-${sequence}@example.invalid`};
  let s=reduce(initialState(),{type:'start',mode:'report'});let count=0;
  while(s.phase==='answer'){s=reduce(s,{type:'answer',value:values[questions(s)[s.step]]});if(++count>20)throw new Error('invalid conversation');}
  const response=await POST(new NextRequest('https://example.invalid/api/non-crypto-scam-database/report',{method:'POST',headers:{'content-type':'application/json','x-forwarded-for':ip,'x-submission-token':issueSubmissionSession(ip)},body:JSON.stringify({...s.fields,locale:'ru',evidenceFiles:[],evidenceTypes:[],refundRequested:false})}));
  expect(response.status).toBe(200);expect(decodeReceipt(await response.json()).verificationEmailSent).toBe(true);
  const raw=[...s3Store.entries()].find(([key])=>key.startsWith('non-crypto-scam-database/reports/'))!;
  const stored=JSON.parse(raw[1].body);expect(stored.description).toBe(values.description);expect(stored.amount).toBe(123.45);expect(stored.incidentDate).toBe(values.incidentDate);expect(stored.status).toBe('pending');
});
