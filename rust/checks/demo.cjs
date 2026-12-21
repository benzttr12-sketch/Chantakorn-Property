// Exercise the same binary and asset paths that the downloaded package will use.
const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const {setTimeout:wait} = require('node:timers/promises');
const {readFileSync} = require('node:fs');
const path = require('node:path');
const bin = path.resolve(process.argv[2]);
const base = process.platform === 'win32' ? path.dirname(bin) : process.cwd();

async function run(){
  const child = spawn(bin,['--no-browser'],{stdio:['ignore','pipe','inherit'], env:{
    ...process.env, BIND:'0.0.0.0:80', DATABASE_PATH:'missing/fail.db', CATALOG:'invalid',
    SITE_ORIGIN:'invalid', NEXT_PUBLIC_FIREBASE_PROJECT_ID:'invalid',
    NEXT_PUBLIC_FIREBASE_API_KEY:'not-a-real-key', FIRESTORE_TOKEN_FILE:'missing',
    ALLOW_WORKER_WRITES:'1', TRUSTED_PROXY_IP:'invalid'
  }});
  const exited=once(child,'exit');
  let output='';
  child.stdout.setEncoding('utf8').on('data', s=>{output+=s;});
  try {
    for(let i=0;i<100 && !output.includes('Password:') && child.exitCode==null;i++) await wait(100);
    const origin=output.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
    const password=output.match(/Password: ([a-f0-9-]+)/)?.[1];
    assert(origin && password, 'demo must bind on loopback and issue a fresh password');
    async function request(url,options={},expected=200){
      const res=await fetch(origin+url,{redirect:'manual',signal:AbortSignal.timeout(12000),...options});
      assert.equal(res.status,expected,url);
      return res;
    }
    assert.equal((await (await request('/health')).json()).mode,'local-demo');
    assert((await (await request('/')).text()).includes('ระบบทดสอบในเครื่อง'));
    for(const file of ['/fonts/prompt-thai-400.woff2','/site.css','/videos/chantakorn-home-reveal.mp4']){
      assert((await (await request(file)).arrayBuffer()).byteLength>500);
    }
    const valuation=await request('/land-valuation?map1=5021&map2=4&map3=4266&landNo=78&rai=1');
    assert((await valuation.text()).includes('180000.00'));
    assert(!(await (await request('/api/line/webhook')).json()).configured);
    await request('/login/google',{},404);
    const result=await request('/login',{method:'POST',headers:{origin},
      body:new URLSearchParams({email:'demo@example.invalid',password})},303);
    const cookie=result.headers.get('set-cookie').split(';')[0];
    await request('/admin',{headers:{cookie}});
    const body = new FormData();
    for(const [k,v] of Object.entries({title:'ทดสอบในเครื่อง',price:'2 ล้าน',property_type:'land',status:'sale',
      province:'สงขลา',district:'หาดใหญ่',rai:'๑',ngan:'๓',wah:'๙๕',published:'on'})) body.set(k,v);
    body.set('photos',new Blob([readFileSync(path.join(base,'public/images/singhanakhon_land.jpg'))],
      {type:'image/jpeg'}),'photo.jpg');
    await request('/admin/properties/new',{method:'POST',headers:{origin,cookie},body},303);
    const data=await (await request('/api/properties')).json();
    assert.equal(data.properties.length,1);
    assert.equal(data.properties[0].land_size,795);
    assert(data.properties[0].cover_image.startsWith('/media/'));
    await request(data.properties[0].cover_image);
    console.log('PASS isolated demo, Thai assets, land sheet, login, admin, local listing and photo');
  } finally {
    if(child.exitCode==null) child.kill();
    await exited;
  }
}
run().catch(error=>{console.error(error.message);process.exitCode=1});
