import assert from 'node:assert/strict'
import {state} from './form.mjs'
export async function typing(p,mode,method){
  const before=await state(p)
  assert(before.sameInput&&before.sameRealm&&before.focused)
  assert.deepEqual(before.selection,[3,12,'backward'])
  assert.equal(await p.eval('!!window.__ocRangeGuard'),mode==='resume')
  await p.eval(`(()=>{
    const selector='[data-testid="composer-live-form-q1"] textarea[aria-label="Your answer"]'
    const ids=new WeakMap(),events=window.inputTrace=[]
    let seq=0,last
    function log(type,el=document.querySelector(selector)){
      if(el&&!ids.has(el))ids.set(el,++seq)
      events.push({type,time:performance.now(),node:ids.get(el),focused:el===document.activeElement&&document.hasFocus(),
        guard:!!window.__ocRangeGuard,value:el?.value,selection:[el?.selectionStart,el?.selectionEnd,el?.selectionDirection]})
    }
    last=document.querySelector(selector)
    log('start')
    for(const name of ['keydown','beforeinput','input','blur','focus','selectionchange','keyup']){
      window.addEventListener(name,e=>{if(e.target.matches?.('textarea'))log(name,e.target)},true)
    }
    new MutationObserver(()=>{
      const el=document.querySelector(selector)
      if(el!==last){log('removed',last);log('replacement',el);last=el}
    }).observe(document.body,{childList:true,subtree:true})
  })()`)
  async function type(key){
    const code='Key'+key.toUpperCase(),windowsVirtualKeyCode=key.toUpperCase().charCodeAt(0)
    if(method==='insert')await p('Input.insertText',{text:key})
    else for(const type of ['keyDown','keyUp']){
      const event={type,key,code,windowsVirtualKeyCode,nativeVirtualKeyCode:windowsVirtualKeyCode}
      if(type==='keyDown')Object.assign(event,{text:key,unmodifiedText:key})
      await p('Input.dispatchKeyEvent',event)
    }
    await p.eval('new Promise(ok=>setTimeout(()=>ok(true),500))')
    return state(p)
  }
  const first=await type('x')
  const next=await type('z')
  const events=await p.eval('window.inputTrace')
  const intended=before.value.slice(0,3)+'x'+before.value.slice(12)
  assert.equal(first.value,intended)
  assert(!events.find(e=>e.type==='beforeinput').guard)
  const offset=next.value.indexOf('z')
  return {mode,method,before,first,next,events,offset,expectedOffset:4,correct:next.value===intended.slice(0,4)+'z'+intended.slice(4)}
}
