import fs from 'node:fs';
import {setTimeout as wait} from 'node:timers/promises';
import {chrome} from './chrome.mjs';
import {build} from './build.mjs';
import {watchGallery} from './watch.mjs';
import {serve,scene} from './server.mjs';
import {incremental} from './incremental.mjs';
import {install} from './actions.mjs';
import {pairs} from './pairs.mjs';

const work=process.env.GALLERY_WORK,out=process.env.NSH_LAB_RUN;
const report={cases:[]};
const fast=incremental(work);
await build();
const hot=watchGallery(fast),s=await serve(0,null,hot),c=await chrome();
const field=`[...document.querySelectorAll('[data-testid^=cell-] input')]`;
const state=()=>c.evaluate(`${field}.map(e=>[e.value,e===document.activeElement,e.selectionStart,e.selectionEnd,e.placeholder])`);
async function open(id,n){
  await c.call('Page.navigate',{url:`${s.url}/nsh?state=${id}`});
  await c.evaluate(`(async()=>{for(let i=0;i<250&&${field}.length!==${n};i++)await new Promise(requestAnimationFrame)})()`);
  await wait(200);
}
async function type(i,text){
  await c.evaluate(`{const e=${field}[${i}];e.focus();e.select()}`);
  await c.call('Input.insertText',{text});
}
try{
  await open('search-empty',1);
  const input=scene('search-empty');
  await c.evaluate(`window.rec=(${install.toString()})(document,${JSON.stringify(input.targets)});true`);
  await type(0,'abcdef');
  await wait(100);
  await c.evaluate(`${field}[0].setSelectionRange(2,4)`);
  await wait(120);
  const point=await c.evaluate(`(()=>{const r=${field}[0].getBoundingClientRect();return {x:r.right-6,y:r.y+8}})()`);
  for(const type of ['mousePressed','mouseReleased'])await c.call('Input.dispatchMouseEvent',{type,...point,button:'left',clickCount:1});
  await wait(200);
  report.record=await c.evaluate('window.rec.save()');
  console.log(report.record);
  try{await pairs({c,out,report,inputs:[{...input,...report.record}]})}catch(e){report.replayError=e.message}
  await open('search-canvas',4);
  for(let i=0;i<4;i++)await type(i,`draft${i}`);
  await c.evaluate(`${field}[3].setSelectionRange(2,4)`);
  await wait(350);
  report.before=await state();
  const root=work+'/packages/nsh/';
  const dep=root+'fixture-search.tsx',file=root+'src/ui/session-search-input.tsx';
  const original=fs.readFileSync(file,'utf8');
  async function refresh(version){
    const end=performance.now()+6000;
    while(performance.now()<end){
      if(await c.evaluate(`window.galleryRun?.end>${report.previous??0}`)){
        const run=await c.evaluate('window.galleryRun');
        report.previous=run.end;
        if(hot.good===version){await wait(450);return {run,state:await state(),result:hot.at(version).result}}
      }
      await wait(30);
    }
    throw Error(JSON.stringify([hot.version,hot.good,c.events.slice(-3)]));
  }
  fs.writeFileSync(dep,fs.readFileSync(dep,'utf8').replace('t("sessions.sidebar.header.search.placeholder")','"Updated dependency"'));
  await wait(90);
  report.overlap=hot.version===1&&hot.good===0;
  fs.writeFileSync(file,original.replace('placeholder={props.placeholder}','placeholder={props.placeholder+"!"}'));
  report.rapid=await refresh(2);
  fs.writeFileSync(file,original.replace('placeholder={props.placeholder}','placeholder={props.placeholder+"!!"}'));
  report.patch=await refresh(3);
  await c.call('Input.insertText',{text:'Z'});
  await wait(400);
  report.continued=await state();
  fs.writeFileSync(file,original);
  report.caret=await refresh(4);
  await c.call('Input.insertText',{text:'!'});
  await wait(350);
  report.final=await state();
  console.log(report.before,report.rapid,report.patch,report.continued);
  if(!report.overlap||report.replayError||report.record.post.field.range.join()!=='6,6'||
    !report.rapid.state.every(r=>r[4]==='Updated dependency!')||report.rapid.run.live||!report.patch.run.live||
    !report.patch.state.every((r,i)=>r[4]==='Updated dependency!!'&&r[0]===`draft${i}`)||
    !report.patch.state[3][1]||report.continued[3][0]!=='drZt3'||
    !report.caret.state[3][1]||report.caret.state[3].slice(2,4).join()!=='3,3'||report.final[3][0]!=='drZ!t3')throw Error('Refresh regression');
}finally{
  fs.writeFileSync(out+'/refresh.json',JSON.stringify(report,null,2));
  await c.close();s.close();await hot.close();
}
