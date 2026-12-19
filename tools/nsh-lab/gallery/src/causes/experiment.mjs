import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {setTimeout as wait} from 'node:timers/promises';
import {build} from '../build.mjs';
import {chrome} from '../chrome.mjs';
import {serve} from '../server.mjs';
import {alignSpinner} from './spinner.mjs';
const out=process.env.CAUSE_OUT;
const sha=b=>createHash('sha256').update(b).digest('hex');
// The dock is positioned above the composer. Leave the same headroom as FormDock.
function position(){
const fixture='work/packages/nsh/harness/fixtures/permission-dock.tsx';
const source=fs.readFileSync(fixture,'utf8');
const positioned=source.replace('style={{ width: state.width','class="relative mt-[280px]" style={{ width: state.width');
if(source===positioned)throw Error('Unknown permission frame');
fs.writeFileSync(fixture,positioned);
fs.writeFileSync(out+'/fixture.json',JSON.stringify({fixture,before:sha(source),after:sha(positioned)}));
}
position();
const path=u=>`packages/nsh/src/ui/${u}.tsx`;
const candidate=process.env.CAUSE_VERIFY==='1'?(await import('./verify.mjs')).candidate:null;
const edits=candidate?.edits??[
  ['settings-page-layout','SettingsPageLayout','w-full max-w-[840px] self-center','w-full max-w-[840px] self-center bg-status-error'],
  ['permission-dock','PermissionDock','min-w-0 truncate text-foreground">{title()}','min-w-0 truncate text-status-error">{title()}'],
  ['form-dock','FormDock','leading-[20px] text-foreground">{title()}</Text>\n        <If','leading-[20px] text-status-error">{title()}</Text>\n        <If'],
].map(([u,symbol,from,to])=>{
  const file=path(u),base=fs.readFileSync(`base-e48fb08b/${file}`,'utf8');
  if(base.split(from).length!==2||fs.readFileSync(`work/${file}`,'utf8')!==base)throw Error('Expected one site: '+file);
  const edited=base.replace(from,to);
  return {base,edited,change:{path:file,symbol,before:sha(base),after:sha(edited),line:base.slice(0,base.indexOf(from)).split('\n').length}};
});
const cases=candidate?.cases??[
  ['agents-page','agents-page-loaded',0],['agents-page','agents-page-load-failed',0],
  ['behavior-page','behavior-page-base',0],['behavior-page','behavior-page-missing',0],
  ['permission-dock','permission-dock-single',1],['permission-dock','permission-dock-several',1],
  ['form-dock','dock-open',2],['form-dock','dock-queued',2],
].flatMap(([unit,id,n])=>['light','dark'].map(theme=>({unit,id,theme,n})));
const viewport={width:1080,height:1000};
const data=cases.map(({unit,id,theme})=>({schema:1,unit,id,theme,side:'nsh',viewport,changes:edits.map(e=>e.change),reverts:[]}));
const write=(name,body)=>fs.writeFileSync(out+'/'+name,body);
const save=()=>write('observations.jsonl',data.map(r=>JSON.stringify(r)).join('\n')+'\n');
if(!candidate){
  write('truth.json',JSON.stringify(cases.map(({n,...row})=>({...row,path:edits[n].change.path}))));
  write('mutations.json',JSON.stringify(edits.map(({change,base,edited})=>({...change,original:base.split('\n')[change.line-1],replacement:edited.split('\n')[change.line-1]})),null,2));
}
async function measure(id,settle){
  const visible=e=>e.checkVisibility({visibilityProperty:true,opacityProperty:true})&&e.getBoundingClientRect().width>0&&e.getBoundingClientRect().height>0;
  if(settle){
  const end=performance.now()+5500;
  while(performance.now()<end){
    if([...document.querySelectorAll('[data-testid]')].filter(e=>e.dataset.testid===id&&visible(e)).length===1)break;
    await new Promise(r=>setTimeout(r,65));
  }
  await document.fonts.ready;
  await new Promise(r=>setTimeout(r,450));
  }
  return [...document.querySelectorAll('[data-testid]')].filter(visible).map(e=>{
    const r=e.getBoundingClientRect();
    return {id:e.dataset.testid,parent:e.parentElement?.closest('[data-testid]')?.dataset.testid??null,x:Math.floor(r.left),y:Math.floor(r.top),width:Math.ceil(r.right)-Math.floor(r.left),height:Math.ceil(r.bottom)-Math.floor(r.top)};
  });
}
async function capture(c,row,dir,key,phase,spinner){
  const {unit,id,theme}=row;
  const s=await serve(0,{unit,id,theme,imported:true},null,dir);
  const errors=[];
  try{
    c.events.length=0;
    await c.call('Emulation.setEmulatedMedia',{features:[{name:'prefers-color-scheme',value:theme}]});
    await c.call('Page.navigate',{url:`${s.url}/nsh?state=${id}&unit=${unit}&scheme=${theme}`});
    await wait(80);
    let regions=await c.evaluate(`(${measure})(${JSON.stringify(id)},true)`);
    const clock=spinner?await alignSpinner(c):null;
    if(clock)regions=await c.evaluate(`(${measure})(${JSON.stringify(id)},false)`);
    const targets=regions.filter(r=>r.id===id);
    if(targets.length!==1)errors.push('missing or duplicate marker');
    else if(targets[0].y<0||targets[0].y>=viewport.height)errors.push('clipped fixture');
    const png=`${phase}-${unit}-${id}-${theme}.png`;
    if(clock){
      await clock.capture(out+'/'+png);
      if(!candidate&&phase==='reference'&&theme==='light'){
        await clock.advance(1);
        await clock.capture(out+'/different-'+png);
        await clock.advance(0);
        await clock.capture(out+'/repeat-'+png);
      }
    }else await c.screenshot(out+'/'+png);
    errors.push(...c.events.filter(v=>/^(?:\[nsh\] )?(Uncaught |TypeError:|Error:|ReferenceError:|Fixture load failed)/.test(v)).map(v=>v.split('\n')[0].slice(0,110)));
    return {build:key,png,sha256:sha(fs.readFileSync(out+'/'+png)),regions,errors};
  }finally{s.close()}
}
const c=await chrome();
try{
  await c.call('Emulation.setDeviceMetricsOverride',{...viewport,mobile:false,deviceScaleFactor:1});
  const phases=candidate?['reference','candidate']:['reference','candidate','minus0','minus1','minus2','restored'];
  for(const phase of phases){
    const skip=phase.startsWith('minus')?Number(phase.slice(5)):-1;
    const active=edits.filter((_,i)=>!['reference','restored'].includes(phase)&&i!==skip);
    for(const edit of edits){
      const file='work/'+edit.change.path;
      fs.writeFileSync(file,active.includes(edit)?edit.edited:edit.base);
      if(sha(fs.readFileSync(file))!==edit.change[active.includes(edit)?'after':'before'])throw Error('Source drift');
    }
    const dir='build-'+phase;
    if(candidate)await candidate.budget();
    let stats;
    try{stats=await build(dir)}
    catch(error){
      if(!candidate||skip<0)throw error;
      write(phase+'.json',JSON.stringify({error:'isolated build failed',path:edits[skip].change.path}));
      continue;
    }
    const meta=JSON.parse(fs.readFileSync(dir+'/bundle.json'));
    const key=sha(JSON.stringify([...new Set([...meta.chunks,'bundle.js'])].sort().map(f=>[f,sha(fs.readFileSync(dir+'/'+f))])));
    const selected=skip<0||!candidate?data:data.filter(row=>row.selected.includes(edits[skip].change.path));
    write(phase+'.json',JSON.stringify({key,stats,active:active.map(e=>e.change.path),views:selected.length}));
    let errors=0;
    for(const row of selected){
      if(candidate)await candidate.budget();
      const spinner=row.unit==='agents-page'&&row.id==='agents-page-load-failed';
      // Virtual time belongs to the target. Never reuse this target for other scenes.
      const page=spinner?await chrome():c;
      let shot;
      try{
        if(spinner)await page.call('Emulation.setDeviceMetricsOverride',{...viewport,mobile:false,deviceScaleFactor:1});
        shot=await capture(page,row,dir,key,phase,spinner);
      }finally{if(spinner)await page.close()}
      errors+=Number(shot.errors.length>0);
      if(skip>=0)row.reverts.push({path:edits[skip].change.path,...shot});
      else row[phase]=shot;
      save();
    }
    console.log(phase,stats.bytes,errors,key.slice(0,10));
    if(candidate&&phase==='candidate'){
      phases.push(...candidate.select(data,meta),'restored');
      save();
    }
    fs.rmSync(dir,{recursive:true});
  }
}finally{await c.close()}
