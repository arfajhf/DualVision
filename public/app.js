const $ = id => document.getElementById(id);
const el = (tag, text, cls) => {const node=document.createElement(tag); if(text!==undefined) node.textContent=text; if(cls) node.className=cls; return node;};
let containers=[], events=[];
async function api(path, options={}) {
  const response=await fetch(path,options);
  const data=await response.json();
  if(!response.ok) throw Error(data.error || 'Request failed');
  return data;
}
const options = data => ({method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
const formatBytes = n => (n/1024).toFixed(1)+' KiB';
function status(id,message,error=false){const node=$(id); node.textContent=message; node.classList.toggle('error',error);}
async function base64(file){
  if(!file || file.size>6*1024*1024) throw Error('Pilih PNG/JPEG dengan ukuran maksimal 6 MiB.');
  const bytes=new Uint8Array(await file.arrayBuffer()); let value='';
  for(let i=0;i<bytes.length;i+=8192) value+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return btoa(value);
}
for(const slot of ['a','b']){
  let url;
  $('file-'+slot).addEventListener('change',e=>{
    if(url) URL.revokeObjectURL(url);
    const preview=$(slot+'preview'); preview.replaceChildren();
    const file=e.target.files[0]; if(!file){preview.textContent='＋';return;}
    url=URL.createObjectURL(file); const image=el('img'); image.src=url; image.alt='Preview gambar '+slot.toUpperCase(); preview.append(image);
  });
}
$('generator-form').addEventListener('submit',async e=>{
  e.preventDefault(); $('generate').disabled=true;status('generator-status','Membuat container...');
  try{
    const [a,b]=await Promise.all([base64($('file-a').files[0]),base64($('file-b').files[0])]);
    const result=await api('/api/containers',options({a,b}));
    status('generator-status','Container berhasil dibuat. Integritas terverifikasi.');
    await loadContainers(); $('test-container').value=result.id; await inspectContainer(result.id);
  }catch(error){status('generator-status',error.message,true);}finally{$('generate').disabled=false;}
});
function link(text,url,download=false){
  const a=el('a',text); a.href=url; if(download)a.download='';else{a.target='_blank';a.rel='noopener noreferrer';}return a;
}
function exportControls(id, variant='a'){
  const row=el('div',undefined,'export-controls');
  const format=el('select');format.setAttribute('aria-label','Format ekspor gambar '+variant.toUpperCase());
  for(const [value,label] of [['png','PNG'],['jpg','JPG'],['webp','WebP']])format.add(new Option(label,value));
  const button=el('button','Download '+variant.toUpperCase(),'secondary');
  const feedback=el('small');feedback.setAttribute('role','status');
  button.addEventListener('click',async()=>{
    const type=format.value;button.disabled=true;feedback.classList.remove('error');feedback.textContent='Memproses gambar...';
    try{
      const response=await fetch('/api/containers/'+id+'/download/'+variant+'/'+type);
      if(!response.ok){const data=await response.json();throw Error(data.error||'Download failed.');}
      const expected={'png':'image/png','jpg':'image/jpeg','webp':'image/webp'}[type];
      if(response.headers.get('Content-Type')!==expected)throw Error('Format respons tidak sesuai.');
      const blob=await response.blob(),url=URL.createObjectURL(blob);
      const anchor=el('a');anchor.href=url;anchor.download='dualvision-'+id+'-'+variant+'.'+type;
      document.body.append(anchor);anchor.click();anchor.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
      feedback.textContent=type.toUpperCase()+' siap diunduh.';
    }catch(error){feedback.textContent=error.message;feedback.classList.add('error');}
    finally{button.disabled=false;}
  });
  row.append(format,button,feedback);return row;
}
async function loadContainers(){
  const result=await api('/api/containers'); containers=result.containers;
  const list=$('containers'); list.replaceChildren();
  const select=$('test-container'), previous=select.value;select.replaceChildren(new Option('Pilih container',''));
  for(const item of containers){
    const card=el('article',undefined,'asset');card.append(el('strong',item.id));
    card.append(el('span',item.integrity==='verified'?formatBytes(item.size)+' · SHA-256 verified':'Container tidak valid'));
    if(item.integrity==='verified'){
      select.add(new Option(item.id.slice(0,8)+' · '+formatBytes(item.size),item.id));
      const actions=el('div',undefined,'actions');
      const inspectButton=el('button','Inspect','secondary');inspectButton.addEventListener('click',async()=>{select.value=item.id;await inspectContainer(item.id);});actions.append(inspectButton,link('Open monitor image','/i/'+item.id));card.append(actions,exportControls(item.id,'a'));
    }list.append(card);
  }
  if(!containers.length)list.append(el('p','Belum ada container.','empty'));
  if([...select.options].some(o=>o.value===previous))select.value=previous;
}
$('refresh').addEventListener('click',()=>loadContainers().catch(e=>status('generator-status',e.message,true)));
async function inspectContainer(id){
  const target=$('inspection');target.replaceChildren();
  try{
    const item=await api('/api/containers/'+id);const meta=el('div',undefined,'metadata');
    meta.append(el('strong',item.format+' · '+formatBytes(item.size)+' · Verified'),el('p','Container SHA-256'),el('span',item.sha256,'hash'));
    for(const image of item.images){const block=el('div',undefined,'meta-card');block.append(el('strong','Image '+image.variant),el('p',image.mime+' · '+formatBytes(image.size)),el('span',image.sha256,'hash'),link('Preview image '+image.variant,'/api/containers/'+id+'/images/'+image.variant.toLowerCase()),exportControls(id,image.variant.toLowerCase()));meta.append(block);}
    target.append(meta);
  }catch(error){target.append(el('p',error.message,'error'));}
}
const presets={browser:'Mozilla/5.0 DualVision-Lab Chrome/120.0 Safari/537.36',automated:'DualVision-Lab bot/1.0',unknown:'DualVision-Lab unknown/1.0'};
function preset(){const value=presets[$('preset').value];if(value!==undefined)$('user-agent').value=value;}
$('preset').addEventListener('change',preset);preset();
$('simulate-form').addEventListener('submit',async e=>{
  e.preventDefault();const target=$('simulation-result');target.replaceChildren(el('p','Testing...'));
  try{
    const result=await api('/api/containers/'+$('test-container').value+'/simulate',options({ua:$('user-agent').value}));
    target.replaceChildren(el('strong',result.class+' · Image '+result.variant),el('p',result.reason+' · Hanya simulasi lokal'));
    const image=el('img');image.src=result.preview;image.alt='Hasil simulasi gambar '+result.variant;target.append(image);await refreshEvents();
  }catch(error){target.replaceChildren(el('p',error.message,'error'));}
});
function renderEvents(){
  const tbody=$('events');tbody.replaceChildren();const mode=$('filter-mode').value;
  for(const event of events.filter(x=>mode==='all'||x.mode===mode)){
    const tr=el('tr');tr.append(el('td',new Date(event.time).toLocaleString('id-ID')),el('td',event.mode));
    const cell=el('td');cell.append(el('span',event.class,'pill '+event.class));tr.append(cell,el('td',event.variant));
    const details=el('td',event.ua||'(empty)');details.append(el('small',event.reason));tr.append(details);tbody.append(tr);
  }
  if(!tbody.children.length){const tr=el('tr');const td=el('td','Belum ada request.','empty');td.colSpan=5;tr.append(td);tbody.append(tr);}
}
async function refreshEvents(){
  try{const data=await api('/api/events');events=data.events;for(const key of ['live','browser','automated','unknown'])$('count-'+key).textContent=data.totals[key];$('retained').textContent=data.retained+' events';$('connection').textContent='Lab online';renderEvents();}
  catch{$('connection').textContent='Disconnected';}
}
$('filter-mode').addEventListener('change',renderEvents);loadContainers().catch(e=>status('generator-status',e.message,true));refreshEvents();setInterval(refreshEvents,2000);

const keitaroButtons = [$('keitaro-test'),$('keitaro-sync')];
let keitaroConfigured=false;
function keitaroBusy(busy){for(const button of keitaroButtons)button.disabled=busy||!keitaroConfigured;}
async function keitaroStatus(){
  try{
    const data=await api('/api/keitaro/status');
    keitaroConfigured=data.configured;
    $('keitaro-state').textContent=data.lastSuccess?'Connected':data.configured?'Ready':'Not configured';
    $('keitaro-config').textContent=data.configured?data.host+' · '+data.timezone:data.message;
  }catch(error){$('keitaro-state').textContent='Unavailable';$('keitaro-config').textContent=error.message;keitaroConfigured=false;}
  keitaroBusy(false);
}
$('keitaro-test').addEventListener('click',async()=>{
  keitaroBusy(true);status('keitaro-test-status','Menguji akses laporan...');
  try{await api('/api/keitaro/test',options({}));status('keitaro-test-status','Koneksi dan akses laporan berhasil.');$('keitaro-state').textContent='Connected';}
  catch(error){status('keitaro-test-status',error.message,true);$('keitaro-state').textContent='Error';}
  finally{keitaroBusy(false);}
});
$('keitaro-form').addEventListener('submit',async e=>{
  e.preventDefault();keitaroBusy(true);status('keitaro-report-status','Mengambil laporan Keitaro...');
  try{
    const data=await api('/api/keitaro/report',options({period:$('keitaro-period').value}));
    for(const metric of ['clicks','bots','unflagged'])$('keitaro-'+metric).textContent=data[metric].toLocaleString('id-ID');
    $('keitaro-share').textContent=data.botShare.toLocaleString('id-ID',{maximumFractionDigits:2})+'%';
    $('keitaro-summary').textContent='Periode: '+$('keitaro-period').selectedOptions[0].textContent+' · '+data.timezone+' · '+new Date(data.updatedAt).toLocaleString('id-ID')+(data.cached?' · Cache':'')+'. Tidak terhubung dengan request gambar lokal.';
    status('keitaro-report-status','Laporan berhasil diambil.');$('keitaro-state').textContent='Connected';
  }catch(error){status('keitaro-report-status',error.message,true);$('keitaro-state').textContent='Error';}
  finally{keitaroBusy(false);}
});
keitaroStatus();
