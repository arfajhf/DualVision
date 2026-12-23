import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createKeitaroProvider} from '../src/keitaro.mjs';
import {createApp} from '../src/server.mjs';

const env = {KEITARO_BASE_URL:'https://tracker.example.test', KEITARO_API_KEY:'test-only-placeholder', KEITARO_TIMEZONE:'Asia/Jakarta'};
const json = (payload,status=200) => new Response(JSON.stringify(payload),{status,headers:{'Content-Type':'application/json'}});
const rows = {rows:[{day:'2026-12-21',clicks:'20',bots:'3'},{day:'2026-12-22',clicks:80,bots:7}]};

test('provider stays unconfigured without credentials and rejects non-HTTPS origins', async()=>{
  for(const input of [{}, {...env,KEITARO_BASE_URL:'http://tracker.example.test'}, {...env,KEITARO_BASE_URL:'https://tracker.example.test/other'}, {...env,KEITARO_TIMEZONE:'invalid-zone'}]){
    const provider=createKeitaroProvider({env:input,fetchImpl:()=>assert.fail('Unexpected network request')});
    assert.equal(provider.status().configured,false);
    await assert.rejects(provider.report(),e=>e.status===503);
  }
});
test('provider requests aggregate report over HTTPS and caches only counts',async()=>{
  let calls=0;
  const provider=createKeitaroProvider({env,fetchImpl:async(url,init)=>{
    calls++;
    assert.equal(url.href,'https://tracker.example.test/admin_api/v1/report/build');
    assert.equal(init.redirect,'error');
    assert.equal(init.headers['Api-Key'],env.KEITARO_API_KEY);
    assert.deepEqual(JSON.parse(init.body),{range:{interval:'7_days_ago',timezone:'Asia/Jakarta'},dimensions:['day'],measures:['clicks','bots']});
    return json(rows);
  }});
  assert.equal(provider.status().configured,true);
  const result=await provider.report('7_days_ago');
  assert.equal(result.clicks,100);assert.equal(result.bots,10);assert.equal(result.unflagged,90);assert.equal(result.botShare,10);
  assert.equal((await provider.report('7_days_ago')).cached,true);
  assert.equal(calls,1);
  assert.ok(provider.status().lastSuccess);
  assert.ok(!JSON.stringify(provider.status()).includes(env.KEITARO_API_KEY));
  assert.ok(!JSON.stringify(result).includes('2026-12-21'));
  await assert.rejects(provider.report('all_time'),e=>e.status===400);
});
test('invalid auth, upstream response and timeouts surface sanitized errors', async()=>{
  const cases=[
    [()=>json({error:env.KEITARO_API_KEY},401),/refused/],
    [()=>json({},402),/edition/],
    [()=>json({},400),/rejected/],
    [()=>json({rows:[{clicks:10,bots:30}]}),/Unexpected bot\/click/],
    [()=>json({data:[1]}),/Unexpected Keitaro report/],
    [()=>new Response('not JSON'),/unreadable/],
    [()=>{throw Error(env.KEITARO_API_KEY);},/reach Keitaro/]
  ];
  for(const [fetchImpl,pattern] of cases){
    const provider=createKeitaroProvider({env,fetchImpl});
    await assert.rejects(provider.report(),error=>error.status===502 && pattern.test(error.message) && !error.message.includes(env.KEITARO_API_KEY));
    assert.equal(provider.status().lastSuccess,null);
  }
});
test('empty reports have zero metrics; bot share is not NaN',async()=>{
  const provider=createKeitaroProvider({env,fetchImpl:async()=>json({rows:[]})});
  const result=await provider.report('today');
  assert.equal(result.clicks,0);assert.equal(result.bots,0);assert.equal(result.botShare,0);
});
test('local integration API does not return credentials or send image data',async t=>{
  const dataDir=await mkdtemp(join(tmpdir(),'dualvision-keitaro-'));
  let calls=0;
  const keitaro=createKeitaroProvider({env,fetchImpl:async(_url,init)=>{
    calls++;const body=JSON.parse(init.body);
    assert.ok(!('user_agent' in body));assert.ok(!('ip' in body));return json(rows);
  }});
  const server=await createApp({dataDir,keitaro});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(async()=>{await new Promise(resolve=>server.close(resolve));await rm(dataDir,{recursive:true,force:true});});
  const host='http://127.0.0.1:'+server.address().port;
  const req=(path,init)=>fetch(host+path,init);
  const post=(path,payload)=>req(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
  const statusResponse=await req('/api/keitaro/status');
  assert.ok(!((await statusResponse.text()).includes(env.KEITARO_API_KEY)));
  assert.equal((await post('/api/keitaro/test',{})).status,200);
  const summary=await(await post('/api/keitaro/report',{period:'today'})).json();
  assert.equal(summary.bots,10);
  assert.equal(calls,1); // today's report is cached after the connection test
  assert.equal((await post('/api/keitaro/report',{period:'unexpected'})).status,400);
  assert.equal((await req('/api/keitaro/status',{headers:{Origin:'https://other.example'}})).status,403);
});
