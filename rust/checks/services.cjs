// Launched by the Rust test binary only, with an isolated demo project.
const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const { createHmac, createHash, randomUUID } = require('node:crypto');
const { readFileSync, readdirSync } = require('node:fs');
const { once } = require('node:events');
const { build } = require('esbuild');
const { Miniflare, convertV4MiniflareOptions } = require('miniflare');
const { exportJWK, generateKeyPair, SignJWT } = require('jose');
const project = 'demo-chantakorn-rust';
const origin = 'https://admin.example.test';
const base = 'http://127.0.0.1:3520';
const auth = 'http://127.0.0.1:9099';
const api = auth + '/identitytoolkit.googleapis.com/v1/accounts:';
const db = 'http://127.0.0.1:8085/v1/projects/'+project+'/databases/(default)/documents';
const worker = 'services/cloudflare-api';
const messages = [];
let mf, bridge, jwt, oauthChallenge, verifiedUid;
let failOnce = true;
async function request(path, options = {}, status = 200) {
  const url = new URL(path, base);
  assert.equal(url.hostname, '127.0.0.1');
  const res = await fetch(url, {...options,redirect:'manual',signal:AbortSignal.timeout(20000)});
  assert.equal(res.status, status, url.pathname+' expected '+status+' received '+res.status);
  return res;
}
const post = (fields,cookie='') => ({method:'POST',headers:{origin,cookie},body:new URLSearchParams(fields)});
const json = (data,headers={},method='POST') => ({method,headers:{origin,'content-type':'application/json',...headers},body:JSON.stringify(data)});
const getCookie = r => r.headers.getSetCookie().find(c=>c.startsWith('ck_session=')).split(';')[0];
async function localWorker(uid) {
  const {privateKey,publicKey} = await generateKeyPair('RS256');
  const jwk = {...await exportJWK(publicKey),kid:'test-only',alg:'RS256',use:'sig'};
  const now = Math.floor(Date.now()/1000);
  jwt = await new SignJWT({email_verified:true,auth_time:now-10})
    .setProtectedHeader({alg:'RS256',kid:'test-only'}).setIssuer('https://securetoken.google.com/'+project)
    .setAudience(project).setSubject(uid).setIssuedAt(now-5).setExpirationTime(now+600).sign(privateKey);
  const bundled = await build({entryPoints:[worker+'/src/index.ts'],bundle:true,write:false,format:'esm',platform:'browser',target:'es2022'});
  mf = new Miniflare(convertV4MiniflareOptions({
    modules:true,script:bundled.outputFiles[0].text,compatibilityDate:'2026-10-01',
    d1Databases:['DB'],r2Buckets:['PROPERTY_MEDIA','PRIVATE_MEDIA'],
    bindings:{ALLOWED_ORIGIN:origin,FIREBASE_PROJECT_ID:project,FIREBASE_WEB_API_KEY:'synthetic-key-for-local-tests-only',
      PROPERTY_WRITES_ENABLED:'true',PROPERTY_PUBLICATION_ENABLED:'true',MEDIA_WRITES_ENABLED:'true',
      MEDIA_UPLOAD_SESSIONS_REQUIRED:'true',PUBLIC_CATALOG_CACHE_ENABLED:'false'},
    outboundService:async req=>{
      const url = new URL(req.url);
      if(url.hostname==='www.googleapis.com' && url.pathname.endsWith('/securetoken@system.gserviceaccount.com'))
        return Response.json({keys:[jwk]});
      if(url.hostname==='identitytoolkit.googleapis.com' && url.pathname==='/v1/accounts:lookup'){
        assert.equal((await req.json()).idToken,jwt);
        return Response.json({users:[{localId:uid,emailVerified:true,disabled:false,validSince:'0'}]});
      }
      throw Error('Unexpected external call');
    }
  }));
  const d1 = await mf.getD1Database('DB');
  for(const file of readdirSync(worker+'/migrations').filter(f=>f.endsWith('.sql')).sort()){
    const sql = readFileSync(worker+'/migrations/'+file,'utf8').replace(/^\s*--(?!> statement-breakpoint).*$/gm,'');
    for(const line of sql.split(sql.includes('--> statement-breakpoint')?'--> statement-breakpoint':';')
      .map(s=>s.replace(/^\s*--.*$/gm,'').trim()).filter(Boolean)) await d1.prepare(line).run();
  }
  await d1.prepare('INSERT INTO profiles(uid,full_name,role,created_at,updated_at) VALUES (?,?,?,?,?)')
    .bind(uid,'Test Staff','ADMIN','2026-01-01','2026-01-01').run();
}
// The Auth emulator issues unsigned tokens. Exchange only a verified fixture for
// its local signed equivalent. The real Worker verifies the signature and role.
async function respond(req,res) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const body = Buffer.concat(chunks);
  res.setHeader('content-type','application/json');
  if(req.url.startsWith('/v1/')){
    const headers = new Headers();
    for(const k of ['content-type','origin','x-upload-session']) if(req.headers[k]) headers.set(k,req.headers[k]);
    if(req.headers.authorization){
      const token = req.headers.authorization.slice(7);
      const user = (await (await request(api+'lookup?key=demo-key',json({idToken:token}))).json()).users[0];
      assert.equal(user.localId,verifiedUid);
      assert.equal(user.emailVerified,true);
      headers.set('authorization','Bearer '+jwt);
    }
    const reply = await mf.dispatchFetch('https://worker.example.test'+req.url,{headers,method:req.method,body:body.length?body:undefined});
    res.statusCode=reply.status;
    if(!reply.ok && reply.status!==404) console.log('Worker response',req.method,req.url.split('?')[0],reply.status,await reply.clone().text());
    res.setHeader('content-type',reply.headers.get('content-type')||'application/json');
    return res.end(Buffer.from(await reply.arrayBuffer()));
  }
  if(req.url==='/token'){
    const form = new URLSearchParams(body.toString());
    assert.equal(form.get('redirect_uri'),origin+'/login/google/callback');
    assert.equal(createHash('sha256').update(form.get('code_verifier')).digest('base64url'),oauthChallenge);
    const claims = {sub:'mock-google-1',email:'mockuser@example.invalid',email_verified:true,name:'Test Google'};
    return res.end(JSON.stringify({id_token:JSON.stringify(claims)}));
  }
  assert.equal(req.headers.authorization,'Bearer local-token');
  if(req.url==='/v2/bot/info') return res.end(JSON.stringify({basicId:'@930xzcyi'}));
  assert(['/v2/bot/message/push','/v2/bot/message/reply'].includes(req.url));
  if(req.url.endsWith('reply') && failOnce){failOnce=false; res.statusCode=503;return res.end('{}');}
  messages.push({data:JSON.parse(body),key:req.headers['x-line-retry-key']});
  res.end('{}');
}

async function run(){
  bridge = createServer((req,res)=>respond(req,res).catch(err=>{
    console.error(err.message); res.writeHead(500); res.end('{}'); process.exitCode=1;
  }));
  bridge.listen(3521,'127.0.0.1');
  await once(bridge,'listening');
  const member = {email:'staff@example.invalid',password:randomUUID()};
  const initial = getCookie(await request('/register',post({...member,name:'ผู้ทดสอบ'}),303));
  await request('/profile',post({name:'ทีมงานทดสอบ',phone:'0000000000'},initial),303);
  await request('/admin',{headers:{cookie:initial}},403);
  const codes = async () => (await (await request(auth+'/emulator/v1/projects/'+project+'/oobCodes')).json()).oobCodes;
  const verify = (await codes()).find(c=>c.email===member.email && c.requestType==='VERIFY_EMAIL');
  assert(verify,'expected a verification mail in the emulator');
  const verified = await (await request(api+'update?key=demo-key',json({oobCode:verify.oobCode}))).json();
  verifiedUid = verified.localId;
  assert(verifiedUid);
  const profile = db+'/profiles/'+verifiedUid;
  const owner = {authorization:'Bearer owner'};
  const saved = (await (await request(profile,{headers:owner})).json()).fields;
  assert.equal(saved.full_name.stringValue,'ทีมงานทดสอบ');
  assert.equal(saved.role.stringValue,'USER');
  await request(profile+'?updateMask.fieldPaths=role',json({fields:{role:{stringValue:'ADMIN'}}},owner,'PATCH'));
  await request('/logout',post({},initial),303);
  await request('/admin',{headers:{cookie:initial}},403);
  const cookie = getCookie(await request('/login',post(member),303));
  const staff = {headers:{cookie}};
  for(const path of ['/admin','/admin/users','/profile']) await request(path,staff);
  await request('/forgot-password',post({email:member.email}));
  assert((await codes()).some(c=>c.requestType==='PASSWORD_RESET'));
  console.log('PASS Firebase registration, verification, profile, reset mail, logout and staff permissions');
  await localWorker(verifiedUid);

  const upload = (values,photo=false) => {
    const body = new FormData();
    for(const [key,value] of Object.entries(values)) body.set(key,value);
    if(photo) body.set('photos',new Blob([readFileSync('public/images/singhanakhon_land.jpg')],{type:'image/jpeg'}),'photo.jpg');
    return {method:'POST',headers:{origin,cookie},body};
  };
  const listing = {title:'ขายที่ดินทดสอบ',property_type:'land',status:'sale',price:'8.5 ล้าน',province:'สงขลา',
    district:'หาดใหญ่',rai:'1',ngan:'3',wah:'95',internal_notes:'STAFF_ONLY',slug:'test-land',published:'on'};
  const path = '/admin/properties/new';
  await request(path,staff);
  await request(path,upload(listing,true),303);
  const detail = (await (await request('/api/properties/test-land')).json());
  assert.equal(detail.land_size,795);
  assert.equal(detail.price,8500000);
  assert.equal(detail.internal_notes,undefined);
  assert.equal(detail.published,true);
  const cover = new URL(detail.cover_image);
  assert.match(cover.pathname,/^\/v1\/media\/properties\/[a-z0-9-]+$/);
  const image = await request('http://127.0.0.1:3521'+cover.pathname);
  assert.match(image.headers.get('content-type'),/^image\/jpeg/);
  const update = {...listing,id:detail.id,revision:detail.updated_at,price:'8,000,000'};
  await request(path,upload(update),303);
  await request(path,upload(update),409);
  const current = await (await request('/api/properties/'+detail.id)).json();
  assert.equal(current.price,8000000);
  console.log('PASS Rust + Worker + D1 + R2 draft, upload session, cover, publish, edit and stale revision');

  const lead = {id:randomUUID(),name:'ลูกค้าทดสอบ',phone:'0000000000',message:'สอบถาม',inquiry_type:'inquiry'};
  await request('/api/inquiries',json(lead),201);
  await request('/api/inquiries',json(lead),201);
  await request('/api/inquiries',json({...lead,message:'duplicate'}),409);
  assert.equal(messages.length,1);
  assert.equal(messages[0].key,lead.id);
  assert.equal(messages[0].data.to,'test-inbox');
  assert(!JSON.stringify(messages).includes(lead.phone));
  const sell = {...lead,id:randomUUID(),expected_price:listing.price,province:listing.province,
    district:listing.district,property_type:'land',rai:'1',ngan:'3',wah:'95'};
  await request('/sell',upload(sell,true),303);
  assert.equal(messages.length,2);
  const inbox = await (await request('/admin/inquiries',staff)).text();
  assert(inbox.includes('1 ไร่ 3 งาน 95 ตร.ว.'));
  const photo = inbox.match(/src="(\/admin\/media\/[a-f0-9-]+)"/)?.[1];
  assert(photo);
  await request(photo,{},403);
  await request(photo,staff);
  await request('/admin/inquiries',post({id:lead.id,status:'contacted'},cookie),303);
  const record = await (await request(db+'/inquiries/'+lead.id,{headers:owner})).json();
  assert.equal(record.fields.status.stringValue,'contacted');
  const portfolio = {revision:0,items:[{id:'test',published:true,title:'ผลงานทดสอบ',description:'ผลงาน',completedOn:'2026-01-01'}]};
  await request('/api/portfolio',json(portfolio,{cookie},'PUT'));
  await request('/api/portfolio',json(portfolio,{cookie},'PUT'),409);
  assert.deepEqual((await (await request('/api/portfolio')).json()).items,portfolio.items);
  console.log('PASS Firestore atomic lead and image writes, deduplication, private inbox, staff update and portfolio');

  const event = {events:[{type:'message',webhookEventId:randomUUID(),replyToken:'test',message:{type:'text',text:'บริการฝากขาย'}}]};
  const signature = createHmac('sha256','local-secret').update(JSON.stringify(event)).digest('base64');
  const webhook = json(event,{'x-line-signature':signature});
  await request('/api/line/webhook',webhook,503);
  await request('/api/line/webhook',webhook);
  await request('/api/line/webhook',webhook);
  assert.equal(messages.length,3);
  assert.equal(messages[2].data.messages[0].type,'flex');
  assert.equal(messages[2].data.replyToken,'test');
  const diag = await (await request('/api/line/diagnostics',staff)).json();
  assert.equal(diag.accountVerified,true);
  const preview = await (await request('/api/line/broadcast?propertyId='+detail.id,staff)).json();
  assert.equal(preview.property.id,detail.id);
  await request('/api/line/broadcast',json({propertyId:detail.id,retryKey:randomUUID(),previewRevision:preview.previewRevision},{cookie}),403);
  for (const name of ['transition-rich-menu','restore-rich-menu']) {
    await request('/api/line/'+name,json({confirmation:'@930xzcyi'},{cookie}),403);
  }
  await request('/api/line/notify',json({message:'synthetic notice'},{cookie}));
  assert.equal(messages.length,4);
  assert.equal(messages.at(-1).data.messages[0].text,'synthetic notice');
  console.log('PASS mocked LINE notification, retry after failure, reply, replay suppression and broadcast disabled');
  await request(path,upload({id:current.id,revision:current.updated_at,remove:'yes'}),303);
  await request('/api/properties/'+current.id,{},404);
  const start = await request('/login/google',{},303);
  const params = new URL(start.headers.get('location')).searchParams;
  oauthChallenge=params.get('code_challenge');
  const state = params.get('state');
  const callback = '/login/google/callback?code=demo&state='+state;
  await request(callback,{},403);
  const google = getCookie(await request(callback,{headers:{cookie:start.headers.get('set-cookie').split(';')[0]}},303));
  const account = await (await request('/profile',{headers:{cookie:google}})).text();
  assert(account.includes('mockuser@example.invalid'));
  await request('/admin',{headers:{cookie:google}},403);
  console.log('PASS withdrawal and mocked Google OAuth with PKCE and Auth emulator');
}
run().catch(err=>{console.error(err); process.exitCode=1;}).finally(async ()=>{
  bridge?.close();
  await mf?.dispose();
});
