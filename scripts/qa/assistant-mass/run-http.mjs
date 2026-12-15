/** Replay the exact 100 UI-generated complaints against a real self-host build and SDK.
 * Usage: node scripts/qa/assistant-mass/run-http.mjs <reconciliation.json>
 * No production credentials, external sockets, real email or changes to application routes.
 */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {spawn,execFileSync} from 'node:child_process';
import {createServer} from 'node:http';
import {readFileSync,writeFileSync,mkdirSync,existsSync,createWriteStream} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomBytes} from 'node:crypto';
import {startFakeS3,randomBucketName} from '../scam-db-mass/fake-s3.mjs';
const ROOT=resolve(dirname(fileURLToPath(import.meta.url)),'../../..');
const require=createRequire(join(ROOT,'package.json'));
const {S3Client,ListObjectsV2Command,GetObjectCommand,DeleteObjectCommand}=require('@aws-sdk/client-s3');
const input=JSON.parse(readFileSync(resolve(process.argv[2]),'utf8'));
assert.equal(input.manifest.length,100); assert.equal(input.results.filter(r=>r.stored&&r.searchPassed).length,100);
assert.equal(input.sourceSha,execFileSync('git',['rev-parse','HEAD'],{cwd:ROOT,encoding:'utf8'}).trim());
for(const name of ['.env','.env.local','.env.production','.env.production.local']) assert(!existsSync(join(ROOT,name)),`Unsafe env file ${name}`);
const build=JSON.parse(readFileSync(join(ROOT,'.next/required-server-files.json'),'utf8'));
assert.equal(build.config.output,'standalone');
const run=new Date().toISOString().replace(/[:.]/g,'-'),OUT=join(ROOT,'qa-output','assistant-http',run);
mkdirSync(OUT,{recursive:true});
const report={run,sourceSha:input.sourceSha,productionTouched:false,scope:'real production build + HTTP + real SDK, local S3/mail/CAPTCHA boundaries',checks:[],complaints:[]};
const check=(name,value)=>{assert(value,name);report.checks.push({name,passed:true});console.log(name);};
const listen=server=>new Promise(r=>server.listen(0,'127.0.0.1',()=>r(server.address().port)));
const free=createServer();const port=await listen(free);await new Promise(r=>free.close(r));
const base=`http://127.0.0.1:${port}`,bucket=randomBucketName(),s3srv=await startFakeS3({buckets:[bucket]});
const s3=new S3Client({region:'us-east-1',endpoint:s3srv.url,forcePathStyle:true,credentials:{accessKeyId:'QATESTKEY',secretAccessKey:'fictional-local-only'}});
const mails=[];
const mail=createServer((req,res)=>{let body='';req.on('data',x=>body+=x);req.on('end',()=>{
  assert.equal(req.url,'/api/v1/emails');mails.push(JSON.parse(body));res.writeHead(202,{'content-type':'application/json'});res.end(JSON.stringify({id:'qa-'+mails.length,status:'queued'}));
});});
const mailPort=await listen(mail),admin=randomBytes(24).toString('hex');
const env={};for(const key of ['PATH','Path','PATHEXT','SystemRoot','SYSTEMROOT','windir','ComSpec','TEMP','TMP','USERPROFILE','APPDATA','LOCALAPPDATA','NUMBER_OF_PROCESSORS','PROCESSOR_ARCHITECTURE','OS']) if(process.env[key])env[key]=process.env[key];
Object.assign(env,{NODE_ENV:'production',NEXT_TELEMETRY_DISABLED:'1',LEDGERHOUND_SELF_HOST:'1',LEDGERHOUND_PUBLIC_ORIGIN:'https://example.invalid',
  AWS_ACCESS_KEY_ID:'QATESTKEY',AWS_SECRET_ACCESS_KEY:'fictional-local-only',AWS_REGION:'us-east-1',AWS_S3_BUCKET:bucket,AWS_ENDPOINT_URL_S3:s3srv.url,
  AWS_CONFIG_FILE:join(OUT,'no-config'),AWS_SHARED_CREDENTIALS_FILE:join(OUT,'no-credentials'),ADMIN_PASSWORD:admin,
  TURNSTILE_SECRET_KEY:'fictional-local-secret',TURNSTILE_SITE_KEY:'fictional-local-site',TURNSTILE_ALLOWED_HOSTNAMES:'example.invalid',
  EMAIL_TRANSPORT:'mailhub',MAILHUB_API_KEY:'fictional-local-mail',MAILHUB_API_URL:`http://127.0.0.1:${mailPort}`,
  OWNER_DIGEST_ENABLED:'false',QA_GUARD_LOG:join(OUT,'guard.log'),
  NODE_OPTIONS:`--require ${join(ROOT,'scripts/qa/assistant-mass/boundary.cjs').replaceAll('\\','/')}`});
writeFileSync(env.QA_GUARD_LOG,'');
const serverLog=createWriteStream(join(OUT,'server.log'));
let server;
function start(){server=spawn(process.execPath,[join(ROOT,'node_modules/next/dist/bin/next'),'start','-H','127.0.0.1','-p',String(port)],{cwd:ROOT,env,stdio:['ignore','pipe','pipe']});server.stdout.pipe(serverLog,{end:false});server.stderr.pipe(serverLog,{end:false});}
function stop(){if(!server||server.exitCode!==null)return;try{if(process.platform==='win32')execFileSync('taskkill',['/PID',String(server.pid),'/T','/F'],{stdio:'ignore'});else server.kill('SIGTERM');}catch{server.kill();}}
const http=async(path,{method='GET',body,ip='198.51.100.201',token,adminAuth=false,raw=false}={})=>{
  const res=await fetch(base+path,{method,redirect:'manual',signal:AbortSignal.timeout(60000),headers:{'x-forwarded-for':ip,...(!raw&&body?{'content-type':'application/json'}:{}),...(token?{'x-submission-token':token}:{}),...(adminAuth?{'x-admin-key':admin}:{})},body:body?(raw?body:JSON.stringify(body)):undefined});
  let data=null;try{data=await res.clone().json();}catch{} return {status:res.status,headers:res.headers,data};
};
async function ready(){for(let n=0;n<30;n++){try{if((await http('/api/non-crypto-scam-database/stats')).status===200)return;}catch{}await new Promise(r=>setTimeout(r,400));}throw Error('Local build not ready');}
async function list(){let token;const keys=[];do{const x=await s3.send(new ListObjectsV2Command({Bucket:bucket,ContinuationToken:token}));keys.push(...(x.Contents||[]).map(o=>o.Key));token=x.IsTruncated?x.NextContinuationToken:undefined;}while(token);return keys;}
const get=async key=>JSON.parse(await (await s3.send(new GetObjectCommand({Bucket:bucket,Key:key}))).Body.transformToString());
try{
  start();await ready(); check('local S3 starts empty',(await list()).length===0);
  check('admin refuses unauthenticated HTTP',(await http('/api/non-crypto-scam-database/admin')).status===401);
  for(const e of input.manifest){
    const challenge=await http('/api/non-crypto-scam-database/challenge',{method:'POST',ip:e.ip,body:{token:'fictional-local-token'}});
    assert.equal(challenge.status,200);const token=challenge.data.submissionToken;
    const payload={...e.payload,evidenceFiles:[]};
    if(e.n%4===0){const type=['application/pdf','image/png','image/jpeg','image/webp'][Math.floor(e.n/4)%4];const f=new FormData();f.set('file',new Blob([`Fictional evidence HTTP-${e.n}`],{type}),`qa-${e.n}.fixture`);
      const upload=await http('/api/non-crypto-scam-database/upload',{method:'POST',ip:e.ip,token,body:f,raw:true});assert.equal(upload.status,200);payload.evidenceFiles=[upload.data.key];}
    const res=await http('/api/non-crypto-scam-database/report',{method:'POST',ip:e.ip,token,body:payload});
    assert.equal(res.status,200,JSON.stringify(res.data));assert.equal(res.data.verificationEmailSent,true);
    const row=await get(`non-crypto-scam-database/reports/${res.data.reportId}.json`);
    for(const k of ['country','rail','category','saleChannel','itemOrService','currency','incidentDate','reporterEmail']) assert.equal(row[k],e.fields[k],k);
    assert.equal(row.description,e.fields.description.trim());assert.equal(row.amount,e.fields.amount===''?undefined:Number(e.fields.amount));assert.equal(row.status,'pending');
    assert.equal(row.evidenceFiles.length,e.n%4===0?1:0);
    report.complaints.push({...e,reportId:row.id,identityHash:row.identityHash});
    if((e.n+1)%25===0)console.log(`HTTP stored ${e.n+1}/100`);
  }
  check('all 100 UI payloads saved through HTTP and real SDK',report.complaints.length===100);
  check('100 verification emails captured locally; none externally sent',mails.length===100);
  const pending=await http('/api/non-crypto-scam-database/search');check('pending complaints remain private',pending.data.identities.length===0);
  // The S3 service persists across an application restart; verify the whole saved dataset again.
  stop();start();await ready();
  const adminRows=await http('/api/non-crypto-scam-database/admin',{adminAuth:true});check('all 100 complaints survive application restart',adminRows.data.reports.length===100);
  for(const e of report.complaints){
    const pos=e.n%5,mode=e.group%4,status=mode===0?'accepted':mode===1?(pos<3?'accepted':pos===3?'rejected':'pending'):mode===2?(pos<2?'accepted':'pending'):'rejected';
    if(status!=='pending'){
      const email=mails.find(m=>m.subject.includes(e.reportId));assert(email);
      const token=email.html.match(/verify-email\?token=([a-f0-9]{64})/)?.[1];assert(token);
      const verify=await http('/api/non-crypto-scam-database/verify-email?token='+token,{ip:e.ip});assert.equal(verify.status,307);assert(verify.headers.get('location').includes('emailVerified=1'));
      const mod=await http('/api/non-crypto-scam-database/admin',{method:'POST',adminAuth:true,ip:e.ip,body:{action:'updateReportStatus',reportId:e.reportId,status}});assert.equal(mod.status,200);
    }e.finalStatus=status;
  }
  for(const e of report.complaints){
    const count=[5,3,2,0][e.group%4];
    const res=await http('/api/non-crypto-scam-database/search?'+new URLSearchParams({rail:e.fields.rail,country:e.fields.country,paymentIdentifier:e.fields.paymentIdentifier}),{ip:e.ip});
    assert.equal(res.status,200);assert.equal(res.data.identities.length,count>=3?1:0);if(count>=3)assert.equal(res.data.identity.reportCount,count);
    e.searchPassed=true;
  }
  const stats=await http('/api/non-crypto-scam-database/stats');report.stats=stats.data;
  check('moderation counters: 50 accepted, 15 identities, 10 public groups, 5 indexed',stats.data.totalReports===50&&stats.data.totalIdentities===15&&stats.data.publicEligibleIdentities===10&&stats.data.indexedEligibleIdentities===5);
  check('all 100 recipient searches agree with privacy thresholds',report.complaints.every(e=>e.searchPassed));
  const publicResult=await http('/api/non-crypto-scam-database/search');const publicText=JSON.stringify(publicResult.data);
  check('public responses contain no reporter emails or private reports',!publicText.includes('@example.invalid')&&!/reporterFingerprint|privateIdentifier|evidenceFiles/.test(publicText));
  s3srv.failGets('non-crypto-scam-database/index/');
  const failedSearch=await http('/api/non-crypto-scam-database/search?rail=all&country=all&paymentIdentifier=qa_recipient_1');
  s3srv.failGets(null);check('real SDK storage read failure is HTTP 500, not empty successful search',failedSearch.status===500);
  report.sdkCounters={...s3srv.counters};
  report.externalAttempts=readFileSync(env.QA_GUARD_LOG,'utf8').trim();check('network guard recorded zero external connections',report.externalAttempts==='');
  report.passed=true;
}catch(error){report.passed=false;report.error=String(error.stack||error);console.error(error);process.exitCode=1;}
finally{
  stop();const keys=await list();report.objectsBeforeCleanup=keys.length;
  for(const key of keys)await s3.send(new DeleteObjectCommand({Bucket:bucket,Key:key}));
  report.objectsAfterCleanup=(await list()).length;report.cleanupConfirmed=report.objectsAfterCleanup===0;
  writeFileSync(join(OUT,'report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({out:OUT,passed:report.passed,cleanupConfirmed:report.cleanupConfirmed,complaints:report.complaints.length}));
  await s3srv.close();await new Promise(r=>mail.close(r));serverLog.end();
}
