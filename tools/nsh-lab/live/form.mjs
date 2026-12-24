import {setTimeout as delay} from 'node:timers/promises'
import assert from 'node:assert/strict'
import {until} from './browser.mjs'
import {forms,fixture} from './site.mjs'

const input='[data-testid="composer-live-form-q1"] textarea[aria-label="Your answer"]'
const choice='[data-testid="composer-live-form-q0-option-0"]'
const next='[data-testid="composer-live-form-step-1"]'
const other='[data-testid="composer-live-form-q1-other"]'
const selected = sel => `document.querySelector('${sel}')?.getAttribute('aria-pressed')==='true'`
const realm=`[...document.querySelectorAll("iframe")].map(f=>f.contentWindow).find(w=>w.__nsh_browser_realm)`
const draw='new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok(true))))'
const textarea=`document.querySelector('${input}')`

export async function openForm(p,web,i,session,warmDraft,phases={}) {
  const start=performance.now()
  session ??= await fixture(i)
  const pending=await until(async()=> (await forms(session.id))[0], 'pending form')
  phases.pending=performance.now()-start
  const navigate=performance.now()
  if(warmDraft)await p.eval(`(()=>{history.replaceState(history.state,'',${JSON.stringify('/?session='+session.id)});window.__ocCheckpoint=${JSON.stringify(warmDraft)};window.dispatchEvent(new PopStateEvent('popstate',{state:history.state}));window.__ocRelease();delete window.__ocRelease})()`)
  else await p.navigate(`${web.origin}/?session=${session.id}`)
  phases.navigate=performance.now()-navigate
  const loading=performance.now()
  await p.wait(`document.body.innerText.includes("fixture:question ${session.title}") && document.querySelector('[data-testid="composer-live-form-toggle"]')!==null`,web.probe||warmDraft?15000:90000)
  await p.eval(draw)
  phases.form=performance.now()-loading
  return {session,formId:pending.id}
}

export async function fill(p,i) {
  const value=`version ${i}: café 🧭\nRetry with a longer interval`
  if(!await p.eval(`!!document.querySelector('${choice}')`)) await p.click('[data-testid="composer-live-form-step-0"]')
  await p.wait(`!!document.querySelector('${choice}')`)
  if (!await p.eval(selected(choice))) {
    await until(async()=>{
      if (await p.eval(selected(choice))) return true
      await p.click(choice)
      for (let waited=0; waited<2000; waited+=200) {
        await delay(200)
        if (await p.eval(selected(choice))) return true
      }
      return false
    },'select the first option',10000)
  }
  await until(async()=>{
    if(await p.eval(`!!document.querySelector('${other}')`))return true
    await p.click(next)
    await delay(200)
    return false
  },'show second step',15000)
  await until(async()=>{
    if(await p.eval(`!!${textarea}`))return true
    if (!await p.eval(selected(other))) await p.click(other)
    await delay(200)
    return false
  },'show custom input',15000)
  await p.click(input)
  await p.wait(`document.activeElement===${textarea}`)
  await p.eval(`${textarea}.select()`)
  await p('Input.insertText',{text:value})
  await p.wait(`${textarea}?.value===${JSON.stringify(value)}`)
  await delay(250)
  await p.wait(`document.activeElement===${textarea}`)
  await select(p)
  return value
}
export async function select(p) {
  await p.click(input)
  await p.wait(`document.activeElement===${textarea}`)
  await p.eval(`(()=>{
    const el=${textarea},w=${realm},t=window.__ocThaw
    if(t&&(t.probe!==window.__probe||t.w!==w||t.doc!==w.document||t.root!==document||t.logical&&!t.logical(el)))
      throw Error('Cannot select a different restored field')
    el.setSelectionRange(3,12,'backward')
    const probe=t?.probe??(window.__probe={})
    Object.assign(probe,{el,realm:w,blur:0})
    t?.remember(el)
    if(!t)el.addEventListener("blur",()=>probe.blur++)
  })()`)
  await p.eval(draw)
}

const stateCode=`(()=>{
    const el=${textarea}, probe=window.__probe
    return {
      session:new URL(location.href).searchParams.get("session"),
      timeOrigin:performance.timeOrigin,
      visible:document.visibilityState,
      sameRealm:!!probe && probe.realm===${realm},
      sameInput:!!probe && probe.el===el,
      focused:!!el && document.activeElement===el && document.hasFocus(),
      blur:probe?.blur,
      custom:${selected(other)},
      value:el?.value,
      selection:[el?.selectionStart,el?.selectionEnd,el?.selectionDirection]
    }
  })()`
export async function state(p) {return p.eval(stateCode)}
export async function checkpoint(v) {
  const saved=await v.p.eval(`(${realm}).__ocReadDraft(${JSON.stringify(v.session.id)},${JSON.stringify(v.formId)})`)
  assert(saved && saved.sessionID===v.session.id && saved.formID===v.formId,'Form is not checkpointable')
  const current=await state(v.p)
  assert.equal(current.session,v.session.id)
  if(current.value!==undefined){
    assert.equal(saved.draft.step,1)
    assert.equal(saved.draft.values.q1?.text,current.value,'Draft not synchronized for q1')
  }else assert.equal(saved.draft.step,0,'Cannot verify active field')
  return {saved,current}
}
// Limit only read-only waits. A timed out write cannot be assumed unapplied.
export async function coldRead(p,expression,ms=4000){
  const until=performance.now()+ms
  let timer
  try{
    const result=await Promise.race([p.eval(expression),new Promise((_,reject)=>{
      timer=setTimeout(()=>reject(Error('Cold field check timed out')),ms)
    })])
    assert(performance.now()<until,'Cold field deadline exceeded')
    return result
  }finally{clearTimeout(timer)}
}
// Runs in the restored page, before focusing the field. The original probe
// stays anchored to the first node so replacement and blur remain observable.
function bindCold(t,saved,target,passive){
  const {root,w,doc,probe,el}=t
  const panel=JSON.stringify(['composer-live-form',saved.sessionID,saved.formID,'q1',saved.draft.fieldsSignature])
  const draft=JSON.stringify(saved)
  const lifetime=new AbortController()
  const options={capture:true,signal:lifetime.signal}
  let pending=false
  let focusing=true
  t.mounts=0
  t.changes=0
  t.logical=(node,opaque=true)=>{
    const dialog=node?.closest('[data-testid="composer-live-form"][role="dialog"]')
    if(w.__ocPanels?.size!==1||JSON.stringify([...w.__ocPanels][0]())!==panel||
      !dialog?.isConnected||!node?.isConnected||node.ownerDocument!==root||
      node.tagName!=='TEXTAREA'||!['textbox',null].includes(node.getAttribute('role'))||
      node.getAttribute('aria-label')!=='Your answer'||node.disabled||node.readOnly||
      !node.checkVisibility({visibilityProperty:true,opacityProperty:opaque})||!node.getClientRects().length)return false
    let parent=root
    for(const id of ['composer-live-form','composer-live-form-surface','composer-live-form-q1','composer-live-form-q1-text']){
      const matches=root.querySelectorAll('[data-testid="'+id+'"]')
      if(matches.length!==1||!parent.contains(matches[0])||(id==='composer-live-form'&&matches[0]!==dialog))return false
      parent=matches[0]
    }
    // Pinned NSH wires listeners before assigning the field to its view.
    return parent._field===node&&parent===node.parentElement&&parent.querySelectorAll('textarea').length===1&&
      node.closest('[role="dialog"]')===dialog&&root.querySelectorAll('[data-testid="composer-live-form-q1"] textarea').length===1
  }
  const attempt=t.attempt
  let settle,timeout,deadline,anchor=el,epoch=0
  const stop=()=>{
    lifetime.abort()
    pending=false
    clearTimeout(timeout)
    settle?.()
  }
  t.disarm=stop
  if(passive){
    stop()
    t.intent=true
    t.selection=null
    return
  }
  const valid=(node,opaque=true)=>!lifetime.signal.aborted&&window.__ocThaw===t&&t.attempt===attempt&&window.__probe===probe&&
    document===root&&document.hasFocus()&&document.visibilityState==='visible'&&document.activeElement===node&&
    [...root.querySelectorAll('iframe')].map(f=>f.contentWindow).find(x=>x.__nsh_browser_realm)===w&&
    w.document===doc&&probe.realm===w&&new URL(location.href).searchParams.get('session')===saved.sessionID&&
    t.logical(node,opaque)&&node.value===saved.draft.values.q1.text&&
    JSON.stringify(w.__ocReadDraft(saved.sessionID,saved.formID))===draft
  const sync=(node,initial=false,deadline=Infinity)=>{
    if(!valid(node)){stop();return false}
    const range=t.range(node)
    if(range.some((x,i)=>x!==target[i])){
      if(!initial&&(range[0]!==node.value.length||range[1]!==node.value.length||range[2]!=='forward')){
        stop()
        return false
      }
      if(performance.now()>=deadline||lifetime.signal.aborted||window.__ocThaw!==t||t.attempt!==attempt)return false
      node.setSelectionRange(...target)
      t.changes++
    }
    return true
  }
  for(const name of ['keydown','keyup','mousedown','pointerdown','pointerup','touchstart','beforeinput','input','compositionstart','paste','cut','drop','contextmenu','wheel','visibilitychange'])
    window.addEventListener(name,stop,options)
  // The first field can itself be a freshly mounted, transparent dialog.
  // Every replacement shares the pending deadline. Only the latest, fully
  // visible field can publish a binding, including after a reentrant setter.
  const bind=node=>{
    const ticket=++epoch
    const original=t.range(node)
    anchor=node
    if(!settle){
      deadline=performance.now()+2500
      timeout=setTimeout(stop,2500)
      t.ready=new Promise(resolve=>{settle=resolve})
    }
    const shown=()=>{
      if(ticket!==epoch)return
      if(performance.now()>=deadline||!valid(node,false))return stop()
      if(!node.checkVisibility({opacityProperty:true}))return requestAnimationFrame(shown)
      const initial=node===el&&ticket===1&&t.range(node).every((x,i)=>x===original[i])
      if(!sync(node,initial,deadline))return stop()
      if(ticket!==epoch)return
      if(pending||performance.now()>=deadline||!valid(node)||t.range(node).some((x,i)=>x!==target[i]))return stop()
      if(!t.intent){t.remember(node);t.bound=true}
      else t.el=node
      clearTimeout(timeout)
      settle()
      settle=null
      t.ready=null
    }
    shown()
  }
  window.addEventListener('blur',event=>{
    if(focusing&&event.relatedTarget===el)return
    if(event.target!==anchor||event.relatedTarget||pending)return stop()
    pending=true
    probe.blur++
    // Removal and the replacement's own focus must be one DOM update.
    queueMicrotask(()=>{if(pending)stop()})
  },options)
  window.addEventListener('focus',event=>{
    const node=event.target
    if(node===anchor&&!pending)return
    if(!pending||anchor.isConnected||node===anchor||!valid(node,false))return stop()
    pending=false
    t.mounts++
    bind(node)
  },options)
  root.addEventListener('selectionchange',event=>{
    if(!settle&&!pending&&event.target===t.el)sync(t.el)
  },options)
  el.focus({preventScroll:true})
  focusing=false
  if(!epoch)bind(el)
  if(lifetime.signal.aborted)throw Error('Cannot verify restored field')
}
export async function restore(v,expected,activate,attempt,passive=false) {
  const guardId=crypto.randomUUID()
  let complete=false
  try{
    if(attempt&&!activate&&!passive){
      await coldRead(v.p,`(()=>{
        const ctrl=new AbortController()
        const w=${realm}
        const start=window.__ocStarting={id:${JSON.stringify(attempt)},root:document,w,doc:w?.document,stop:()=>ctrl.abort(),acted:false}
        for(const type of ['keydown','keyup','pointerdown','pointerup','mousedown','touchstart','beforeinput','input','paste','cut','drop','compositionstart','contextmenu','wheel']){
          window.addEventListener(type,event=>{
            start.acted=true
            if(type==='input'&&event.isTrusted&&event.target===${textarea})start.value=event.target.value
          },{capture:true,signal:ctrl.signal})
        }
      })()`)
    }
    const result=await restoreChecked(v,expected,guardId,activate,attempt,passive)
    complete=true
    return result
  }finally{
    if(!complete&&expected.current.focused&&(!attempt||activate)){
      await v.p.eval(`window.__ocRangeGuard?.id===${JSON.stringify(guardId)}&&window.__ocRangeGuard.end()`).catch(()=>{})
    }
  }
}
async function restoreChecked(v,expected,guardId,activate,attempt,passive) {
  const {current,saved}=expected
  if(current.value!==undefined) {
    const cold=!activate&&!!attempt&&current.focused
    if(!activate&&!cold)await v.p.wait(`${textarea}?.value===${JSON.stringify(current.value)}`,8000)
    if(current.focused){
      if(!activate&&!cold){
        await v.p.eval(`${textarea}.focus({preventScroll:true})`)
        await v.p.wait(`document.activeElement===${textarea}`)
        await v.p.eval(draw)
        await v.p.wait(`${textarea}?.value===${JSON.stringify(current.value)}`)
      }
      const install=`(()=>{
        const thaw=${!!activate}
        if(${passive}&&window.__ocThaw)throw Error('Unexpected field witness')
        const el=${textarea}, target=${JSON.stringify(current.selection)}
        window.__ocRangeGuard?.end()
        const w=${realm},doc=w?.document,root=document
        const early=${cold}&&window.__ocStarting
        if(${cold}&&(!early||early.id!==${JSON.stringify(attempt)}||early.w!==w||early.doc!==doc||early.root!==root||(!${passive}&&early.acted)))throw Error('Cold restore interrupted')
        if(!el||!doc||(!thaw&&!${cold}&&document.activeElement!==el)||el.value!==(early?.value??${JSON.stringify(current.value)}))throw Error('Restore target changed')
        // Keep the original probe and the blur from disabling focus emulation.
        const probe=thaw?window.__probe:(window.__probe={el,realm:w,blur:0,repairs:[]})
        const blur=probe?.blur,anchor=probe?.el
        if(thaw&&(!probe||probe.realm!==w||${!!current.sameInput}&&anchor!==el))throw Error('Frozen target changed')
        const repairs=thaw?[]:probe.repairs
        const attempt=${JSON.stringify(attempt??null)}
        if(attempt){
          window.__ocThaw?.stop()
          const token=window.__ocThaw={attempt,el,w,doc,probe,root,intent:false,seq:0}
          if(early){token.value=early.value;early.stop();delete window.__ocStarting}
          // Observe only this live field; never write or replay a keystroke.
          const watch=new AbortController()
          token.stop=()=>{token.disarm?.();watch.abort()}
          token.range=node=>[node.selectionStart,node.selectionEnd,node.selectionDirection]
          token.remember=node=>{
            token.intent=true
            token.el=node
            token.selection=token.range(node)
            token.seq++
          }
          for(const type of ['keydown','keyup','pointerdown','pointerup','beforeinput','input','compositionstart','paste','cut','drop']){
            window.addEventListener(type,event=>{
              if(event.isTrusted&&event.target===${textarea}){
                const node=event.target
                token.seq++
                token.offer=null
                if(type==='input'){
                  token.value=node.value
                  token.remember(node)
                }else if(type==='keyup'||type==='pointerup'){
                  if(token.down===node&&token.seq===token.started+1)token.remember(node)
                }else{
                  token.intent=true
                  token.selection=null
                  token.down=node
                  token.started=token.seq
                }
              }
            },{capture:true,signal:watch.signal})
          }
          ${cold?`return (${bindCold})(token,${JSON.stringify(saved)},target,${passive})` : ''}
        }
        const guard=new AbortController()
        const id=${JSON.stringify(guardId)}
        const end=()=>{
          clearTimeout(timer)
          guard.abort()
          if(window.__ocRangeGuard?.id===id)delete window.__ocRangeGuard
        }
        // A disconnected driver cannot run its finally block in the page.
        let timer=setTimeout(end,60000)
        const record=window.__ocRangeGuard={id,end}
        const options={capture:true,signal:guard.signal}
        // A late input sync can move the caret after the restored frame. Yield
        // before the first interaction, even if it leaves the value unchanged.
        for(const name of ['keydown','pointerdown','beforeinput','input','compositionstart','paste','cut','drop','contextmenu'])
          window.addEventListener(name,end,options)
        el.addEventListener('blur',()=>{if(!thaw)probe.blur++;end()},options)
        const start=performance.now()
        const valid=()=>!guard.signal.aborted&&window.__ocRangeGuard===record&&window.__probe===probe&&
          root===document&&w===${realm}&&w.document===doc&&probe.realm===w&&
          el.isConnected&&el===${textarea}&&probe.el===anchor&&document.activeElement===el&&
          document.hasFocus()&&document.visibilityState==='visible'&&probe.blur===blur&&
          new URL(location.href).searchParams.get('session')===${JSON.stringify(v.session.id)}&&
          el.value===${JSON.stringify(current.value)}
        const selection=()=>[el.selectionStart,el.selectionEnd,el.selectionDirection]
        const repair=()=>{
          if(!valid())return end()
          const range=selection()
          if(range.some((x,i)=>x!==target[i])){
            if(repairs.length>=8)return end()
            repairs.push({range,ms:performance.now()-start})
            el.setSelectionRange(...target)
          }
        }
        // Thaw only arms repairs after the draft and focus are verified.
        let armed=!thaw
        el.addEventListener('selectionchange',()=>{if(armed)repair()},options)
        // A busy renderer can deliver selectionchange after the CDP read.
        // Keep the guard through validation, then start the late-sync window.
        record.repair=()=>{armed=true;repair()}
        record.finish=()=>{
          if(!valid()||selection().some((x,i)=>x!==target[i])){
            end()
            return false
          }
          clearTimeout(timer)
          armed=true
          if(thaw&&attempt&&window.__ocThaw?.attempt===attempt){
            window.__ocThaw.stop()
            delete window.__ocThaw
          }
          timer=setTimeout(end,5000)
          delete record.repair
          delete record.finish
          return true
        }
        if(!thaw){
          if(!valid()){end();throw Error('Invalid restore target')}
          el.setSelectionRange(...target)
        }
      })()`
      await v.p.eval(install)
      if(passive)return
    }
  }
  if(activate)await activate()
  if(!activate&&attempt&&current.focused){
    await coldRead(v.p,draw)
    const proof=await recoverThaw(v,{cold:true,attempt,frozen:expected,realmRevision:v.realmRevision},{verifyOnly:true,initial:true})
    return proof.current
  }
  await v.p.eval(draw)
  let actual=await checkpoint(v)
  if(activate){
    assert.deepEqual(actual.saved,saved)
    assert.equal(actual.current.focused,current.focused)
    if(!current.focused)assert.deepEqual(actual.current.selection,current.selection)
  }
  if(current.focused&&actual.current.selection.some((x,i)=>x!==current.selection[i])){
    assert.deepEqual(actual.saved.draft,saved.draft)
    assert(actual.current.focused)
    await v.p.eval(`(window.__ocRangeGuard?.id===${JSON.stringify(guardId)}&&window.__ocRangeGuard.repair(),${draw})`)
    actual=await checkpoint(v)
  }
  assert.deepEqual(actual.saved.draft,saved.draft)
  if(current.focused) {
    assert(actual.current.focused)
    assert.deepEqual(actual.current.selection,current.selection)
    if(activate){
      assert.deepEqual(actual.saved,saved)
      assert.equal(actual.current.sameInput,current.sameInput)
      assert(actual.current.sameRealm)
    }else assert(actual.current.sameRealm&&actual.current.sameInput&&actual.current.blur===0)
    assert(await v.p.eval(`window.__ocRangeGuard?.id===${JSON.stringify(guardId)}&&window.__ocRangeGuard.finish()`),'Restore changed before commit')
  }
  return actual.current
}
export async function cleanColdFailure(p,failed){
  const start=`window.__ocStarting`
  const check=`(()=>{
    const s=${start},w=${realm}
    if(!s||s.acted||s.id!==${JSON.stringify(failed.attempt)}||s.root!==document||!w||s.w!==w||s.doc!==w.document||
      window.__ocThaw||new URL(location.href).searchParams.get('session')!==${JSON.stringify(failed.frozen.saved.sessionID)})return null
    return w.__ocReadDraft(${JSON.stringify(failed.frozen.saved.sessionID)},${JSON.stringify(failed.frozen.saved.formID)})
  })()`
  assert.deepEqual(await coldRead(p,check),failed.frozen.saved)
  await p('Page.setWebLifecycleState',{state:'frozen'})
  try{
    assert.deepEqual(await coldRead(p,check),failed.frozen.saved)
    return true
  }catch(error){
    await p('Page.setWebLifecycleState',{state:'active'})
    throw error
  }
}
export async function recoverThaw(v,failed,{offer=false,home,verifyOnly=false,initial=false}={}){
  const {attempt,frozen}=failed
  const inspect=`(()=>{
    const t=window.__ocThaw,el=${textarea},w=${realm}
    if(!t||t.root!==document||t.attempt!==${JSON.stringify(attempt)}||!el||!el.isConnected||el.ownerDocument!==document||!w||w!==t.w||w.document!==t.doc||
      w.__ocLive?.revision!==${JSON.stringify(failed.realmRevision)}||
      t.probe!==window.__probe||!document.hasFocus()||document.activeElement!==el||
      document.visibilityState!=='visible'||window.__ocRangeGuard||
      new URL(location.href).searchParams.get('session')!==${JSON.stringify(v.session.id)})return null
    if(t.logical&&!t.logical(el)||el.value!==(t.value??${JSON.stringify(frozen.current.value)}))return null
    const selection=t.range(el)
    const exact=t.el===el&&(!t.intent||!!t.selection&&t.selection.every((x,i)=>x===selection[i]))
    return {intent:t.intent,value:el.value,selection,seq:t.seq,exact}
  })()`
  if(verifyOnly&&failed.cold){
    const read=`(async()=>{
      await window.__ocThaw?.ready
      if(${initial}&&!window.__ocThaw?.bound)return null
      const observed=${inspect}
      if(!observed?.exact||!observed.intent)return null
      const t=window.__ocThaw
      return {observed,current:${stateCode},saved:t.w.__ocReadDraft(${JSON.stringify(v.session.id)},${JSON.stringify(v.formId)}),changes:t.changes,mounts:t.mounts}
    })()`
    const snapshot=await coldRead(v.p,read)
    assert(snapshot,'Cold field or selection changed')
    const allowed=structuredClone(frozen.saved)
    allowed.draft.values.q1.text=snapshot.observed.value
    assert.deepEqual(snapshot.saved,allowed)
    const matches=`JSON.stringify(${inspect})===${JSON.stringify(JSON.stringify(snapshot.observed))}`
    return {matches,cold:true,seq:snapshot.observed.seq,current:snapshot.current,changes:snapshot.changes,mounts:snapshot.mounts}
  }
  const observed=await v.p.eval(inspect)
  assert(observed,'No verifiable live thaw target')
  const live=await checkpoint(v)
  assert(live.current.focused&&live.current.sameRealm)
  assert.equal(live.current.value,observed.value)
  assert.deepEqual(live.current.selection,observed.selection)
  const allowed=structuredClone(frozen.saved)
  if(observed.intent)allowed.draft.values.q1.text=observed.value
  assert.deepEqual(live.saved,allowed)
  const expected=JSON.stringify(JSON.stringify(observed))
  if(offer){
    if(observed.exact)return null
    return v.p.eval(`(()=>{
      const now=${inspect},t=window.__ocThaw,el=${textarea}
      if(!now||JSON.stringify(now)!==${expected})return null
      if(t.offer?.el!==el||t.offer.snapshot!==${expected})
        t.offer={el,snapshot:${expected},id:${JSON.stringify(crypto.randomUUID())}}
      return t.offer.id
    })()`)
  }
  if(verifyOnly){
    assert(observed.exact&&observed.intent)
    const matches=`JSON.stringify(${inspect})===${expected}`
    const changes=await v.p.eval(`(${matches})?(window.__ocThaw.changes??0):null`)
    assert(Number.isSafeInteger(changes))
    return {matches,seq:observed.seq,current:live.current,changes}
  }
  assert(home?!observed.exact:observed.exact,'Live field changed. Confirm Home on the current field.')
  if(!observed.intent&&!home){
    const end=observed.value.length
    assert([frozen.current.selection,[end,end,'forward']].some(s=>s.every((x,i)=>x===observed.selection[i])))
  }
  const selection=home?[0,0,'forward']:observed.intent?observed.selection:frozen.current.selection
  const write=!!home||selection.some((x,i)=>x!==observed.selection[i])
  if(write){
    // A lost CDP reply may mean the write already happened. Never retry it.
    failed.spent=true
    const result=await v.p.eval(`(()=>{
      const now=${inspect},t=window.__ocThaw,el=${textarea}
      if(!now||JSON.stringify(now)!==${expected})return false
      if(${!!home}&&(t.offer?.el!==el||t.offer.id!==${JSON.stringify(home??null)}||t.offer.snapshot!==${expected}))return false
      t.offer=null
      el.setSelectionRange(...${JSON.stringify(selection)})
      t.remember(el)
      return true
    })()`)
    if(result===false)failed.spent=false
    assert(result===true,'Thaw action no longer matches this field')
  }
  await v.p.eval(draw)
  const final=await checkpoint(v)
  assert.deepEqual(final.saved,live.saved)
  assert.deepEqual(final.current,{...live.current,selection})
  const expectedSelection={...observed,selection}
  if(write)Object.assign(expectedSelection,{seq:observed.seq+1,intent:true,exact:true})
  const wanted=JSON.stringify(expectedSelection)
  failed.spent=true
  assert(await v.p.eval(`(()=>{
    if(JSON.stringify(${inspect})!==${JSON.stringify(wanted)})return false
    window.__ocThaw.remember(${textarea})
    window.__ocThaw.offer=null
    return true
  })()`),'Thaw recovery changed during verification')
}
export function verify(snapshot,session,value){
  assert.equal(snapshot.session,session.id)
  assert.equal(snapshot.value,value)
  assert.equal(snapshot.visible,'visible')
  assert(snapshot.sameRealm && snapshot.sameInput && snapshot.focused && snapshot.custom,JSON.stringify(snapshot))
  assert.equal(snapshot.blur,0)
  assert.deepEqual(snapshot.selection,[3,12,'backward'])
}
const live=`(${realm}).__ocLive`
export async function hot(p,revision,code,afterApply,proof) {
  const errors=p.state.errors.length
  try {
    const apply=`${live}.apply(${revision},${JSON.stringify(code)})`
    const checked=proof?`(${proof.matches})?${apply}:"changed-before-apply"`:apply
    const accepted=await p.eval(proof?.cold?`(async()=>{await window.__ocThaw?.ready;return ${checked}})()`:checked)
    if(accepted==='changed-before-apply')return false
    assert.equal(accepted,revision+1)
    await afterApply?.()
    await p.eval(draw)
    assert.equal(await p.eval(`${live}.revision`),accepted)
    if (p.state.errors.length!==errors)throw Error(p.state.errors.at(-1))
    return true
  }catch(cause){
    try{
      const restored=await p.eval(`${live}.rollback(${revision})`)
      assert.equal(restored,revision)
      await p.eval(draw)
    }catch(recovery){
      const error=new AggregateError([cause,recovery],'Revision unknown after a failed edit. Dispose this version.')
      error.quarantine=true
      throw error
    }
    throw cause
  }
}
export async function marker(p,text) {
  return p.wait(`(()=>{
    const walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT)
    let n
    while(n=walker.nextNode()){
      if(!n.data.includes(${JSON.stringify(text)}))continue
      const el=n.parentElement,r=el.getBoundingClientRect(),s=getComputedStyle(el)
      if(!r.width||!r.height||r.top<0||r.bottom>innerHeight||s.visibility!=="visible"||!el.checkVisibility({opacityProperty:true}))continue
      return {text:n.data,color:s.color,weight:s.fontWeight,x:r.x,y:r.y,w:r.width,h:r.height}
    }
  })()`,3000)
}
export async function finish(p,session,formId) {
  assert.equal((await forms(session.id))[0]?.id,formId)
  await p.click('[data-testid="composer-live-form-step-0"]')
  await p.wait(selected(choice),5000)
  assert.deepEqual(p.state.errors,[])
}
