// @vitest-environment node
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {NextRequest} from 'next/server';
import {putJson,getJson,resetS3,s3Faults,S3Client} from './helpers/aws-s3-mock';
vi.mock('@aws-sdk/client-s3',()=>import('./helpers/aws-s3-mock'));
vi.mock('@/lib/rate-limit',()=>({checkRateLimit:async()=>({success:true,remaining:99,backend:'memory'})}));
const send=vi.hoisted(()=>vi.fn());
vi.mock('@/lib/idempotent-email',async original=>({...await original<typeof import('@/lib/idempotent-email')>(),sendEmail:send}));
import {GET} from '@/app/api/admin/owner-digest/route';
import {buildDigest,previousDay,renderDigestEmail,type DigestRecord} from '@/lib/owner-digest';
import {listAllNonCryptoReportsStrict,type NonCryptoScamReport} from '@/lib/non-crypto-scam-db';
import {CATEGORY_OPTIONS} from '@/lib/payment-report-fields';

const NOW=new Date('2026-12-15T14:00:00Z'), key='scam-database/digests/owner-2026-12-14.json';
const req=(dry=false)=>new NextRequest('https://example.invalid/api/admin/owner-digest'+(dry?'?dryRun=1':''),{headers:{'x-admin-key':'fictional-admin'}});
const payment=(id='P1',extra:Record<string,unknown>={})=>({id,createdAt:'2026-12-14T20:00:00Z',status:'pending',category:'fake_service',reporterEmail:'private-payment@example.invalid',description:'PRIVATE PAYMENT DESCRIPTION',privateIdentifier:'PRIVATE RECIPIENT',evidenceFiles:['PRIVATE EVIDENCE'],...extra});
const seedPayment=(id='P1',extra:Record<string,unknown>={})=>putJson(`non-crypto-scam-database/reports/${id}.json`,payment(id,extra));
const seedCrypto=()=>putJson('scam-database/reports/P1.json',{id:'P1',createdAt:'2026-12-14T05:00:00Z',status:'verified',platformType:'phishing',reporterEmail:'private-crypto@example.invalid',description:'PRIVATE CRYPTO DESCRIPTION'});
beforeEach(()=>{
  resetS3();send.mockReset().mockResolvedValue('sent');vi.useFakeTimers({toFake:['Date'],now:NOW});
  vi.stubEnv('ADMIN_PASSWORD','fictional-admin');vi.stubEnv('AWS_S3_BUCKET','fictional-bucket');
  vi.stubEnv('OWNER_DIGEST_ENABLED','true');vi.stubEnv('OWNER_DIGEST_TO','dianovnyc@gmail.com');
});
afterEach(()=>{vi.useRealTimers();vi.restoreAllMocks();vi.unstubAllEnvs();});

it('includes both intakes, keeping distinct statuses/categories and equal IDs in different stores',async()=>{
  seedCrypto();seedPayment();seedPayment('P2',{status:'accepted',category:'rental_scam'});
  seedPayment('P3',{status:'rejected',category:'ticket_scam'});
  seedPayment('today',{createdAt:'2026-12-15T05:00:00Z'});
  const res=await GET(req());expect(res.status).toBe(200);
  const body=await res.json();expect(body.digest).toMatchObject({total:4,reportsScanned:5,sources:{
    crypto:{total:1,byStatus:{pending:0,verified:1,rejected:0},byCategory:{phishing:1}},
    payments:{total:3,byStatus:{pending:1,accepted:1,rejected:1},byCategory:{fake_service:1,rental_scam:1,ticket_scam:1}},
  }});
  const text=send.mock.calls[0][0].text;
  expect(text).toContain('Crypto complaints: 1');expect(text).toContain('Payment complaints: 3');
  for(const secret of ['private-payment@example.invalid','private-crypto@example.invalid','PRIVATE PAYMENT','PRIVATE CRYPTO','PRIVATE RECIPIENT','PRIVATE EVIDENCE']) {
    expect(JSON.stringify(send.mock.calls[0][0])).not.toContain(secret);
    expect(JSON.stringify(body)).not.toContain(secret);
  }
  expect(send.mock.calls[0][0].to).toEqual(['dianovnyc@gmail.com']);
  expect(await (await GET(req())).json()).toMatchObject({status:'already-sent',total:4});
  expect(send).toHaveBeenCalledTimes(1);
});
it('payment-only intake is not a zero crypto digest and dry-run does not freeze/send',async()=>{
  CATEGORY_OPTIONS.forEach((c,i)=>seedPayment('P'+i,{category:c.value,status:['pending','accepted','rejected'][i%3]}));
  const body=await (await GET(req(true))).json();
  expect(body.digest.total).toBe(8);expect(body.digest.sources.crypto.total).toBe(0);
  expect(Object.values(body.digest.sources.payments.byCategory)).toEqual(Array(8).fill(1));
  expect(send).not.toHaveBeenCalled();expect(getJson(key)).toBeNull();
});
it.each(['list','get','json','timestamp','null'])('refuses incomplete payment data (%s), sends no partial totals',async failure=>{
  seedCrypto();seedPayment();
  if(failure==='json')putJson('non-crypto-scam-database/reports/P1.json',undefined);
  else if(failure==='timestamp')seedPayment('P1',{createdAt:'not-a-date'});
  else if(failure==='null')putJson('non-crypto-scam-database/reports/P1.json',null);
  else s3Faults.push((command,input)=>String(input.Key||input.Prefix).startsWith('non-crypto-scam-database/reports/') && command===(failure==='list'?'ListObjectsV2Command':'GetObjectCommand')?new Error('fictional payment storage unavailable'):null);
  expect((await GET(req())).status).toBe(503);expect(send).not.toHaveBeenCalled();expect(getJson(key)).toBeNull();
});
it('reads every payment listing page and refuses a failure on a later page',async()=>{
  seedPayment('A');seedPayment('B');
  const original=S3Client.prototype.send;
  const pages:unknown[]=[];
  vi.spyOn(S3Client.prototype,'send').mockImplementation(async function(cmd){
    if(cmd.constructor.name==='ListObjectsV2Command' && cmd.input.Prefix==='non-crypto-scam-database/reports/'){
      pages.push(cmd.input.ContinuationToken);
      return cmd.input.ContinuationToken?{Contents:[{Key:'non-crypto-scam-database/reports/B.json'}],IsTruncated:false}:
        {Contents:[{Key:'non-crypto-scam-database/reports/A.json'}],IsTruncated:true,NextContinuationToken:'page2'};
    }return original.call(this,cmd);
  });
  expect(await listAllNonCryptoReportsStrict()).toHaveLength(2);expect(pages).toEqual([undefined,'page2']);
  s3Faults.push((command,input)=>command==='GetObjectCommand'&&String(input.Key).endsWith('/B.json')?new Error('later page read failed'):null);
  await expect(listAllNonCryptoReportsStrict()).rejects.toThrow('later page');
});
it.each([undefined,'repeat'])('refuses missing/cycling payment continuation tokens (%s)',async token=>{
  vi.spyOn(S3Client.prototype,'send').mockResolvedValue({Contents:[],IsTruncated:true,NextContinuationToken:token});
  await expect(listAllNonCryptoReportsStrict()).rejects.toThrow('pagination');
});
it('a known MailHub frozen legacy-content email is retried byte-for-byte, not rebuilt with new sources or settings',async()=>{
  const email={from:'old@example.invalid',to:['frozen@example.invalid'],subject:'Frozen crypto-only subject',html:'old HTML',text:'old text'};
  putJson(key,{transport:'mailhub',day:'2026-12-14',state:'pending',email,idempotencyKey:'owner-digest:2026-12-14:old',
    digest:{total:7},builtAt:'2026-12-15T14:00:00Z'});
  seedPayment();s3Faults.push(c=>c==='ListObjectsV2Command'?new Error('must not list for frozen retry'):null);
  expect((await GET(req())).status).toBe(200);
  expect(send.mock.calls[0]).toEqual([email,'owner-digest:2026-12-14:old']);
});
it.each([undefined,'retired-provider'])('does not reroute pending digest with unconfirmed transport %s',async transport=>{
  putJson(key,{transport,day:'2026-12-14',state:'pending',email:{from:'old@example.invalid',to:['frozen@example.invalid'],subject:'Frozen'},idempotencyKey:'original-key',digest:{total:7}});
  const original=getJson(key);
  expect((await GET(req())).status).toBe(503);
  expect(send).not.toHaveBeenCalled();expect(getJson(key)).toEqual(original);
});
it('delivered legacy record stays delivered without rebuilding or sending',async()=>{
  putJson(key,{day:'2026-12-14',state:'delivered',digest:{total:0},result:'sent'});
  seedPayment();s3Faults.push(c=>c==='ListObjectsV2Command'?new Error('must not reread'):null);
  expect(await (await GET(req())).json()).toMatchObject({status:'already-sent',total:0});expect(send).not.toHaveBeenCalled();
});
it('combined frozen retry keeps original counters, recipient and key after either source changes',async()=>{
  seedCrypto();seedPayment();send.mockResolvedValueOnce('suppressed').mockResolvedValueOnce('sent');
  expect((await GET(req())).status).toBe(502);
  const frozen=getJson<DigestRecord>(key)!;
  seedPayment('P2');vi.stubEnv('OWNER_DIGEST_TO','changed@example.invalid');
  const body=await (await GET(req())).json();expect(body.digest.total).toBe(2);
  expect(send.mock.calls[1]).toEqual(send.mock.calls[0]);expect(send.mock.calls[1][0]).toEqual(frozen.email);
});
it.each(['2026-03-09T13:00:00Z','2026-11-02T14:00:00Z'])('uses the same DST/day boundaries for both sources at %s',now=>{
  const at=new Date(now),day=previousDay(at),start=Date.parse(day.startUtc),end=Date.parse(day.endUtc);
  const rows=[start-1,start,end-1,end].map((t,i)=>payment('DST'+i,{createdAt:new Date(t).toISOString()})) as NonCryptoScamReport[];
  const digest=buildDigest([],day,at,rows);expect(digest.total).toBe(2);expect(digest.sources?.payments.total).toBe(2);
});
it('counts unfamiliar payment status/category explicitly without copying user-controlled text into email',()=>{
  const data=buildDigest([],previousDay(NOW),NOW,[payment('unknown',{status:'<script>PRIVATE</script>',category:'PRIVATE CATEGORY'}) as NonCryptoScamReport]);
  expect(data.sources?.payments).toMatchObject({total:1,unrecognized:{status:1,category:1}});
  expect(renderDigestEmail(data).text).toContain('Other status: 1');expect(JSON.stringify(renderDigestEmail(data))).not.toContain('PRIVATE');
});
