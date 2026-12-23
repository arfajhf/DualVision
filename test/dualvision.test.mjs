import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, rm, readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {crc32, deflateSync} from 'node:zlib';
import {pack, unpack, inspect} from '../src/container.mjs';
import {classify} from '../src/classify.mjs';
import {createApp} from '../src/server.mjs';
const sharp = createRequire(import.meta.url)('sharp');

function png(rgb){
  function chunk(tag, data){
    const name=Buffer.from(tag), size=Buffer.alloc(4), crc=Buffer.alloc(4);
    size.writeUInt32BE(data.length);crc.writeUInt32BE(crc32(Buffer.concat([name,data])));
    return Buffer.concat([size,name,data,crc]);
  }
  const header=Buffer.alloc(13);header.writeUInt32BE(1,0);header.writeUInt32BE(1,4);header[8]=8;header[9]=2;
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('IDAT',deflateSync(Buffer.from([0,...rgb]))),chunk('IEND',Buffer.alloc(0))]);
}
const A=png([255,0,0]), B=png([0,0,255]);

test('DVS1 round-trip preserves both original byte sequences',()=>{
  const bytes=pack(A,B), result=unpack(bytes);
  assert.deepEqual(result.images[0].data,A);assert.deepEqual(result.images[1].data,B);
  const meta=inspect(bytes);assert.equal(meta.integrity,'verified');assert.notEqual(meta.images[0].sha256,meta.images[1].sha256);
});
test('DVS1 detects tampered/truncated/malformed containers',()=>{
  const bytes=pack(A,B);
  const bad=Buffer.from(bytes);bad[bad.length-1]^=1;
  assert.throws(()=>unpack(bad),/mismatch/);
  assert.throws(()=>unpack(bytes.subarray(0,-3)));
  assert.throws(()=>unpack(Buffer.concat([bytes,Buffer.from([0])])));
  assert.throws(()=>pack(Buffer.from('not an image'),B));
});
test('classification does not confuse unknown with human',()=>{
  assert.equal(classify('Mozilla/5.0 Chrome/120.0').class,'browser');
  assert.equal(classify('DualVision-Lab bot/1.0').class,'automated');
  assert.equal(classify('curl/8.0').class,'automated');
  assert.equal(classify('').class,'unknown');
  assert.equal(classify('Custom/2').class,'unknown');
});
test('HTTP app: generate, inspect, simulate, download and log live requests', async t=>{
  const dataDir=await mkdtemp(join(tmpdir(),'dualvision-'));
  const server=await createApp({dataDir});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(async()=>{await new Promise(resolve=>server.close(resolve));await rm(dataDir,{recursive:true,force:true});});
  const origin='http://127.0.0.1:'+server.address().port;
  const req=(path,init)=>fetch(origin+path,init);
  const post=(path,value)=>req(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(value)});
  const raw=async response=>Buffer.from(await response.arrayBuffer());
  assert.equal((await req('/')).status,200);
  assert.equal((await post('/api/containers',{a:'invalid',b:'invalid'})).status,400);
  const response=await post('/api/containers',{a:A.toString('base64'),b:B.toString('base64')});
  assert.equal(response.status,201);const {id}=await response.json();
  const base='/api/containers/'+id;
  assert.equal((await(await req(base)).json()).integrity,'verified');
  assert.deepEqual(await raw(await req(base+'/images/a')),A);
  assert.deepEqual(await raw(await req(base+'/images/b')),B);
  const oldRoute=await req(base+'/download');
  assert.equal(oldRoute.headers.get('Content-Type'),'image/png');
  assert.match(oldRoute.headers.get('Content-Disposition'),/\.png"$/);
  assert.equal((await sharp(await raw(oldRoute)).metadata()).format,'png');
  for(const [extension,mime,encodedFormat] of [['png','image/png','png'],['jpg','image/jpeg','jpeg'],['webp','image/webp','webp']]) {
    for(const [variant,channel] of [['a',0],['b',2]]) {
      const exported=await req(base+'/download/'+variant+'/'+extension);
      assert.equal(exported.status,200);
      assert.equal(exported.headers.get('Content-Type'),mime);
      assert.ok(exported.headers.get('Content-Disposition').endsWith('.'+extension+'"'));
      const bytes=await raw(exported);
      assert.notEqual(bytes.subarray(0,4).toString(),'DVS1');
      const metadata=await sharp(bytes).metadata();
      assert.equal(metadata.format,encodedFormat);
      const pixel=await sharp(bytes).removeAlpha().raw().toBuffer();
      assert.ok(pixel[channel]>200,'Correct selected image exported');
      assert.ok(pixel[2-channel]<60,'Other image not blended into export');
    }
  }
  assert.equal((await req(base+'/download/a/dvs')).status,404);
  const master=unpack(await readFile(join(dataDir,id+'.dvs')));
  assert.deepEqual(master.images[0].data,A);
  assert.deepEqual(master.images[1].data,B);
  const browser=await(await post(base+'/simulate',{ua:'Mozilla/5.0 Chrome/120.0'})).json();
  const bot=await(await post(base+'/simulate',{ua:'DualVision-Lab bot/1.0'})).json();
  assert.equal(browser.variant,'A');assert.equal(bot.variant,'B');assert.deepEqual(await raw(await req(bot.preview)),B);
  // Real monitored requests always receive the same image.
  const publicImage='/i/'+id;
  assert.deepEqual(await raw(await req(publicImage,{headers:{'User-Agent':'Mozilla/5.0 Chrome/120.0'}})),A);
  assert.deepEqual(await raw(await req(publicImage,{headers:{'User-Agent':'DualVision-Lab bot/1.0'}})),A);
  const logs=await(await req('/api/events')).json();
  assert.equal(logs.totals.live,2);assert.equal(logs.totals.lab,2);assert.equal(logs.totals.browser,2);assert.equal(logs.totals.automated,2);
  assert.equal(logs.events.length,4);assert.equal(logs.events[0].variant,'A');
  assert.equal((await req('/api/events',{headers:{Origin:'http://outside.test'}})).status,403);
  assert.equal((await req('/i/00000000-0000-0000-0000-000000000000')).status,404);
  assert.equal((await(await req('/api/containers')).json()).containers.length,1);
});
