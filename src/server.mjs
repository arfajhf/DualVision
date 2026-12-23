import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile, readFile, readdir } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { pack, unpack, inspect, MAX_IMAGE } from './container.mjs';
import { classify } from './classify.mjs';
import { createKeitaroProvider } from './keitaro.mjs';
import { exportImage } from './export.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const idPattern = /^[a-f0-9-]{36}$/;
const MAX_BODY = Math.ceil(MAX_IMAGE * 4 / 3) * 2 + 1024;
const staticFiles = {'/': ['index.html','text/html; charset=utf-8'], '/app.js':['app.js','text/javascript; charset=utf-8'], '/style.css':['style.css','text/css; charset=utf-8']};
function httpError(status, message){return Object.assign(new Error(message),{status});}
function send(res, status, payload, type = 'application/json; charset=utf-8') {
  res.writeHead(status, {'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' blob:; object-src 'none'; frame-ancestors 'none'", 'Referrer-Policy': 'no-referrer'});
  res.end(type.startsWith('application/json') ? JSON.stringify(payload) : payload);
}
async function jsonBody(req) {
  if (!String(req.headers['content-type']).startsWith('application/json')) throw httpError(415,'Expected JSON.');
  let size=0; const chunks=[];
  for await (const chunk of req) {
    size += chunk.length; if(size > MAX_BODY) throw httpError(413,'Upload too large.'); chunks.push(chunk);
  }
  try {return JSON.parse(Buffer.concat(chunks).toString());} catch {throw httpError(400,'Invalid JSON.');}
}
function decode(value){
  if(typeof value !== 'string' || value.length > Math.ceil(MAX_IMAGE*4/3)+4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(value) || value.length%4!==0) throw httpError(400,'Invalid base64 image.');
  return Buffer.from(value,'base64');
}
export async function createApp({dataDir=resolve(ROOT,'data'), keitaro=createKeitaroProvider()}={}) {
  await mkdir(dataDir, {recursive:true,mode:0o700});
  let activeExports=0;
  const events=[]; const totals={browser:0,automated:0,unknown:0,live:0,lab:0};
  function record(id, classification, mode, variant) {
    const event={id:randomUUID(),containerId:id,time:new Date().toISOString(),mode,variant,...classification};
    totals[classification.class]++; totals[mode]++;
    events.unshift(event); if(events.length>500) events.pop(); return event;
  }
  async function load(id) {
    if(!idPattern.test(id)) throw httpError(404,'Container not found.');
    try{return await readFile(resolve(dataDir,id+'.dvs'));} catch(error){if(error.code==='ENOENT') throw httpError(404,'Container not found.'); throw error;}
  }
  return createServer(async (req,res) => {
    try {
      const host = req.headers.host || '';
      if(!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)) throw httpError(403,'Local laboratory only.');
      if(req.headers.origin && req.headers.origin !== `http://${host}`) throw httpError(403,'Cross-origin requests are disabled.');
      if(req.headers['sec-fetch-site'] === 'cross-site') throw httpError(403,'Cross-site requests are disabled.');
      const path = new URL(req.url,'http://localhost').pathname;
      if(req.method==='GET' && staticFiles[path]) { const [file,type]=staticFiles[path]; return send(res,200,await readFile(resolve(ROOT,'public',file)),type); }
      if(req.method==='GET' && path==='/api/health') return send(res,200,{status:'ok',version:'0.2.0-alpha.2'});
      // Keitaro is an aggregate reporting integration only, independent of image serving.
      if(req.method==='GET' && path==='/api/keitaro/status') return send(res,200,keitaro.status());
      if(req.method==='POST' && path==='/api/keitaro/test') {
        await jsonBody(req);
        await keitaro.report('today', {force:true});
        return send(res,200,{ok:true, ...keitaro.status()});
      }
      if(req.method==='POST' && path==='/api/keitaro/report') {
        const body=await jsonBody(req);
        if(typeof body?.period !== 'string') throw httpError(400,'Provide a report period.');
        return send(res,200,await keitaro.report(body.period));
      }
      if(req.method==='GET' && path==='/api/events') return send(res,200,{totals,events:events.slice(0,100),retained:events.length});
      if(req.method==='GET' && path==='/api/containers') {
        const files=await readdir(dataDir); const containers=[];
        for(const file of files.filter(f=>f.endsWith('.dvs')&&idPattern.test(f.slice(0,-4)))) {
          const id=file.slice(0,-4);
          try {containers.push({id,...inspect(await load(id))});} catch {containers.push({id,integrity:'invalid'});}
        }
        return send(res,200,{containers});
      }
      if(req.method==='POST' && path==='/api/containers') {
        const body=await jsonBody(req); let bytes;
        try {bytes=pack(decode(body.a),decode(body.b));} catch(error){throw httpError(400,error.message);}
        const id=randomUUID(); await writeFile(resolve(dataDir,id+'.dvs'),bytes,{flag:'wx',mode:0o600});
        return send(res,201,{id,...inspect(bytes)});
      }
      const match=path.match(/^\/api\/containers\/([a-f0-9-]{36})(?:\/(images\/[ab]|download(?:\/[ab]\/(?:png|jpg|webp))?|simulate))?$/);
      if(match) {
        const [,id,action]=match; const bytes=await load(id);
        if(req.method==='GET' && !action) return send(res,200,{id,...inspect(bytes)});
        if(req.method==='GET' && (action==='download' || action?.startsWith('download/'))) {
          // The legacy download route now exports the primary image as PNG.
          const [,variant='a',format='png']=action.split('/');
          if(activeExports>=2) throw httpError(429,'Two exports are already running. Try again shortly.');
          activeExports++;
          try {
            const image=unpack(bytes).images[variant==='a'?0:1];
            const result=await exportImage(image.data,format);
            res.setHeader('Content-Disposition',`attachment; filename="dualvision-${id}-${variant}.${result.ext}"`);
            return send(res,200,result.data,result.mime);
          } finally {activeExports--;}
        }
        if(req.method==='GET' && action?.startsWith('images/')) {const image=unpack(bytes).images[action.endsWith('/a')?0:1]; return send(res,200,image.data,image.mime);}
        if(req.method==='POST' && action==='simulate') {
          const body=await jsonBody(req); if(typeof body.ua!=='string'||body.ua.length>512) throw httpError(400,'Provide a User-Agent string of up to 512 characters.');
          unpack(bytes); const classification=classify(body.ua); const variant=classification.class==='automated'?'B':'A';
          const event=record(id,classification,'lab',variant);
          return send(res,200,{...event,preview:`/api/containers/${id}/images/${variant.toLowerCase()}`});
        }
      }
      const imageMatch=path.match(/^\/i\/([a-f0-9-]{36})$/);
      if(req.method==='GET' && imageMatch) {
        const id=imageMatch[1]; const {images}=unpack(await load(id));
        record(id,classify(req.headers['user-agent']),'live','A');
        return send(res,200,images[0].data,images[0].mime);
      }
      return send(res,404,{error:'Route not found.'});
    } catch(error) {
      if(!res.headersSent && !res.destroyed) send(res,error.status||500,{error:error.status?error.message:'Request failed. Check container integrity and server logs.'});
      if(!error.status) console.error(error.message);
    }
  });
}
if(process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  try {process.loadEnvFile(resolve(ROOT,'.env'));} catch(error){if(error.code!=='ENOENT') throw error;}
  const port=Number(process.env.PORT||8080);
  const app=await createApp();
  app.listen(port,'127.0.0.1',()=>console.log(`DualVision laboratory: http://127.0.0.1:${port}`));
}
