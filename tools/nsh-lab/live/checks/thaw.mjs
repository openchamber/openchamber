import "./probe.mjs"
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {Engine,json,output} from './engine.mjs'
import {checkpoint,state,recoverThaw} from './form.mjs'
import {serve} from './control.mjs'
import net from 'node:net'
import {createHmac,randomUUID} from 'node:crypto'
import {createInterface} from 'node:readline'
import {setTimeout as delay} from 'node:timers/promises'
const spec=JSON.parse(fs.readFileSync('sidebar.json'))
const e=new Engine(),results={}
const field=`document.querySelector('[data-testid="composer-live-form-q1"] textarea[aria-label="Your answer"]')`
const collapse=`${field}.setSelectionRange(56,56,'forward')`
const swap=mode=>`(()=>{
  const a=${field},b=a.cloneNode(true),mode=${JSON.stringify(mode)},t=window.__ocThaw
  b.value=a.value
  const key=a.parentElement
  if(mode!=='unwired')key._field=b
  const dialog=a.closest('[role=dialog]')
  if(mode==='role')b.setAttribute('role','combobox')
  if(mode==='value')b.value='z'.repeat(56)
  if(mode==='duplicate')key.append(b.cloneNode(true))
  if(mode==='field')key.dataset.testid='composer-live-form-q7-text'
  if(mode==='form')dialog.dataset.testid='composer-live-form-another'
  if(mode==='hidden')b.style.opacity='0'
  if(mode==='draft'){
    const read=t.w.__ocReadDraft
    t.w.__ocReadDraft=(...args)=>({...read(...args),formID:'other'})
  }
  if(mode==='session')history.replaceState(null,'','/?session=other')
  if(mode==='blur')a.blur()
  if(mode==='focus'){
    const input=document.createElement('input')
    document.body.append(input)
    input.focus()
  }
  if(mode==='blur')return true
  a.replaceWith(b)
  if(mode==='gap')window.dispatchEvent(new KeyboardEvent('keydown',{key:'End'}))
  if(mode==='same')b.setSelectionRange(3,12,'backward')
  else b.setSelectionRange(b.value.length,b.value.length,'forward')
  b.focus()
  return true
})()`
const snap=async p=>({state:await state(p),details:await p.eval(`({guard:!!window.__ocRangeGuard,repairs:window.__probe.repairs,seq:window.__ocThaw?.seq})`)})
try{
  await e.start([spec.path])
  e.shared=true
  e.identify=i=>`ab1234cd-${i}`
  e.actions=spec.actions
  const peer=await e.open(9),neighbor=await checkpoint(peer)

  for(const mode of ['transparent','duringSet','duringSetGap','duringSetInput','pendingSwap','typed','stuck','draft','duplicate','blur','attempt','range','home']){
    const v=await e.open(1),base=v.files.get(spec.path).source
    const edit=n=>e.edit(1,spec.path,base.replace(spec.replace[0],`title="Revision ${n}"`),{revision:n-1})
    await edit(1)
    const initial=await checkpoint(v)
    await e.park(1)
    const prepare=e.prepareScreen
    e.prepareScreen=async function(page){
      await prepare.call(this,page)
      const evaluate=page.eval
      page.eval=async code=>{
        if(!code.includes('function bindCold'))return evaluate(code)
        page.eval=evaluate
        await evaluate(`(()=>{
          const a=${field},dialog=a.closest('[role=dialog]')
          if(${mode.startsWith('duringSet')}){
            const native=a.setSelectionRange
            a.setSelectionRange=function(...args){
              native.call(this,...args)
              delete a.setSelectionRange;
              if(${mode==='duringSetInput'}){
                if(!document.execCommand('insertText',false,'X'))throw Error('No nested input')
              }else{
                ${swap(mode==='duringSetGap'?'gap':'valid')}
              }
              const t=window.__ocThaw
              window.__nestedNode=t.el
              window.__nested={seq:t.seq,selection:t.selection,current:t.el===${field},value:t.value}
            }
          }else{
            dialog.style.setProperty('opacity','0','important')
            window.__unhide=()=>dialog.style.removeProperty('opacity')
          }
        })()`)
        const result=await evaluate(code)
        if(mode==='typed')await page('Input.insertText',{text:'X'})
        if(mode==='range')await evaluate(`${field}.setSelectionRange(4,8,'forward')`)
        if(mode==='home')for(const type of ['keyDown','keyUp'])await page('Input.dispatchKeyEvent',{type,key:'Home',code:'Home',windowsVirtualKeyCode:36,modifiers:2})
        if(mode==='pendingSwap')await evaluate(swap('valid'))
        if(mode==='blur')await evaluate(`${field}.blur()`)
        if(mode==='attempt')await evaluate(`window.__ocThaw.attempt='invalid'`)
        if(mode==='duplicate')await evaluate(`(${field}).parentNode.append((${field}).cloneNode(true))`)
        if(mode==='draft')await evaluate(`window.__ocThaw.w.__ocReadDraft=()=>null`)
        if(mode!=='stuck'){
          await delay(120)
          await evaluate('window.__unhide?.()')
        }
        return result
      }
    }
    const start=performance.now()
    let error
    try{await e.resume(1)}catch(e){error=e.message}
    e.prepareScreen=prepare
    const elapsed=performance.now()-start
    const p=v.p
    await p.eval('window.__unhide?.()')
    await delay(400)
    const actual=await state(p)
    const details=await p.eval(`({seq:window.__ocThaw.seq,mounts:window.__ocThaw.mounts,changes:window.__ocThaw.changes,trace:window.__notes,nested:window.__nested,final:{seq:window.__ocThaw.seq,selection:window.__ocThaw.selection,current:window.__ocThaw.el===${field},value:window.__ocThaw.value}})`)
    results[mode]={error,elapsed,actual,details,quarantine:!!v.quarantine,revision:v.revision}
    json('first',results)
    console.log(mode,error,actual.selection,details.changes,details.mounts)
    {
      if(mode==='duringSet'||mode==='duringSetInput'){
        assert(await p.eval('window.__nestedNode===window.__ocThaw.el'))
        if(mode==='duringSet')assert(details.nested.current)
        else assert.deepEqual(details.nested.selection,[4,4,'forward'])
        assert.deepEqual(details.final,details.nested)
      }
      if(['transparent','duringSet','pendingSwap'].includes(mode)){
        assert(!error&&!v.quarantine)
        assert.deepEqual(actual.selection,initial.current.selection)
        assert.deepEqual((await checkpoint(v)).saved,initial.saved)
        await e.verifyRecovered(v)
        await edit(2)
        await p.shot(mode,output)
        await e.verifyRecovered(v)
        assert.equal(v.revision,2)
      }else{
        assert(error&&v.quarantine&&v.revision===1)
        assert.notDeepEqual(actual.selection,initial.current.selection)
        assert.equal(details.changes,mode.startsWith('duringSet')?1:0)
        if(mode==='duringSetInput'){
          assert(details.trace.some(row=>row[1]==='input'&&row[9][0]))
          assert.equal(actual.value,initial.current.value.slice(0,3)+'X'+initial.current.value.slice(12))
          assert.equal((await checkpoint(v)).saved.draft.values.q1.text,actual.value)
        }
        if(mode==='range')assert.deepEqual(actual.selection,[4,8,'forward'])
        if(mode==='home')assert.equal(actual.selection[0],0)
        if(mode==='typed'){
          assert.equal(actual.value,initial.current.value+'X')
          assert.equal((await checkpoint(v)).saved.draft.values.q1.text,actual.value)
        }
      }
    }
    assert.deepEqual(await checkpoint(peer),neighbor)
    await e.dispose(1)
  }
  results.peerUnchanged=true
  json('first',results)
}finally{await e.close()}
