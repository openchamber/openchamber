import fs from 'node:fs';
import {setTimeout as wait} from 'node:timers/promises';
import {serve,scene} from './server.mjs';
import {watchGallery} from './watch.mjs';
import {Mismatch} from './pairs.mjs';
import {execFileSync} from 'node:child_process';
import {chrome} from './chrome.mjs';
const hz=Number(execFileSync('getconf',['CLK_TCK']));
function usage(){
  const seen=new Set();
  let ticks=0,pss=0;
  function visit(pid){
    if(seen.has(pid))return;
    seen.add(pid);
    try{
      const dir=`/proc/${pid}`;
      const fields=fs.readFileSync(dir+'/stat','utf8').split(') ').at(-1).split(' ');
      ticks+=fields.slice(11,15).reduce((sum,v)=>sum+Number(v),0);
      pss+=Number(fs.readFileSync(dir+'/smaps_rollup','utf8').match(/^Pss:\s+(\d+)/m)?.[1]??0);
      for(const child of fs.readFileSync(`${dir}/task/${pid}/children`,'utf8').trim().split(' '))if(child)visit(Number(child));
    }catch(e){if(!['ESRCH','ENOENT'].includes(e.code))throw e}
  }
  visit(process.pid);
  return {cpuMs:ticks*1000/hz,pssMiB:pss/1024,processes:seen.size,time:performance.now()};
}

export async function canvas({fast,out,report,summary}){
  let c;
  const hot=watchGallery(fast), state=scene('search-canvas','dark');
  const s=await serve(0,state,hot);
  const file=process.env.GALLERY_WORK+'/packages/nsh/src/ui/session-search-input.tsx';
  const original=fs.readFileSync(file,'utf8');
  const fields=`[...document.querySelectorAll('[data-testid^=cell-] input')].map(e=>({value:e.value,y:e.getBoundingClientRect().y,h:e.getBoundingClientRect().height}))`;
  async function visible(prefix){
    const result=await c.evaluate(`(async()=>{
      const end=performance.now()+4800;
      while(performance.now()<end){
        await new Promise(requestAnimationFrame);
        const rows=${fields};
        if(rows.length===${state.canvas.length}&&rows.every((r,i)=>r.y>=0&&r.h>0&&r.y+r.h<innerHeight&&r.value===${JSON.stringify(prefix)}+${JSON.stringify(state.canvas.map(r=>r.value))}[i])){
          await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame);
          return {rows,run:window.galleryRun};
        }
      }
      return {fail:${fields},text:document.body.innerText.slice(0,160),run:window.galleryRun};
    })()`);
    if(!result.rows)throw new Mismatch(JSON.stringify([result,c.events.slice(-3).map(x=>x?.slice(0,150))]));
    return result;
  }
  report.samples={};
  try{
    for(const method of ['remount','live']){
      c=await chrome();
      await c.call('Emulation.setDeviceMetricsOverride',{width:1440,height:900,mobile:false,deviceScaleFactor:1});
      const samples=report.samples[method]=[];
      await c.call('Page.navigate',{url:s.url+'/nsh?remount='+(method==='live'?'0':'1')});
      await visible('');
      let begin;
      for(let i=0;i<=10;i++){
        const resources=usage();
        if(i===1)begin=resources;
        const prefix=`test-${i}: `;
        const edited=original.replace('value={draft()}','value={'+JSON.stringify(prefix)+'+draft()}');
        if(edited===original)throw Error('Missing search edit point');
        const start=performance.now();
        fs.writeFileSync(file,edited);
        const shown=await visible(prefix);
        const ms=performance.now()-start;
        if(shown.run.live!==(method==='live'))throw Error('Unexpected refresh path');
        samples.push({ms,build:hot.at(hot.good).result,resources,...shown});
        if(i===1)await c.screenshot(`${out}/canvas-${method}.png`);
        fs.writeFileSync(file,original);
        await visible('');
      }
      const end=usage();
      console.log(method,report[method]={...summary(samples.slice(1).map(x=>x.ms)),
        cpuMsPerUpdate:(end.cpuMs-begin.cpuMs)/20,cpuPercent:100*(end.cpuMs-begin.cpuMs)/(end.time-begin.time),
        sampledPssMiB:summary(samples.slice(1).map(x=>x.resources.pssMiB)),end});
      if(method==='remount'){await c.close();c=null}
    }
    const config=process.env.GALLERY_WORK+'/packages/nsh/nsh.json';
    const clean=fs.readFileSync(config);
    const before=hot.good;
    fs.writeFileSync(config,'{broken');
    await wait(200);
    await hot.at(hot.version).ready.catch(()=>{});
    if(hot.good!==before||!hot.at(hot.version).error)throw Error('Bad configuration accepted');
    await c.call('Page.navigate',{url:s.url+'/nsh'});
    await visible('');
    fs.writeFileSync(config,clean);
    await wait(150);
    await hot.at(hot.version).ready;
    await wait(900);
    fs.writeFileSync(file,original.replace('value={draft()}','value={"back "+draft()}'));
    await visible('back ');
    report.recovered=hot.at(hot.good).result.mode==='increment';
    if(!report.recovered)throw Error('Fast path was not restored');
  }finally{s.close();await hot.close();await c?.close();fs.writeFileSync(file,original)}
}
