import {Engine,output} from './engine.mjs'
import fs from 'node:fs'
const prepare=Engine.prototype.prepareScreen
function observe(){
  const get=()=>document.querySelector('[data-testid="composer-live-form-q1"] textarea[aria-label="Your answer"]')
  const first=get(),notes=window.__notes=[],nodes=new Map()
  function note(type,extra){
    const e=get()
    if(!nodes.has(e))nodes.set(e,nodes.size)
    if(notes.length<250)notes.push([Math.round(performance.now()),type,nodes.get(e),e?.selectionStart,e?.selectionEnd,e?.selectionDirection,document.activeElement===e,document.hasFocus(),!!window.__ocThaw,extra])
  }
  window.__note=note
  note('start')
  const proto=HTMLTextAreaElement.prototype
  for(const key of ['value','selectionStart','selectionEnd','selectionDirection']){
    const desc=Object.getOwnPropertyDescriptor(proto,key)
    Object.defineProperty(proto,key,{...desc,set(value){
      const before=this.selectionStart
      desc.set.call(this,value)
      if(this===get())note(key,[before,new Error().stack.slice(0,550)])
    }})
  }
  const set=proto.setSelectionRange
  proto.setSelectionRange=function(...args){
    const before=this.selectionStart
    const r=set.apply(this,args)
    if(this===get())note('set',[before,new Error().stack.slice(0,500)])
    return r
  }
  for(const type of ['focus','blur','input','keydown','pointerdown','selectionchange','select','beforeinput','visibilitychange'])
    window.addEventListener(type,e=>note(type,[e.isTrusted,e.target===get(),e.target?.tagName]),true)
  let previous=first
  new MutationObserver(()=>{if(previous!==get()){previous=get();note('remount')}}).observe(document.body,{subtree:true,childList:true})
}
Engine.prototype.prepareScreen=async function(p){
  await prepare.call(this,p)
  const v=[...this.versions.values()].find(v=>v.parked)
  if(!v)return
  const id=v.session.id
  const evaluate=p.eval
  await evaluate(`(${observe})()`)
  const flush=async name=>{
    const data=await evaluate(`(window.__note(${JSON.stringify(name)}),window.__notes)`)
    fs.writeFileSync(`${output}/${id}.trace`,JSON.stringify(data))
  }
  p.eval=async s=>{
    const k=s.includes('timeOrigin:')?'state':s.includes('window.__ocRangeGuard.finish()')?'finish':s.includes('.apply(')?'apply':null
    return evaluate(k?`(window.__note('${k}'),${s})`:s)
  }
  const shot=p.shot
  p.shot=async(...args)=>{
    await flush('prePNG')
    await shot(...args)
    await flush('postPNG')
  }
  const close=p.close
  p.close=async(...args)=>{await flush('close').catch(()=>{});return close(...args)}
}
