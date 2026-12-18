// Audit the normal full-frame run. Emit source identities and counters only.
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {chrome} from './chrome.mjs';
import {serve,scene} from './server.mjs';
const sha=file=>createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const sources=['permission-dock','form-dock'].map(name=>{
  const file=`packages/nsh/src/ui/${name}.states.ts`;
  const digest=sha('work/'+file);
  if(sha('base-ad80162f/'+file)!==digest)throw Error(`Unsealed scene source: ${file}`);
  return {file,sha256:digest};
});
const report={schema:1,source:'ad80162f4a9542c5c01107b6ef5556d1a036c0e0',sources,
  api:'In-memory fixture; no upstream',backend:sha('src/fixture.mjs'),server:sha('src/server.mjs'),
  web:sha('logs/web-files.sha256'),profile:'New temporary Chrome profile',checks:[]};
const c=await chrome();
try{
  await c.call('Emulation.setDeviceMetricsOverride',{width:1440,height:900,mobile:false,deviceScaleFactor:1});
  await c.call('Page.addScriptToEvaluateOnNewDocument',{source:`if(location.pathname==='/full'){
    const empty=localStorage.length===0&&sessionStorage.length===0&&!document.cookie;
    window.__galleryEmpty=indexedDB.databases().then(dbs=>empty&&dbs.length===0);
  }`});
  const cases=['permission-dock-single','permission-dock-several','dock-open','dock-queued'].map(id=>[id,id,[]]);
  cases.push(['permission-dock-several','permission-edit',['Request 2: edit']],['dock-open','form-note',['Blue','Next']]);
  for(const theme of ['light','dark'])for(const [id,variant,actions] of cases){
    const state=scene(id,theme),audit={session:0,requests:0};
    const app=await serve(0,state,null,undefined,audit);
    try{
      await c.call('Emulation.setEmulatedMedia',{features:[{name:'prefers-color-scheme',value:theme}]});
      await c.call('Page.navigate',{url:`${app.url}/full?session=${encodeURIComponent(state.sessionId)}`});
      const result=await c.evaluate(`(async()=>{
        const empty=await window.__galleryEmpty;
        for(let i=0;i<450;i++){
          await new Promise(requestAnimationFrame);
          const panel=document.querySelector('[role=dialog] [data-testid$="-surface"]');
          if(!panel||!panel.checkVisibility({opacityProperty:true}))continue;
          await document.fonts.ready;
          await new Promise(r=>setTimeout(r,350));
          const r=panel.getBoundingClientRect();
          return {empty,localOnly:performance.getEntriesByType('resource').every(e=>!/^https?:/.test(e.name)||new URL(e.name).origin===location.origin),
            clip:{x:Math.round(r.x),y:Math.round(r.y),width:Math.round(r.width),height:Math.round(r.height),scale:1}};
        }
      })()`);
      const key=`${variant}-${theme}`;
      if(!result?.empty||!result.localOnly||!audit.session||!audit.requests)throw Error(`Unexpected data source: ${key} (${JSON.stringify(audit)}, empty=${result?.empty}, local=${result?.localOnly})`);
      for(const label of actions){
        const point=await c.evaluate(`(()=>{
          const targets=Array.from(document.querySelectorAll('[role=dialog] [role]')).filter(e=>(e.getAttribute('aria-label')||e.innerText.trim())===${JSON.stringify(label)});
          if(targets.length!==1)return null;
          const r=targets[0].getBoundingClientRect();
          return {x:r.x+r.width/2,y:r.y+r.height/2};
        })()`);
        if(!point)throw Error(`Missing target in ${key}`);
        for(const type of ['mousePressed','mouseReleased'])await c.call('Input.dispatchMouseEvent',{type,...point,button:'left',clickCount:1});
        await c.call('Input.dispatchMouseEvent',{type:'mouseMoved',x:1,y:1});
        result.clip=await c.evaluate(`new Promise(resolve=>setTimeout(()=>{
          const r=document.querySelector('[role=dialog] [data-testid$="-surface"]').getBoundingClientRect();
          resolve({x:Math.round(r.x),y:Math.round(r.y),width:Math.round(r.width),height:Math.round(r.height),scale:1});
        },350))`);
      }
      const {data}=await c.call('Page.captureScreenshot',{format:'png',clip:result.clip});
      const rgb=(file,input)=>execFileSync('convert',[file,'-depth','8','rgb:-'],{input});
      const matches=rgb('png:-',Buffer.from(data,'base64')).equals(rgb(`evidence/equal/${key}-app.png`));
      if(!matches)throw Error(`Full crop changed: ${key}`);
      report.checks.push({key,input:id,actions:actions.length,emptyStorage:result.empty,localOnly:result.localOnly,...audit,matches});
    }finally{app.close()}
  }
  fs.writeFileSync('evidence/fixture-sources.json',JSON.stringify(report,null,2));
  console.log(`Verified ${report.checks.length} full-frame inputs; source identities saved without payloads.`);
}finally{await c.close()}
