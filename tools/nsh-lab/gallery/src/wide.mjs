import fs from 'node:fs';
import os from 'node:os';
import {setTimeout as wait} from 'node:timers/promises';
import {chrome} from './chrome.mjs';
import {serve} from './server.mjs';
import {createHash} from 'node:crypto';
const out=process.env.GALLERY_IMPORT_OUT;
const groups=JSON.parse(fs.readFileSync('selection.json'));
const {key}=JSON.parse(fs.readFileSync(out+'/identity.json'));
const start=Date.now(),deadline=Number(process.env.GALLERY_UNTIL||start/1000+7200)*1000;
const cgroup='/sys/fs/cgroup'+fs.readFileSync('/proc/self/cgroup','utf8').trim().split('::')[1];
const stat=file=>Number(fs.readFileSync(`${cgroup}/${file}`,'utf8').trim());
const hash=value=>createHash('sha256').update(value).digest('hex');
const queue=[],done=new Set(),counts={},covered=new Set();
const priority=id=>/closed|hidden|invisible|disabled|loading|none|pending|offscreen/.test(id)?1:0;
for(const g of groups)g.ids.sort((a,b)=>priority(a)-priority(b));
for(let i=0;i<Math.max(...groups.map(g=>g.ids.length));i++)for(const g of groups)if(g.ids[i])queue.push([g.unit,g.ids[i],i]);
let c,runs=0,failures=0,partial=0,stop=false;
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>stop=true);
function save(phase){
  const data={key,phase,elapsed:Math.round((Date.now()-start)/1000),groups:groups.length,visited:done.size,paired:covered.size,
    states:runs,verified:runs-failures,partial,peakMiB:Math.round(stat('memory.peak')/1048576),cpu:fs.readFileSync(cgroup+'/cpu.stat','utf8').split('\n')[0],counts};
  fs.writeFileSync(out+'/progress.tmp',JSON.stringify(data,null,2));fs.renameSync(out+'/progress.tmp',out+'/progress.json');
  if(runs%100===0||phase!=='running')console.log(phase,runs,done.size,covered.size,runs-failures,data.elapsed,data.peakMiB);
}
async function visible(id){
  const until=performance.now()+2100;
  const seen=e=>{
    if(!e.checkVisibility({visibilityProperty:true,opacityProperty:true}))return false;
    const r=e.getBoundingClientRect();
    return r.width>0&&r.height>0&&r.bottom>0&&r.right>0&&r.top<innerHeight&&r.left<innerWidth;
  };
  let why='missing';
  const find=()=>{
    const list=Array.from(document.querySelectorAll('[data-testid]')).filter(e=>[id,id+'-frame'].includes(e.dataset.testid));
    const exact=list.filter(e=>e.dataset.testid===id&&seen(e));
    const targets=exact.length?exact:list.filter(seen);
    why=targets.length>1?'duplicate':list.length?'hidden':'missing';
    return targets.length===1?targets[0]:null;
  };
  while(performance.now()<until){
    await new Promise(r=>setTimeout(r,45));
    const el=find();
    if(!el)continue;
    await document.fonts.ready;
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    if(find()!==el)continue;
    const rect=el.getBoundingClientRect();
    const items=[el,...el.querySelectorAll('button,input,textarea,svg,canvas,img,[role],a,span,p,div')];
    const painted=items.some(e=>{
      if(!seen(e)||!(e.matches('button,input,textarea,svg,canvas,img,a,[role=checkbox],[role=switch]')||Array.from(e.childNodes).some(n=>n.nodeType===3&&n.textContent.trim())))return false;
      const r=e.getBoundingClientRect();
      const x=(Math.max(r.left,0)+Math.min(innerWidth,r.right))/2,y=(Math.max(r.top,0)+Math.min(innerHeight,r.bottom))/2;
      const top=document.elementFromPoint(x,y);
      return top&&el.contains(top)&&(e.contains(top)||top.contains(e));
    });
    if(!painted){why='no visible content';continue}
    return {target:el.dataset.testid,w:Math.round(rect.width),h:Math.round(rect.height),text:el.innerText.trim().slice(0,4096)};
  }
  return {reason:why};
}
async function run(unit,id,theme){
  const s=await serve(0,{unit,id,theme,imported:true});
  const row={unit,id,theme,key};
  try{
    await c.call('Emulation.setEmulatedMedia',{features:[{name:'prefers-color-scheme',value:theme}]});
    for(const side of ['nsh','react']){
      c.events.length=0;
      const query=new URLSearchParams({unit,state:id,only:id,scheme:theme});
      await c.call('Page.navigate',{url:`${s.url}/${side}?${query}`});
      const r=await c.evaluate(`(${visible.toString()})(${JSON.stringify(id)})`);
      const error=c.events.find(v=>/^(?:\[nsh\] )?(?:Uncaught |TypeError:|Error:|ReferenceError:|Fixture load failed)/.test(v));
      if(error)r.reason=error.split('\n')[0].replace(/https?:\/\/[^ ]+/g,'URL').slice(0,105);
      if(r.text!==undefined){r.textHash=hash(r.text).slice(0,16);delete r.text}
      row[side]=r;
    }
    row.verified=['nsh','react'].every(k=>row[k].target&&!row[k].reason);
  }catch(e){row.reason=e.message.split('\n')[0].slice(0,90);row.verified=false}
  finally{s.close()}
  fs.appendFileSync(out+'/rows.jsonl',JSON.stringify(row)+'\n');
  if(!row.verified)for(const k of ['nsh','react'])if(row[k]?.reason||row.reason){
    const reason=row.reason||`${k}: ${row[k].reason}`;
    counts[reason]=(counts[reason]??0)+1;
    if(row.reason)break;
  }
  return row;
}
try{
  for(const [unit,id,round] of queue){
    if(stop||Date.now()>deadline||fs.existsSync(out+'/STOP'))break;
    const disk=fs.statfsSync('.');
    if(disk.bavail*disk.bsize<10*1024**3)break;
    while(os.freemem()<800*1024**2||os.loadavg()[0]>7||fs.existsSync(out+'/PAUSE')){
      if(stop||Date.now()>deadline||fs.existsSync(out+'/STOP'))break;
      save('yield');await wait(15000);
    }
    if(stop||Date.now()>deadline||fs.existsSync(out+'/STOP'))break;
    if(!c||runs%40===0||stat('memory.current')>4.5*1024**3){
      await c?.close();c=await chrome();
      await c.call('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,mobile:false,deviceScaleFactor:1});
    }
    const a=await run(unit,id,'light'),b=await run(unit,id,'dark');
    if(a.verified&&b.verified)covered.add(unit);else failures++;
    if(a.verified!==b.verified)partial++;
    done.add(unit);runs++;
    if(a.reason||b.reason){await c.close();c=null}
    if(runs%10===0||runs===groups.length||runs===1)save(runs===groups.length?'first-pass':'running');
    if(runs===groups.length)fs.copyFileSync(out+'/progress.json',out+'/first-pass.json');
    if(runs>=Number(process.env.GALLERY_LIMIT||Infinity))break;
  }
}finally{await c?.close();save(runs===queue.length?'complete':'partial')}
