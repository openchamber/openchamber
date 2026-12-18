import {classifyDiagnostics} from './runtime-diagnostics.mjs';
import fs from 'node:fs';
import os from 'node:os';
import {createHash} from 'node:crypto';
import {setTimeout as sleep} from 'node:timers/promises';
import {chrome} from './src/chrome.mjs';
import {serve} from './src/server.mjs';
import {differential,effect,installFrameTrace} from './src/graphic.mjs';
const [out,key,machine]=process.argv.slice(2);
const sha=x=>createHash('sha256').update(x).digest('hex');
const identity=sha(fs.readFileSync(import.meta.filename));
const read=f=>JSON.parse(fs.readFileSync(f));
const jobs=read('selection.json').flatMap(g=>Object.values(g.recipes).map(r=>({unit:g.unit,r,digest:g.digest})));
const version=8;
const file=out+'/recipes-v8-'+machine+'.jsonl';
const done=new Set();
if(fs.existsSync(file)){
  let text=fs.readFileSync(file,'utf8');
  if(text&&!text.endsWith('\n')){
    const bytes=fs.readFileSync(file), end=bytes.lastIndexOf(10)+1;
    const tail=bytes.subarray(end);
    const backup=file+'.tail-'+sha(bytes);
    if(!fs.existsSync(backup)){const fd=fs.openSync(backup,'wx',0o600);try{fs.writeFileSync(fd,tail);fs.fsyncSync(fd)}finally{fs.closeSync(fd)}}
    if(!fs.readFileSync(backup).equals(tail))throw Error('Journal tail backup mismatch');
    fs.truncateSync(file,end);
    text=bytes.subarray(0,end).toString('utf8');
  }
  for(const line of text.trim().split('\n').filter(Boolean)){
    const row=JSON.parse(line);
    if(row.version!==version||row.key!==key||row.driver!==identity)throw Error('Journal provenance mismatch');
    done.add(row.unit+':'+row.id);
  }
}
const plan=read('plan.json');
const assigned=new Set(plan[machine]);
let stopped=false;
for(const sig of ['SIGINT','SIGTERM'])process.on(sig,()=>stopped=true);
const themes=['light','dark'];
const vk={Enter:13,Tab:9,Escape:27,Backspace:8,Space:32,ArrowUp:38,ArrowDown:40,ArrowLeft:37,ArrowRight:39};
function inspect(id,act){
  const nodes=[...document.querySelectorAll('[data-testid]')].filter(e=>e.dataset.testid===id&&e.checkVisibility({opacityProperty:true,visibilityProperty:true})&&e.getBoundingClientRect().width>0&&e.getBoundingClientRect().height>0);
  if(nodes.length!==1)return {count:nodes.length};
  const el=nodes[0];
  if(act)el.scrollIntoView({block:'nearest',inline:'nearest'});
  const r=el.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
  return {count:1,x,y,hit:el.contains(document.elementFromPoint(x,y)),viewport:r.bottom>0&&r.right>0&&r.top<innerHeight&&r.left<innerWidth};
}
function listen(){
  window.__recipeEvents=[];
  const count=id=>[...document.querySelectorAll('[data-testid]')].filter(e=>e.dataset.testid===id&&e.checkVisibility({opacityProperty:true,visibilityProperty:true})&&e.getClientRects().length).length;
  for(const type of ['click','pointerdown','pointerup','pointermove','focusin','input','keydown','keyup'])document.addEventListener(type,e=>{
    if(e.isTrusted)window.__recipeEvents.push({type,key:e.key,pointer:e.pointerId,x:e.clientX,y:e.clientY,ids:e.composedPath().map(n=>n?.dataset?.testid).filter(Boolean),following:window.__recipeFollowing?count(window.__recipeFollowing):null});
  },true);
}
function pressReceipt(events,id,following,point){
  const nearby=e=>Math.abs(e.x-point.x)<=1&&Math.abs(e.y-point.y)<=1;
  const sequence=events.filter(e=>['pointerdown','pointerup','click'].includes(e.type));
  if(sequence.length<2||sequence.length>3)return null;
  const [down,up,click]=sequence;
  if(down.type!=='pointerdown'||up.type!=='pointerup'||!sequence.every(nearby)||down.pointer!==up.pointer||
    !down.ids.includes(id)||!up.ids.includes(id))return null;
  if(!click)return following&&following!==id&&down.following===0&&up.following===0?{type:'pointer-transition',down,up}:null;
  if(click.type!=='click'||click.pointer!==up.pointer)return null;
  if(click.ids.includes(id))return {type:'click',down,up,click};
  if(following&&following!==id&&click.ids.includes(following))return {type:'retargeted-click',down,up,click};
  return null;
}
const faultAsset='chat-error-boundary-GI6QAgvT.js';
const faultDigest='d45179934d081fd13c0e0416cf19d43ae5acaddc12aefb39087b6427be6a1d18';
function expectedFault(side,id,error,boot,assetDigest){
  return side==='react'&&id==='chat-error-boundary-open-details'&&assetDigest===faultDigest&&boot.includes(error)&&
    error.split('\n')[0]==='Error: Failed A'&&error.split('\n')[1]?.endsWith('/assets/'+faultAsset+':3:700)');
}
async function lane(side){
  const state={imported:true,id:'',unit:'',theme:'light'};
  const app=await serve(0,state);
  let c;
  try{c=await chrome();await c.call('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,mobile:false,deviceScaleFactor:1});}
  catch(e){app.close();await c?.close();throw e}
  return {side,state,app,c};
}
async function attempt({side,state,app,c},unit,r,theme){
  const row={steps:[]};
  let category='driver';
  let bootDiagnosticCount=0;
  let phase='boot', target=r.from;
  const trace=[];
  row.trace=trace;
  try{
    Object.assign(state,{unit,id:r.from,theme});
    await c.call('Page.navigate',{url:'about:blank'});
    await c.call('Storage.clearDataForOrigin',{origin:app.url,storageTypes:'all'});
    await c.call('Emulation.setEmulatedMedia',{features:[{name:'prefers-color-scheme',value:theme}]});
    c.events.length=0;
    c.diagnostics.length=0;
    const url=app.url+'/'+side+'?'+new URLSearchParams({unit,state:r.from,only:r.from,scheme:theme});
    await c.call('Page.navigate',{url});
    const ev=(fn,...args)=>c.evaluate(`(${fn})(${args.map(x=>JSON.stringify(x)).join(',')})`);
    const until=async(fn)=>{for(let i=0;i<36;i++){const result=await fn();if(result)return result;await sleep(80)}throw Error('Marker or scene timeout')};
    await until(()=>c.evaluate(`(()=>{if(location.href!==${JSON.stringify(url)})return false;const tag=document.getElementById(${JSON.stringify(side==='nsh'?'nsh-params':'scene')});if(!tag)return false;const p=JSON.parse(tag.textContent),s=p.scene?JSON.parse(p.scene):p;return s.unit===${JSON.stringify(unit)}&&s.id===${JSON.stringify(r.from)}&&s.theme===${JSON.stringify(theme)}})()`));
    category='fixture';phase='start-marker';
    const marker=async(id,scroll=false)=>{const observation=await ev(inspect,id,scroll);const previous=trace.at(-1);const entry={phase,id,scroll,...observation};if(JSON.stringify(entry)!==JSON.stringify(previous)&&trace.length<200)trace.push(entry);return observation};
    row.start=await until(async()=>{for(const id of [r.from,r.from+'-frame']){const m=await marker(id);if(m.count>1)throw Error('Ambiguous start '+id);if(m.count===1&&m.viewport)return id}});
    await c.evaluate('document.fonts.ready.then(()=>true)');
    await ev(listen);
    bootDiagnosticCount=c.diagnostics.length;
    const final=r.steps.at(-1).waitFor;
    await ev(installFrameTrace,final);
    const finalCount=async()=>{
      const m=await marker(final);
      if(m.count>1)throw Error('Ambiguous final marker '+final);
      return m.count;
    };
    row.initialFinal=await finalCount();
    let disappeared=false;
    const decisive=r.steps.findLastIndex(s=>!s.waitFor);
    if(decisive<0)throw Error('Missing decisive action');
    const sample=async()=>{
      const count=await finalCount();
      if(count===0&&row.initialFinal)disappeared=true;
      if(count&&(!row.initialFinal||disappeared))throw Error('Final marker appeared before decisive action');
      return count;
    };
    for(const [index,s] of r.steps.entries()){
      const log={step:s};row.steps.push(log);
      phase=s.waitFor?'waitFor':'resolve-target';
      const id=s.press??s.hover??s.focus??s.type??s.waitFor;
      target=id??s.key;
      let point;
      if(id)point=await until(async()=>{
        const m=await marker(id,true);
        if(m.count>1)throw Error('Ambiguous target '+id);
        if(index<decisive)await sample();
        return m.count===1&&m.viewport&&m;
      });
      if((s.press||s.hover)&&!point.hit)throw Error('Covered action target '+id);
      if(s.hover)await c.call('Input.dispatchMouseEvent',{type:'mouseMoved',x:0,y:0});
      await c.evaluate('window.__recipeEvents.length=0;window.__recipeFollowing='+JSON.stringify(s.press&&side==='nsh'?r.steps[index+1]?.waitFor??null:null));
      if(index<=decisive){
        log.beforeFinal=await sample();
        if(index===decisive&&log.beforeFinal!==0)throw Error('Final marker did not disappear before decisive action');
      }
      phase='dispatch';
      if(s.key){
        if(!vk[s.key])throw Error('Unsupported key');
        for(const type of ['rawKeyDown','keyUp'])await c.call('Input.dispatchKeyEvent',{type,key:s.key==='Space'?' ':s.key,code:s.key,windowsVirtualKeyCode:vk[s.key]});
      }else if(s.press||s.hover){
        for(const type of s.hover?['mouseMoved']:['mousePressed','mouseReleased'])await c.call('Input.dispatchMouseEvent',{type,x:point.x,y:point.y,button:type==='mouseMoved'?'none':'left',clickCount:1});
      }else if(s.focus||s.type){
        const focused=await ev(id=>{const e=[...document.querySelectorAll('[data-testid]')].filter(x=>x.dataset.testid===id&&x.checkVisibility({opacityProperty:true,visibilityProperty:true})&&x.getClientRects().length);if(e.length!==1)return false;const f=e[0].matches('input,textarea,[contenteditable=true]')?e[0]:e[0].querySelector('input,textarea,[contenteditable=true]')??e[0];f.focus();return document.activeElement===f},id);
        if(!focused)throw Error('Focus failed '+id);
        log.focused=true;
        if(s.type)await c.call('Input.insertText',{text:s.text});
      }
      const type=s.press?'click':s.hover?'pointermove':s.type?'input':s.key?'keydown':null;
      if(type){
        phase='trusted-event';
        log.event=await until(async()=>{
          const events=await c.evaluate('window.__recipeEvents');
          if(!s.press)return events.find(e=>e.type===type&&(s.key?e.key===(s.key==='Space'?' ':s.key):e.ids.includes(id)));
          const following=r.steps[index+1]?.waitFor;
          const receipt=pressReceipt(events,id,side==='nsh'?following:null,point);
          if(receipt?.type==='pointer-transition'){
            if((await marker(following)).count!==1)return null;
            const completed=await c.evaluate('window.__recipeEvents');
            if(completed.some(e=>e.type==='click'))return null;
          }
          if(receipt?.type==='retargeted-click'){
            if((await marker(id)).count!==0||(await marker(following)).count!==1)return null;
          }
          return receipt;
        });
      }
      if(s.waitFor)log.marker=id;
      if(index<decisive)log.afterFinal=await sample();
    }
    phase='pixel';target=final;
    row.paint={target:final};await differential(c,row.paint);
    if(!effect(row.paint)||(await marker(final)).count!==1)throw Error('Missing stable final pixel effect');
    row.pass=true;
  }catch(e){
    const appError=c.events.find(v=>/^(?:\[nsh\] )?(?:Uncaught |TypeError:|Error:|ReferenceError:|Fixture load failed)/.test(v));
    row.category=appError?.includes('Fixture load failed')?'fixture':appError?'application':/^(?:Runtime\.|Page\.|Input\.|Storage\.|Emulation\.)|Target replaced|Unstable crop/.test(e.message)?'driver':category;
    row.reason=(appError??e.message).split('\n')[0].slice(0,250);
  }
  const assetDigest=side==='react'&&r.id==='chat-error-boundary-open-details'?sha(fs.readFileSync('react/assets/'+faultAsset)):null;
  row.runtime=classifyDiagnostics(c.diagnostics,{unit,id:r.id,side,bootDiagnosticCount,assetDigest});
  row.clean=row.pass===true&&row.runtime.clean;
  try{row.frameTrace=await c.evaluate('window.__paintFrameTrace?.finish()??null')}catch{}
  row.phase=phase;row.testID=target;
  row.browserErrors=c.events.filter(e=>/Error|exception|not provide an export/.test(e)).slice(-8).map(e=>e.slice(0,2400));
  try{row.trustedEvents=await c.evaluate('window.__recipeEvents?.slice(-24)??[]')}catch{}
  return row;
}
async function close(l){l.app.close();await l.c.close()}
const priority=id=>/^(external-open-code-plugin-banner-add-then-remove|file-position-editor-reopened)$/.test(id)?0:1;
const queue=jobs.filter(({unit,r})=>assigned.has(unit+':'+r.id)&&!done.has(unit+':'+r.id)).sort((a,b)=>priority(a.r.id)-priority(b.r.id)||a.unit.localeCompare(b.unit));
const workers=Number(process.env.RECIPE_WORKERS??1);
if(!Number.isInteger(workers)||workers<1||workers>2)throw Error('Expected 1 or 2 workers');
const fd=fs.openSync(file,'a',0o600);
try{
  async function worker(){
    let l;
    try{
      while(!stopped&&queue.length){
        const d=fs.statfsSync('.');if(d.bavail*d.bsize<10*1024**3)throw Error('Disk headroom below 10 GiB');
        if(os.loadavg()[0]>6||os.freemem()<1.5*1024**3){if(l){await close(l);l=null}await sleep(12000);continue}
        const {unit,r,digest}=queue.shift();const observations={};
        for(const side of ['nsh','react']){
          l=await lane(side);
          try{for(const t of themes)(observations[t]??={})[side]=await attempt(l,unit,r,t)}finally{await close(l);l=null}
        }
        const paired=themes.every(t=>['nsh','react'].every(s=>observations[t][s].pass));
        const clean=themes.every(t=>['nsh','react'].every(s=>observations[t][s].clean));
        fs.writeSync(fd,JSON.stringify({version,machine,key,driver:identity,unit,id:r.id,from:r.from,digest,observed:Date.now(),paired,clean,observations})+'\n');
        fs.fsyncSync(fd);
        if(queue.length%25===0)console.log('remaining',queue.length);
      }
    }finally{if(l)await close(l)}
  }
  const results=await Promise.allSettled(Array.from({length:workers},()=>worker().catch(e=>{stopped=true;throw e})));
  for(const x of results)if(x.status==='rejected')throw x.reason;
}finally{fs.closeSync(fd)}
