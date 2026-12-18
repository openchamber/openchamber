import fs from 'node:fs';
import os from 'node:os';
import {setTimeout as wait} from 'node:timers/promises';
import {createHash} from 'node:crypto';
import {differential,effect} from './graphic.mjs';
import {chrome} from './chrome.mjs';
const out=process.env.GALLERY_IMPORT_OUT;
const read=f=>JSON.parse(fs.readFileSync(f));
const resume=fs.existsSync(out+'/runtime.json');
const {key}=read(out+(resume?'/runtime.json':'/identity.json'));
const earlier=resume?read(out+'/seen.json'):{},seen=new Set(earlier.seen),failed=new Set(earlier.fail);
const groups=read('selection.json');
const start=Date.now(),deadline=Number(process.env.GALLERY_UNTIL||start/1000+7200)*1000;
const scope='/sys/fs/cgroup'+fs.readFileSync('/proc/self/cgroup','utf8').trim().split('::')[1];
const stat=f=>Number(fs.readFileSync(`${scope}/${f}`,'utf8').trim());
const queue=[],done=new Set(),covered=new Set(),counts={};
const priority=id=>/closed|hidden|invisible|disabled|loading|none|pending|offscreen|empty|absent|collapsed|no-agent/.test(id)?1:0;
for(const g of groups){
  g.pending=g.ids.filter(id=>!['light','dark'].every(t=>seen.has(`${g.unit}:${id}:${t}`))).sort((a,b)=>priority(a)-priority(b));
  g.visited=g.ids.length!==g.pending.length;
  g.paired=g.ids.some(id=>!g.pending.includes(id)&&!failed.has(g.unit+':'+id));
}
for(const g of groups.filter(g=>!g.visited))queue.push([g.unit,g.pending.shift()]);
const remaining=queue.length;
for(let i=0;i<Math.max(...groups.map(g=>g.pending.length));i++){
  for(const g of groups.slice().sort((a,b)=>Number(a.paired)-Number(b.paired)))if(g.pending[i])queue.push([g.unit,g.pending[i]]);
}
// Only the installed immutable build gets long-lived resource responses.
// Scene HTML and all state are still served fresh for every navigation.
const server=fs.readFileSync('src/server.mjs','utf8')
  .replace("dir===web?'private, max-age=3600':'no-store'","'private, max-age=3600'")
  .replace("return send(res,text,'text/javascript');","res.setHeader('Cache-Control','private, max-age=3600');return send(res,text,'text/javascript');");
fs.writeFileSync('src/shared-server.mjs',server);
const {serve}=await import('./shared-server.mjs');
const source=fs.readFileSync('src/wide.mjs','utf8');
const observe=source.slice(source.indexOf('async function visible('),source.indexOf('async function run('))
  .replace('+2100','+1450').replace('el.innerText.trim()','(el.innerText??el.textContent??"").trim()')
  .replace("if(!painted){why='no visible content';continue}",`if(!painted&&performance.now()<until-1000)continue;`);
const retries=new Set(earlier.retry);
const dom=new Set(earlier.dom);
const rank=k=>k==='fusion-icon:fusion-icon-base'&&retries.has(k)?0:retries.has(k)?1:dom.has(k)?2:3;
queue.sort((a,b)=>rank(a.join(':'))-rank(b.join(':')));
const lanes=[];
let runs=0,failures=0,stop=false,partial=0;
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>stop=true);
async function reset(){
  for(const lane of lanes.splice(0)){lane.app.close();await lane.c.close()}
}
async function init(){
  await reset();
  for(const side of ['nsh','react']){
    const state={imported:true,unit:'',id:'',theme:'light'},c=await chrome();
    const app=await serve(0,state);
    lanes.push({c,app,side,state});
    await c.call('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,mobile:false,deviceScaleFactor:1});
  }
}
async function capture({c,app,side,state},unit,id,theme){
  Object.assign(state,{unit,id,theme});
  const query=new URLSearchParams({unit,state:id,only:id,scheme:theme});
  const url=`${app.url}/${side}?${query}`;
  try{
    await c.call('Page.navigate',{url:'about:blank'});
    await c.call('Storage.clearDataForOrigin',{origin:app.url,storageTypes:'all'});
    await c.call('Emulation.setEmulatedMedia',{features:[{name:'prefers-color-scheme',value:theme}]});
    c.events.length=0;
    await c.call('Page.navigate',{url});
    const r=await c.evaluate(`(async()=>{
      const tag=${side==='react'?'"scene"':'"nsh-params"'};
      for(let n=0;n<100&&(location.href!==${JSON.stringify(url)}||!document.getElementById(tag));n++)await new Promise(r=>setTimeout(r,10));
      const data=document.getElementById(tag);
      if(!data)return {reason:"scene missing"};
      const scene=JSON.parse(data.textContent);
      const input=scene.scene?JSON.parse(scene.scene):scene;
      if(location.href!==${JSON.stringify(url)}||input.id!==${JSON.stringify(id)}||input.theme!=="${theme}"||input.unit!==${JSON.stringify(unit)})return {reason:"wrong scene"};
      return (${observe})(${JSON.stringify(id)});
    })()`);
    if(r.target)await differential(c,r);
    const error=c.events.find(v=>/^(?:\[nsh\] )?(?:Uncaught |TypeError:|Error:|ReferenceError:|Fixture load failed)/.test(v));
    if(error)r.reason=error.split('\n')[0].replace(/https?:\/\/[^ ]+/g,'URL').slice(0,105);
    if(r.text!==undefined){r.textHash=createHash('sha256').update(r.text).digest('hex').slice(0,16);delete r.text}
    return r;
  }catch(e){return {reason:'driver: '+e.message.split('\n')[0].slice(0,80)}}
}
function save(phase){
  const progress={key,phase,elapsed:Math.round((Date.now()-start)/1000),groups:groups.length,remaining,visited:done.size,paired:covered.size,states:runs,verified:runs-failures,partial,
    peakMiB:Math.round(stat('memory.peak')/1048576),cpu:fs.readFileSync(scope+'/cpu.stat','utf8').split('\n')[0],counts};
  fs.writeFileSync(out+'/progress.tmp',JSON.stringify(progress,null,2));fs.renameSync(out+'/progress.tmp',out+'/progress.json');
  if(runs%100===0||phase!=='running')console.log(phase,runs,done.size,covered.size,runs-failures,progress.elapsed,progress.peakMiB);
}
const halt=()=>stop||Date.now()>deadline||fs.existsSync(out+'/STOP');
try{
  for(const [unit,id] of queue){
    const disk=fs.statfsSync('.');
    if(halt()||disk.bavail*disk.bsize<10*1024**3)break;
    while(!halt()&&(os.loadavg()[0]>7||os.freemem()<800*1024**2||fs.existsSync(out+'/PAUSE'))){
      if(lanes.length){await reset();save('yield')}
      await wait(12000);
    }
    if(halt())break;
    if(!lanes.length||runs%140===0||stat('memory.current')>4.5*1024**3)await init();
    let success=0,broken=false;
    for(const theme of ['light','dark']){
      const [nsh,react]=await Promise.all(lanes.map(l=>capture(l,unit,id,theme)));
      const verified=[nsh,react].every(r=>r.target&&!r.reason&&r.w>0&&r.h>0&&effect(r));
      fs.appendFileSync(out+'/rows.jsonl',JSON.stringify({unit,id,theme,key,nsh,react,verified,observed:Date.now()})+'\n');
      if(verified)success++;
      for(const [side,r] of Object.entries({nsh,react}))if(r.reason){
        const reason=side+': '+r.reason;counts[reason]=(counts[reason]??0)+1;
        if(r.reason.startsWith('driver:'))broken=true;
      }
    }
    if(broken)await reset();
    done.add(unit);runs++;
    if(success===2)covered.add(unit);else failures++;
    if(success===1)partial++;
    if(runs===1||runs%10===0||runs===remaining)save(runs===remaining?'first-pass':'running');
    if(runs===remaining)fs.copyFileSync(out+'/progress.json',out+'/first-pass.json');
    if(runs>=Number(process.env.GALLERY_LIMIT||Infinity))break;
  }
}finally{await reset();save(runs===queue.length?'complete':'partial')}
