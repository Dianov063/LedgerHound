// @vitest-environment node
import {afterEach,expect,it,vi} from 'vitest';
import {Readable} from 'node:stream';
import {S3Client} from '../api/helpers/aws-s3-mock';
vi.mock('@aws-sdk/client-s3',()=>import('../api/helpers/aws-s3-mock'));
import {searchPublicPaymentIdentities} from '@/lib/non-crypto-scam-db';
afterEach(()=>vi.restoreAllMocks());
it('passes cancellation to the real search path and destroys a stalled response body',async()=>{
  const controller=new AbortController();let ready:()=>void;
  const waiting=new Promise<void>(r=>ready=r);
  const body=new Readable({read(){ready();}});
  const send=vi.spyOn(S3Client.prototype,'send').mockImplementation(async function(command,...args:any[]){
    expect(args[0].abortSignal).toBe(controller.signal);return{Body:body};
  });
  const running=searchPublicPaymentIdentities({country:'US',rail:'paypal',paymentIdentifier:'qa@example.invalid',signal:controller.signal});
  await waiting;controller.abort();await expect(running).rejects.toMatchObject({name:'AbortError'});
  expect(send).toHaveBeenCalledTimes(1);expect(body.destroyed).toBe(true);
});
it('also propagates cancellation into broad index reads',async()=>{
  const controller=new AbortController();
  vi.spyOn(S3Client.prototype,'send').mockImplementation(async function(command,...args:any[]){
    expect(String(command.input.Key)).toContain('/index/identities.json');expect(args[0].abortSignal).toBe(controller.signal);
    return{Body:Readable.from(['[]'])};
  });
  expect(await searchPublicPaymentIdentities({paymentIdentifier:'qa@example.invalid',signal:controller.signal})).toEqual([]);
});
it('closes a body that arrives after its request has already been cancelled',async()=>{
  const controller=new AbortController(),body=new Readable({read(){}});controller.abort();
  vi.spyOn(S3Client.prototype,'send').mockResolvedValue({Body:body});
  await expect(searchPublicPaymentIdentities({paymentIdentifier:'qa@example.invalid',signal:controller.signal})).rejects.toMatchObject({name:'AbortError'});
  expect(body.destroyed).toBe(true);
});
