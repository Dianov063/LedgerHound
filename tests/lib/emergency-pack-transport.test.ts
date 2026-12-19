// @vitest-environment node
import {afterEach,beforeEach,describe,it,expect,vi} from 'vitest';
import {putJson,resetS3,s3Store} from '../api/helpers/aws-s3-mock';
import {resetMailHub,sentEmails,useRealMailHubTransport} from '../api/helpers/mailhub-mock';
import {generateEmergencyPack,type GeneratePackInput} from '@/lib/generateEmergencyPack';
import {packManifestKey} from '@/lib/legal-packs/manifest';
vi.mock('@aws-sdk/client-s3',()=>import('../api/helpers/aws-s3-mock'));
vi.mock('@/lib/idempotent-email',async original=>{const actual=await original<typeof import('@/lib/idempotent-email')>();const helper=await import('../api/helpers/mailhub-mock');return helper.mockMailHubModule(actual);});
vi.mock('@/lib/legal-packs/templates',()=>({PoliceComplaintDoc:()=>null,PreservationLetterDoc:()=>null,RegulatorComplaintDoc:()=>null,ActionGuideDoc:()=>null}));
const caseId='ER-MGK1Z2AB-0123456789abcdef';
const input:GeneratePackInput={caseId,countryCode:'US',email:'buyer@example.invalid',victimName:'Buyer',lossAmount:100,scamType:'investment',walletAddress:'0xabc',txHashes:['0xdef'],description:'Test',idempotencyKey:'ledgerhound:pack:payment-one'};
function seed(transport?:string){putJson(packManifestKey(caseId),{caseId,createdAt:'2026-10-24T00:00:00.000Z',documents:[],email:{from:'noreply@ledgerhound.vip',to:'buyer@example.invalid',subject:'Pack',text:'Links'},...(transport?{emailTransport:transport}:{})});}
beforeEach(()=>{resetS3();resetMailHub();process.env.EMAIL_TRANSPORT='mailhub';process.env.MAILHUB_API_KEY='mh_test';process.env.MAILHUB_API_URL='https://mailhub.example';});
afterEach(()=>{vi.unstubAllGlobals();process.env.EMAIL_TRANSPORT='mailhub';delete process.env.MAILHUB_API_URL;});
describe('frozen Emergency Pack transport',()=>{
 it.each([undefined,'retired-provider'])('refuses unknown or retired transport %s without modifying the manifest',async transport=>{seed(transport);const before=s3Store.get(packManifestKey(caseId))?.body;const wire=vi.fn();vi.stubGlobal('fetch',wire);await expect(generateEmergencyPack(input)).rejects.toMatchObject({code:'frozen_email_transport_unavailable'});expect(sentEmails).toHaveLength(0);expect(wire).not.toHaveBeenCalled();expect(s3Store.get(packManifestKey(caseId))?.body).toBe(before);});
 it('honours frozen MailHub despite ambient transport drift',async()=>{seed('mailhub');useRealMailHubTransport();process.env.EMAIL_TRANSPORT='retired-provider';const wire=vi.fn(async()=>new Response(JSON.stringify({id:'pack_mail',status:'QUEUED'}),{status:202}));vi.stubGlobal('fetch',wire);await generateEmergencyPack(input);expect(wire).toHaveBeenCalledTimes(1);});
});
