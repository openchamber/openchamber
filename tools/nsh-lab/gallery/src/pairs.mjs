import fs from 'node:fs';
import {setTimeout as wait} from 'node:timers/promises';
import {serve} from './server.mjs';
import {catalog} from './catalog.mjs';
import {install} from './actions.mjs';
export class Mismatch extends Error {}
async function assertState(c,expected,label){
  if(!expected||!Object.keys(expected).length)throw Error('Missing expected state');
  const facts=await c.evaluate('window.record.snapshot()');
  for(const [id,values] of Object.entries(expected))for(const [key,value] of Object.entries(values)){
    if(JSON.stringify(facts[id]?.[key])!==JSON.stringify(value))throw new Mismatch(`${label} ${id}.${key} expected ${JSON.stringify(value)}, got ${JSON.stringify(facts)}`);
  }
  return facts;
}
async function act(c,steps){
  for(const step of steps){
    const el=`window.record.lookup(${JSON.stringify(step.id)})`;
    if(step.type==='click'){
      const point=await c.evaluate(`(()=>{const r=${el}.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);
      for(const type of ['mouseMoved','mousePressed','mouseReleased'])await c.call('Input.dispatchMouseEvent',{type,...point,button:'left',clickCount:1});
      await wait(330);
    }else if(step.type==='focus')await c.evaluate(`${el}.focus()`);
    else if(step.type==='text'){
      if(!await c.evaluate(`document.activeElement===${el}`))throw new Mismatch(`Lost focus: ${step.id}`);
      await c.call('Input.insertText',{text:step.text});
    }else if(step.type==='range')await c.evaluate(`${el}.setSelectionRange(...${JSON.stringify(step.range)})`);
    else if(step.type==='key'){
      const {key,code,vk,modifiers}=step;
      for(const type of ['rawKeyDown','keyUp'])await c.call('Input.dispatchKeyEvent',{type,key,code,windowsVirtualKeyCode:vk,modifiers});
    }else throw Error('Unknown action');
    await wait(60);
  }
  await wait(300);
}
export async function pairs({c,out,report,regression,covered,inputs,pixels,bundle,exercise=false}){
  for(const input of inputs){
    const key=`${input.id}-${input.theme}`;
    if(!/^[\w-]+$/.test(key))throw Error('Bad state id');
    const row={key};report.cases.push(row);
    fs.writeFileSync(`${out}/${key}.json`,JSON.stringify(input,null,2));
    const s=await serve(0,input,null,bundle);
    let recording=input.steps;
    try{
      for(const side of ['nsh','react']){
        await c.call('Page.navigate',{url:`${s.url}/${side}`});
        const ready=await c.evaluate(`(async()=>{for(let i=0;i<250;i++){if(document.querySelector('[data-testid=gallery-root]'))return true;await new Promise(requestAnimationFrame)}return false})()`);
        if(!ready)throw new Mismatch(`${side} missing ${key}`);
        await wait(input.open?1500:380);
        await c.evaluate(`window.record=(${install.toString()})(document,${JSON.stringify(input.targets)});true`);
        row[side+'Start']=await assertState(c,input.expect,`${key} ${side}`);
        const view=await c.evaluate(`(()=>{
          const root=document.querySelector('[data-testid=gallery-root]');
          const facts={text:document.body.innerText.trim(),controls:[...document.querySelectorAll('[role],input,textarea,button')].filter(x=>x.getBoundingClientRect().width>0).map(x=>{
            const r=x.getBoundingClientRect();
            return [x.getAttribute('role')||x.localName,x.getAttribute('aria-label'),x.getAttribute('aria-disabled'),x.value,x.getAttribute('aria-expanded'),...[r.x,r.y,r.width,r.height].map(Math.round)];
          })};
          return facts;
        })()`);
        row[side]=view;
        const file=`${out}/${key}-${side}.png`;
        await c.screenshot(file,input.open?undefined:{x:0,y:0,width:400,height:100,scale:1});
        if(side==='nsh')regression?.(key,view,file);
        if(recording||(regression||exercise)&&input.exercise){
          await act(c,recording??input.exercise);
          row[side+'Result']=await assertState(c,input.post??input.result,`${key} ${side}`);
          if(!recording){
            recording=await c.evaluate('window.record.events');
            if(!recording.length)throw new Mismatch('No actions captured');
            fs.writeFileSync(`${out}/${key}-recording.json`,JSON.stringify({...input,steps:recording,post:input.result},null,2));
            await c.call('Page.navigate',{url:`${s.url}/${side}`});
            await c.evaluate(`(async()=>{for(let i=0;i<250&&!document.querySelector('[data-testid=gallery-root]');i++)await new Promise(requestAnimationFrame)})()`);
            await wait(380);
            await c.evaluate(`window.record=(${install.toString()})(document,${JSON.stringify(input.targets)});true`);
            await act(c,recording);
            row.replayed=await assertState(c,input.result,`${key} replay`);
          }
          await c.screenshot(`${out}/${key}-${side}-after.png`,{x:0,y:0,width:400,height:100,scale:1});
        }
      }
      row.reference={sameText:row.nsh.text===row.react.text,sameControls:JSON.stringify(row.nsh.controls)===JSON.stringify(row.react.controls),pixels:pixels?.(`${out}/${key}-nsh.png`,`${out}/${key}-react.png`)};
      console.log(key,row.reference);
    }finally{s.close()}
  }
  if(covered)for(const f of catalog){
    if(f.states.length&&f.states.every(s=>s.expect&&inputs.some(i=>i.id===s.id)))covered.add(`packages/nsh/src/ui/${f.source}.tsx`);
  }
}
