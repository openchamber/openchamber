import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {chrome} from './chrome.mjs';
import {serve} from './server.mjs';
const out=process.env.GALLERY_IMPORT_OUT;
const selection=JSON.parse(fs.readFileSync('selection.json'));
const c=await chrome();
const report={base:'ad80162f',key:JSON.parse(fs.readFileSync(out+'/identity.json')).key,scope:'synthetic fixture render only',cases:[]};
const save=()=>fs.writeFileSync(out+'/pairs.json',JSON.stringify(report,null,2));
async function exercise(recipe){
  const target=async(id,wait=false)=>{
    const end=Date.now()+(wait?3000:0);
    do{
      const point=await c.evaluate(`(()=>{
        const a=Array.from(document.querySelectorAll('[data-testid]')).filter(e=>e.dataset.testid===${JSON.stringify(id)}&&e.checkVisibility({opacityProperty:true,visibilityProperty:true})&&e.getBoundingClientRect().width&&e.getBoundingClientRect().height);
        if(a.length>1)return {ambiguous:true};
        if(!a.length)return null;
        a[0].scrollIntoView({block:"nearest"});
        const r=a[0].getBoundingClientRect();
        return {x:r.x+r.width/2,y:r.y+r.height/2};
      })()`);
      if(point?.ambiguous)throw Error(`Ambiguous interaction marker ${id}`);
      if(point)return point;
      if(wait)await new Promise(r=>setTimeout(r,85));
    }while(Date.now()<end);
  };
  const final=recipe.steps.at(-1).waitFor;
  if(await target(final))throw Error('Final marker already visible before action');
  for(const s of recipe.steps){
    if(s.key){
      const vk={Enter:13,Tab:9,Escape:27,Backspace:8,Space:32,ArrowUp:38,ArrowDown:40,ArrowLeft:37,ArrowRight:39}[s.key];
      for(const type of ['rawKeyDown','keyUp'])await c.call('Input.dispatchKeyEvent',{type,key:s.key==='Space'?' ':s.key,code:s.key,windowsVirtualKeyCode:vk});
    }else{
      const id=s.press??s.type??s.hover??s.focus??s.waitFor;
      const p=await target(id,true);
      if(!p)throw Error(`Missing unique interaction marker ${id}`);
      if(s.type||s.focus){
        const focused=await c.evaluate(`(()=>{const e=document.querySelector('[data-testid="${id}"]');const f=e.querySelector('input,textarea')??e;f.focus();return document.activeElement===f})()`);
        if(!focused)throw Error('Focus failed');
        if(s.type)await c.call('Input.insertText',{text:s.text});
      }else if(!s.waitFor){
        for(const type of s.hover?['mouseMoved']:['mouseMoved','mousePressed','mouseReleased'])await c.call('Input.dispatchMouseEvent',{type,...p,button:'left',clickCount:1});
      }
    }
    await new Promise(r=>setTimeout(r,160));
  }
  if(!await target(final))throw Error('Final marker disappeared');
  return final;
}
async function observe(id){
  const start=performance.now();
  while(performance.now()-start<3500){
    await new Promise(r=>setTimeout(r,80));
    const matches=Array.from(document.querySelectorAll('[data-testid]')).filter(el=>[id,id+'-frame'].includes(el.dataset.testid)&&el.checkVisibility({opacityProperty:true,visibilityProperty:true})&&el.getBoundingClientRect().width>0&&el.getBoundingClientRect().height>0);
    const exact=matches.filter(el=>el.dataset.testid===id);
    const list=exact.length?exact:matches;
    if(list.length!==1)continue;
    const el=list[0];
    await document.fonts.ready;
    await new Promise(r=>setTimeout(r,320));
    const r=el.getBoundingClientRect();
    if(!el.isConnected||r.bottom<=0||r.top>=innerHeight||r.right<=0||r.left>=innerWidth||!r.width||!r.height)continue;
    const labels=(el.innerText??'').trim().split(/\n+/).map(v=>v.trim()).filter(Boolean);
    const controls=el.querySelectorAll('button,input,textarea,[role],svg,canvas').length;
    return {target:el.dataset.testid,width:Math.round(r.width),height:Math.round(r.height),controls,labels:labels.filter(l=>l.length<80).slice(0,80)};
  }
  const geometry=Array.from(document.querySelectorAll('[data-testid]')).filter(e=>e.dataset.testid===id||e.dataset.testid===id+'-frame').map(e=>[e.dataset.testid,e.offsetWidth,e.offsetHeight]);
  return {reason:geometry.length?'state has no unique visible content':'missing state marker',geometry};
}
import {differential,effect} from './graphic.mjs';
try{
  await c.call('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,mobile:false,deviceScaleFactor:1});
  for(const g of selection)for(const id of g.ids)for(const theme of ['light','dark']){
    const recipe=Object.hasOwn(g.recipes,id)?g.recipes[id]:null;
    const state=recipe?.from??id;
    const row={unit:g.unit,id,theme,state};
    report.cases.push(row);
    const s=await serve(0,{unit:g.unit,id:state,theme,imported:true});
    try{
      await c.call('Emulation.setEmulatedMedia',{features:[{name:'prefers-color-scheme',value:theme}]});
      for(const side of ['nsh','react']){
        const start=c.events.length;
        const query=new URLSearchParams({unit:g.unit,state,only:state,scheme:theme});
        await c.call('Page.navigate',{url:`${s.url}/${side}?${query}`});
        const result=row[side]=await c.evaluate(`(${observe.toString()})(${JSON.stringify(state)})`);
        if(recipe){
          try{result.target=await exercise(recipe);delete result.reason}
          catch(e){delete result.target;result.reason=e.message}
        }
        if(result.target)await differential(c,result);
        result.errors=c.events.slice(start).filter(v=>/^(?:\[nsh\] )?(Uncaught |TypeError:|Error:|ReferenceError:)/.test(v)).map(v=>v.split('\n')[0].slice(0,180));
        if(!result.target){
          if(process.env.GALLERY_DEBUG)console.log(c.events.slice(start).filter(v=>/TypeError/.test(v)).map(v=>v.slice(0,720)));
          result.markers=await c.evaluate(`Array.from(document.querySelectorAll('[data-testid]')).slice(0,12).map(e=>e.dataset.testid)`);
          result.diagnostics=c.events.slice(start).filter(v=>/error|missing|failed|exception|not found|undefined/i.test(v)).slice(-4).map(v=>v.split('\n')[0].slice(0,180));
        }
        const file=`${out}/${g.unit}--${id}-${theme}-${side}.png`;
        await c.screenshot(file);
        result.image=createHash('sha256').update(fs.readFileSync(file)).digest('hex');
      }
      row.verified=['nsh','react'].every(k=>row[k].target&&!row[k].reason&&!row[k].errors.length&&effect(row[k]));
    }catch(e){row.verified=false;row.reason=e.message.slice(0,130)}
    finally{row.observed=Date.now();s.close();save()}
    console.log(g.unit,id,theme,row.verified?'paired':'unverified',...['nsh','react'].map(k=>row[k]?.errors?.[0]??row[k]?.target??'-'));
  }
}finally{await c.close()}
if(report.cases.some(r=>!r.verified))process.exitCode=1;
