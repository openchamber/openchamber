import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {setTimeout as wait} from 'node:timers/promises';
import {chrome} from './chrome.mjs';
import {serve,scene} from './server.mjs';
import {build} from './build.mjs';
import {watchGallery} from './watch.mjs';
import {incremental} from './incremental.mjs';
import {pairs, Mismatch} from './pairs.mjs';
import {variants} from './catalog.mjs';
import {canvas} from './canvas.mjs';
import {proveRegions} from './regions.mjs';
import {loadGolden,seal} from './golden.mjs';

const [mode='check',arg,theme='light']=process.argv.slice(2);
const out=path.resolve(process.env.NSH_LAB_RUN||'evidence');
fs.mkdirSync(out,{recursive:true});
const write=(key,val)=>fs.writeFileSync(`${out}/${key}.json`,JSON.stringify(val,null,2)+'\n');
const hash=file=>createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const root=path.resolve(process.env.GALLERY_WORK||'work','packages/nsh');
const report={base:process.env.NSH_LAB_BASE??'e48fb08b28e3f5b79cadbba4ea0d934fb7bf83c4',candidate:process.env.NSH_LAB_CANDIDATE??null,
  sources:Object.fromEntries(['src/ui/form-dock.tsx','src/ui/permission-dock.tsx','gallery.tsx'].map(f=>[f,hash(`${root}/${f}`)])),
  releaseManifest:hash('logs/web-files.sha256'),cases:[]};
const covered=new Set();
const golden=['check','compare','pairs'].includes(mode)?loadGolden():null;
function regression(key,view,file){
  if(!golden.has(key+'.json')||!golden.has(key+'.png'))throw Error(`No sealed baseline for ${key}`);
  const facts=JSON.stringify(view);
  if(golden.get(key+'.json').toString()!==facts)throw new Mismatch(`${key} changed text, roles, state or geometry`);
  const diff=pixels(file,golden.get(key+'.png'));
  if(!diff||diff.over12)throw new Mismatch(`${key} changed pixels: ${JSON.stringify(diff)}`);
}
function receipt(){
  if(!process.env.NSH_LAB_SOURCE||!report.candidate||!['check','compare','pairs'].includes(mode))return;
  const paths=[...covered].sort();
  const watched=new Set(JSON.parse(fs.readFileSync(`${process.env.GALLERY_BUNDLE}/bundle.json`)).watchFiles);
  for(const p of paths){
    const staged=path.join(process.env.GALLERY_WORK,p);
    if(!watched.has(staged)||hash(staged)!==hash(path.join(process.env.NSH_LAB_SOURCE,p)))throw Error(`Source mismatch: ${p}`);
  }
  const tmp=`${out}/.coverage-${process.pid}`;
  fs.writeFileSync(tmp,JSON.stringify({schema:1,candidate:report.candidate,scope:`gallery-${mode}`,paths}),{flag:'wx'});
  fs.renameSync(tmp,`${out}/coverage.json`);
}
const c=mode==='canvas'?null:await chrome();
const width=1440,height=900;
const navigate=async(url,expect,edit)=>{
  const start=performance.now();
  if(edit){
    edit();
    while(performance.now()-start<5000){
      try{
        if(await c.evaluate(`document.querySelector('[role=dialog]')?.innerText.includes(${JSON.stringify(expect)})`))break;
      }catch(e){if(!/context|navigat/i.test(e.message))throw e}
      await wait(8);
    }
  }else{
    const response=await c.call('Page.navigate',{url});
    if(response.errorText)throw Error(response.errorText);
  }
  const result=await c.evaluate(`(async()=>{
    const start=performance.now();
    let frames=0;
    while(performance.now()-start<6000){
      await new Promise(requestAnimationFrame);
      frames++;
      const dialog=document.querySelector('[role=dialog],[role=region][aria-label]');
      if(!dialog||!dialog.innerText.includes(${JSON.stringify(expect)}))continue;
      const panel=dialog.querySelector('[data-testid$="-surface"],.oc-glass-floating');
      if(!panel||!panel.checkVisibility({opacityProperty:true,visibilityProperty:true}))continue;
      if(parseFloat(getComputedStyle(panel.parentElement).opacity)<.999)continue;
      await document.fonts.ready;
      await new Promise(requestAnimationFrame);
      await new Promise(requestAnimationFrame);
      return {frames:frames+2,visible:document.visibilityState==='visible'};
    }
    return {error:document.body.innerText.slice(0,350)};
  })()`);
  if(!result.visible||result.frames<3)throw new Mismatch(`Missing visible ${expect}: ${JSON.stringify(result)} ${c.events.filter(x=>x?.includes('[nsh]')&&x.includes('Error')).at(-1)?.slice(0,250)??''}`);
  return {...result,ms:performance.now()-start};
};
const inspect=()=>c.evaluate(`(()=>{
  const d=document.querySelector('[role=dialog],[role=region][aria-label]'),p=d.querySelector('[data-testid$="-surface"],.oc-glass-floating');
  const r=p.getBoundingClientRect();
  const controls=[...p.querySelectorAll('button,[role=button],[role=radio],[role=tab],textarea,input')].map(b=>{
    const k=b.getBoundingClientRect();
    return {name:b.getAttribute('aria-label')||b.innerText,role:b.getAttribute('role')||b.tagName.toLowerCase(),box:[k.x-r.x,k.y-r.y,k.width,k.height].map(Math.round),selected:b.getAttribute('aria-selected'),expanded:b.getAttribute('aria-expanded'),checked:b.getAttribute('aria-checked')};
  });
  return {text:p.innerText.replace(/\\s+/g,' ').trim(),controls,background:getComputedStyle(p).backgroundColor,container:d.getBoundingClientRect().width,
    clip:{x:Math.round(r.x),y:Math.round(r.y),width:Math.round(r.width),height:Math.round(r.height),scale:1}};
})()`);
async function replay(actions){
  for(const name of actions??[]){
    const point=await c.evaluate(`(()=>{
      const d=document.querySelector('[role=dialog]');
      const matches=[...d.querySelectorAll('button,[role=button],[role=radio],[role=tab]')].filter(e=>(e.getAttribute('aria-label')||e.innerText.trim())===${JSON.stringify(name)});
      if(matches.length!==1)return null;
      const el=matches[0];
      const r=el.getBoundingClientRect();
      return {x:r.x+r.width/2,y:r.y+r.height/2};
    })()`);
    if(!point)throw new Mismatch(`Missing control: ${name}`);
    for(const type of ['mousePressed','mouseReleased'])await c.call('Input.dispatchMouseEvent',{type,...point,button:'left',clickCount:1});
    await c.call('Input.dispatchMouseEvent',{type:'mouseMoved',x:1,y:1});
    await c.evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true)))))');
    if(name==='Blue'&&!await c.evaluate(`Array.from(document.querySelectorAll('[aria-checked=true],[aria-pressed=true]')).some(e=>(e.getAttribute('aria-label')||e.innerText.trim())==='Blue')`))throw new Mismatch('Blue not selected');
  }
  if(actions?.length)await wait(250);
}
const summary=values=>{
  const v=[...values].sort((a,b)=>a-b);
  return {n:v.length,median:(v[Math.floor((v.length-1)/2)]+v[Math.floor(v.length/2)])/2,p95:v[Math.ceil(v.length*.95)-1],max:v.at(-1)};
};
function pixels(a,b){
  const rgb=f=>execFileSync('convert',[Buffer.isBuffer(f)?'png:-':f,'-depth','8','rgb:-'],{maxBuffer:5000000,input:Buffer.isBuffer(f)?f:undefined});
  const x=rgb(a),y=rgb(b);
  if(x.length!==y.length)return null;
  let changed=0,over12=0;
  for(let i=0;i<x.length;i+=3){
    const delta=Math.max(Math.abs(x[i]-y[i]),Math.abs(x[i+1]-y[i+1]),Math.abs(x[i+2]-y[i+2]));
    if(delta)changed++;
    if(delta>12)over12++;
  }
  return {total:x.length/3,changed,over12};
}
async function run(input,compare=false){
  const key=`${input.id}-${input.theme}`;
  if(!/^[\w-]+$/.test(input.id)||!['dark','light'].includes(input.theme)||!Number.isFinite(input.width))throw Error('Invalid scene');
  const expect=input.permissions?'Permission required':input.forms[0].title||'Input needed';
  const data={key};
  report.cases.push(data);
  await c.call('Emulation.setEmulatedMedia',{features:[{name:'prefers-color-scheme',value:input.theme}]});
  if(compare){
    const app=await serve(0,input);
    try{
      data.baseline=await navigate(`${app.url}/full?session=${encodeURIComponent(input.sessionId)}`,expect);
      await replay(input.actions);
      const full=await inspect();
      input={...input,width:Math.min(768,full.container)};
      data.full=full;
      await c.screenshot(`${out}/${key}-full.png`);
      await c.screenshot(`${out}/${key}-app.png`,full.clip);
    }finally{app.close()}
    const match=await serve(0,{...input,width:data.full.container});
    try{
      await navigate(`${match.url}/nsh`,expect);
      await replay(input.actions);
      data.atAppWidth=await inspect();
      await c.screenshot(`${out}/${key}-matched.png`,data.atAppWidth.clip);
    }finally{match.close()}
  }
  write(key,input);
  const server=await serve(0,input);
  try{
    for(const side of ['nsh','react']){
      const timing=await navigate(`${server.url}/${side}?scheme=${input.theme}`,expect);
      await replay(input.actions);
      const view=await inspect();
      data[side]={...view,timing};
      await c.screenshot(`${out}/${key}-${side}.png`,view.clip);
      if(view.clip.width<100||view.clip.height<20||!view.controls.length)throw new Mismatch('Empty dock');
      if(input.contains&&!view.text.includes(input.contains))throw new Mismatch(`${side} missing ${input.contains}`);
      if(input.afterText&&view.text.replace(/Always: .*? Allow once/,'Always: … Allow once')!==input.afterText)throw new Mismatch(`${side} did not reach recorded dock state`);
      if(mode!=='capture'){
        if(view.container!==input.width)throw new Mismatch(`${side} container ${view.container} vs ${input.width}`);
        if(side==='nsh')regression(`${mode}-${key}`,view,`${out}/${key}-${side}.png`);
      }
    }
    const {nsh,react,full}=data;
    data.reference={sameText:nsh.text===react.text,widthDelta:nsh.clip.width-react.clip.width,heightDelta:nsh.clip.height-react.clip.height};
    data.reference.sameControls=JSON.stringify(nsh.controls)===JSON.stringify(react.controls);
    data.reference.pixels=!data.reference.widthDelta&&!data.reference.heightDelta?pixels(`${out}/${key}-nsh.png`,`${out}/${key}-react.png`):null;
    if(compare){
      const matched=data.atAppWidth;
      data.agreement={sameText:matched.text===full.text,sameControls:JSON.stringify(matched.controls)===JSON.stringify(full.controls),
        sameSize:matched.clip.width===full.clip.width&&matched.clip.height===full.clip.height,
        pixels:pixels(`${out}/${key}-app.png`,`${out}/${key}-matched.png`)};
      if(!data.agreement.sameText||!data.agreement.sameSize||!data.agreement.sameControls||data.agreement.pixels?.over12!==0)throw new Mismatch(`${key} differs from full NSH`);
    }
    console.log(key, data.reference, data.agreement??'');
  }finally{server.close()}
}
async function bench(){
  const state={...scene('dock-open'),width:1160};
  const hot=watchGallery(fast);
  const server=await serve(0,state,hot);
  const target=path.join(root,'src/ui/form-dock.tsx');
  const orig=fs.readFileSync(target,'utf8');
  const filename='src/ui/form-dock.tsx';
  report.measurements=[];
  try{
    for(let i=0;i<11;i++){
      const url=server.url+'/full?session='+state.sessionId;
      const full=await navigate(url,'Pick a color');
      const isolated=await navigate(server.url+'/nsh','Pick a color');
      const initial=await inspect();
      if(i===1)await c.screenshot(`${out}/initial.png`,initial.clip);
      let edit;
      if(process.env.GALLERY_WORK){
        const start=performance.now(),epoch=Date.now();
        const before='t("chat.questionCard.next")';
        const label=`Gallery ${i}`;
        const changed=orig.replaceAll(before,JSON.stringify(label));
        if(changed===orig)throw Error('No Next label for edit proof');
        const shown=await navigate(null,label,()=>fs.writeFileSync(target,changed));
        const built=hot.at(hot.version).result;
        edit={filename,ms:performance.now()-start,build:built,shown,label,epoch,run:await c.evaluate('window.galleryRun')};
        if(i===1)await c.screenshot(`${out}/edited.png`);
        await navigate(null,'Next',()=>fs.writeFileSync(target,orig));
        if(i===1){
          await c.screenshot(`${out}/restored.png`,initial.clip);
          report.restored=pixels(`${out}/initial.png`,`${out}/restored.png`);
          if(report.restored.over12)throw new Mismatch('Restored dock differs from the original');
        }
      }
      report.measurements.push({full,isolated,edit});
      if(process.env.TRACE)console.log(edit);
    }
    report.warm=Object.fromEntries(['full','isolated','edit'].filter(k=>report.measurements[0][k]).map(k=>[k,summary(report.measurements.slice(1).map(s=>s[k].ms))]));
    console.log(report.warm);
  }finally{
    server.close();
    await hot.close();
    if(process.env.GALLERY_WORK)fs.writeFileSync(target,orig);
  }
}
let fast;
try{
  if(['bench','canvas'].includes(mode))fast=incremental(process.env.GALLERY_WORK);
  await c?.call('Emulation.setDeviceMetricsOverride',{width,height,mobile:false,deviceScaleFactor:1});
  if(process.env.GALLERY_WORK) report.build=await build();
  if(mode==='canvas')await canvas({c,fast,out,report,summary});
  else if(mode==='bench')await bench();
  else if(mode==='exercise'){
    const chosen=variants.filter(v=>v.fixture===arg);
    if(!chosen.length)throw Error('Unknown fixture');
    await pairs({c,out,report,pixels,exercise:true,inputs:['light','dark'].flatMap(theme=>chosen.map(v=>({...v,theme})))});
  }
  else if(mode==='capture'){
    const input=arg==='-'?JSON.parse(fs.readFileSync(0)):arg.endsWith('.json')?JSON.parse(fs.readFileSync(arg)):scene(arg,theme);
    if(input.fixture)await pairs({c,out,report,inputs:[input]});else await run(input);
  }else{
  if(mode!=='pairs')for(const scheme of ['light','dark']){
    for(const id of ['permission-dock-single','permission-dock-several','dock-open','dock-queued'])await run(scene(id,scheme),mode==='compare');
    await run({...scene('permission-dock-several',scheme),id:'permission-edit',actions:['Request 2: edit'],contains:'2 of 3'},mode==='compare');
    await run({...scene('dock-open',scheme),id:'form-note',actions:['Blue','Next'],contains:'2 of 2'},mode==='compare');
  }
  if(mode!=='pairs')for(const name of ['permission-dock','form-dock'])covered.add(`packages/nsh/src/ui/${name}.tsx`);
  if(mode!=='compare')await pairs({c,out,report,regression,covered,pixels,inputs:['light','dark'].flatMap(theme=>variants.map(s=>({...s,theme})))});
  if(process.env.GALLERY_STRICT==='1'){
    const different=report.cases.filter(r=>!r.reference.sameText||!r.reference.sameControls||r.reference.pixels?.changed!==0);
    if(different.length)throw new Mismatch(`Strict React parity: ${different.map(r=>r.key).join(', ')}`);
  }
  await proveRegions({covered,report,c,exercise:async(dir,paths)=>{
    const states=[];
    if(paths.includes('packages/nsh/src/ui/form-dock.tsx'))states.push({...scene('dock-open'),actions:['Blue','Next']});
    if(paths.includes('packages/nsh/src/ui/permission-dock.tsx'))states.push({...scene('permission-dock-several'),actions:['Request 2: edit']});
    for(const input of states){
      const s=await serve(0,input,null,dir);
      try{
        await navigate(s.url+'/nsh',input.permissions?'Permission required':'Pick a color');
        await replay(input.actions);
        const view=await inspect();
        if(!view.text.includes(input.permissions?'2 of 3':'2 of 2'))throw Error('Probe failed postcondition');
      }finally{s.close()}
    }
    const selected=variants.filter(v=>paths.includes(`packages/nsh/src/ui/${v.sourceName}.tsx`));
    if(selected.length){
      const proof=`${out}/proof`;
      fs.mkdirSync(proof,{recursive:true});
      await pairs({c,out:proof,report:{cases:[]},inputs:selected.map(v=>({...v,theme:'light'})),regression,bundle:dir});
    }
  }});
  }
}catch(e){
  report.error=e.message;
  if(e instanceof Mismatch){
    if(['check','compare','pairs'].includes(mode))fs.writeFileSync(`${out}/failure-id`,`gallery-${report.cases.at(-1)?.key??'measurement'}\n`,{flag:'wx'});
    process.exitCode=1;
  }else process.exitCode=2;
  console.error(e);
}finally{
  await c?.close();
  report.coverage={checked:report.error?[]:[...covered],excluded:'All other paths including native, imported helpers, fixed React, runtime, generated resources and fixture inputs'};
  if(report.changed)report.coverage.uncovered=report.changed.filter(p=>!covered.has(p));
  report.resources={keys:hash('logs/resources.json'),reference:hash('logs/reference.json'),golden:golden?seal:null};
  const manifest=path.join(process.env.NSH_LAB_SOURCE??'base-e48fb08b','../receipt.json');
  if(process.env.NSH_LAB_SOURCE&&fs.existsSync(manifest)){
    const remote=JSON.parse(fs.readFileSync(manifest));
    if(remote.candidate===report.candidate)report.coverage.uncovered=(remote.changed_paths??[]).filter(p=>!report.coverage.checked.includes(p));
  }
  write(mode,report);
}
if(!process.exitCode)receipt();
