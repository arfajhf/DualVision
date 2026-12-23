import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {exportImage} from '../src/export.mjs';
const sharp=createRequire(import.meta.url)('sharp');

test('PNG and JPEG can be converted to genuine PNG/JPG/WebP files', async()=>{
  const image=sharp({create:{width:3,height:2,channels:4,background:{r:203,g:42,b:66,alpha:0.5}}});
  const sources=[await image.clone().png().toBuffer(),await image.clone().flatten({background:'#fff'}).jpeg().toBuffer()];
  for(const source of sources){
    for(const [format,decoded] of [['png','png'],['jpg','jpeg'],['webp','webp']]){
      const result=await exportImage(source,format);
      const meta=await sharp(result.data).metadata();
      assert.equal(meta.format,decoded);
      assert.equal(meta.width,3);assert.equal(meta.height,2);
      assert.equal(meta.hasAlpha,format!=='jpg' && source===sources[0]);
    }
  }
});
test('export rejects unsupported format and invalid images',async()=>{
  await assert.rejects(exportImage(Buffer.from('not image'),'png'),e=>e.status===422);
  await assert.rejects(exportImage(Buffer.from('not image'),'dvs'),e=>e.status===400);
});
