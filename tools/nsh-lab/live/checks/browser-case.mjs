// Exercise the checked edit entry state on a disposable live stand.
import fs from 'node:fs'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {setTimeout as delay} from 'node:timers/promises'
import {Engine,output,json} from './engine.mjs'
import {state,checkpoint} from './form.mjs'
import {serve} from './control.mjs'
import {serveClient} from './checks/client.mjs'

const spec=JSON.parse(fs.readFileSync('sidebar.json'))
const engine=new Engine(),rows=[]
const range=[3,12,'backward'],home=[0,0,'forward']
async function pressHome(p){
  for(const type of ['keyDown','keyUp'])await p('Input.dispatchKeyEvent',{type,key:'Home',code:'Home',windowsVirtualKeyCode:36,modifiers:2})
  await delay(60)
  assert.deepEqual((await state(p)).selection,home)
}
async function pressEnd(p){
  for(const type of ['keyDown','keyUp'])await p('Input.dispatchKeyEvent',{type,key:'End',code:'End',windowsVirtualKeyCode:35,modifiers:2})
  await delay(60)
  const s=await state(p)
  assert.deepEqual(s.selection,[s.value.length,s.value.length,'forward'])
  return s
}
function checkPublic(result){
  const privateKeys=new Set(['matches','observed','seq','changes','mounts','attempt','offer','ready','probe','intent','proof','thawRecovery','homeOffer','recover_thaw','confirm_home'])
  function walk(obj){
    if(Object(obj)!==obj)return
    for(const [key,value] of Object.entries(obj)){
      assert(!privateKeys.has(key),`Internal field in edit result: ${key}`)
      walk(value)
    }
  }
  walk(result)
  if(result.before)assert.deepEqual(Object.keys(result.before).sort(),
    ['session','timeOrigin','visible','sameRealm','sameInput','focused','blur','custom','value','selection'].sort())
}
async function thawCase(send,explicit,v){
  const p=v.p,base=v.files.get(spec.path).source
  const source=n=>base.replace(spec.replace[0],`title="Revision ${n}"`)
  await engine.edit(1,spec.path,source(1),{revision:0})
  const initial=await checkpoint(v)
  assert.deepEqual(initial.current.selection,range)
  await engine.freeze(1)
  const edit=engine.edit,verify=engine.verifyRecovered,evaluate=p.eval
  const row={mode:explicit?'thaw-recovery':'thaw',edits:0,applies:0,checks:0}
  const request={command:'edit',version:1,file:spec.path,source:source(2),revision:1,request_id:randomUUID()}
  const read=r=>fs.readFileSync(`${output}/requests/${r.request_id}.json`,'utf8')
  engine.onApplied=()=>{row.applies++}
  try{
    if(explicit){
      let injected=false
      p.eval=async code=>{
        if(!injected&&code.includes('window.__ocRangeGuard.finish()')){
          injected=true
          await pressHome(p)
        }
        return evaluate(code)
      }
      const denied={...request,request_id:randomUUID()}
      const failed=await send(denied,1)
      p.eval=evaluate
      assert(injected&&!failed.ok&&v.quarantine&&v.thawFailure&&!v.frozen)
      assert(!failed.before&&v.revision===1&&row.applies===0)
      const original=read(denied)
      const receipt=JSON.parse(original)
      assert.equal(receipt.status,'rejected')
      assert.deepEqual(receipt.result,failed)
      checkPublic(receipt.result)
      const status=await send({command:'status'},1)
      assert(status.ok,status.error)
      const token=status.versions[0].thawRecovery
      assert(token)
      const recover={command:'resume',version:1,recover_thaw:token}
      const resumed=await send(recover,1)
      assert(resumed.ok,resumed.error)
      assert(v.recovered&&!v.recovered.cold&&!v.quarantine)
      assert.deepEqual(resumed.version.state.selection,home)
      assert(!(await send(recover,1)).ok)
      assert.deepEqual(await send(denied,1),failed)
      assert.equal(read(denied),original)
      assert.equal(v.revision,1)
      row.rejectedReplay=true
    }
    engine.verifyRecovered=async function(target){
      const proof=await verify.call(this,target)
      if(target===v&&++row.checks===1)row.proofState=structuredClone(proof.current)
      return proof
    }
    engine.edit=async function(...args){
      row.edits++
      assert(v.p===p&&!v.frozen&&!v.quarantine)
      assert.equal(!!v.recovered,explicit)
      const entry=await checkpoint(v)
      assert.deepEqual(entry.saved,initial.saved)
      row.entry=entry.current
      assert.deepEqual(row.entry.selection,explicit?home:range)
      if(explicit)assert.deepEqual(row.proofState,row.entry)
      row.action=await pressEnd(p)
      return edit.apply(this,args)
    }
    const first=await send(request,1)
    assert(first.ok,first.error)
    const bytes=read(request),receipt=JSON.parse(bytes)
    assert.equal(receipt.status,'committed')
    assert.deepEqual(receipt.result,first)
    checkPublic(receipt.result)
    assert.deepEqual(first.before,row.entry)
    assert.deepEqual(first.version.state.selection,row.action.selection)
    assert.deepEqual((await checkpoint(v)).saved,initial.saved)
    await pressHome(p)
    assert.deepEqual(await send(request,1),first)
    assert.equal(read(request),bytes)
    assert.deepEqual((await state(p)).selection,home)
    assert(row.edits===1&&row.applies===1&&v.revision===2)
    assert(explicit?row.checks>=3:row.checks===0)
    rows.push({...row,before:first.before,after:first.version.state,publicOnly:true,identicalReplay:true})
    json('before-proof',rows)
  }finally{
    engine.edit=edit
    engine.verifyRecovered=verify
    engine.onApplied=undefined
    p.eval=evaluate
    await engine.dispose(1)
  }
}
async function remount(p){
  await p.eval(`(()=>{
    const old=document.querySelector('[data-testid="composer-live-form-q1"] textarea')
    const next=old.cloneNode(true)
    next.value=old.value
    next.style.opacity='0'
    old.parentElement._field=next
    old.replaceWith(next)
    next.setSelectionRange(next.value.length,next.value.length,'forward')
    next.focus()
    window.__revealBefore=()=>next.style.removeProperty('opacity')
  })()`)
  const current=await state(p)
  assert.deepEqual(current.selection,[56,56,'forward'])
  assert(!current.sameInput)
  return current
}
try{
  await engine.start([spec.path])
  engine.shared=true
  engine.actions=spec.actions
  engine.identify=i=>`ab1234cd-${i}`
  engine.meta.candidate='a'.repeat(64)
  const firstPage=await engine.open(1)
  await serveClient(serve,engine,output,async send=>{
    // A work-bound recovery requires a single-version lease.
    await thawCase(send,false,firstPage)
    await thawCase(send,true,await engine.open(1))
    const peer=await engine.open(9),savedPeer=await checkpoint(peer)
    for(const mode of ['plain','remount','action','priorAction','reload-required','failed-frame','preapply-action','invalid']){
      const v=await engine.open(1),base=v.files.get(spec.path).source
      const source=n=>base.replace(spec.replace[0],`title="Revision ${n}"`)
      await engine.edit(1,spec.path,source(1),{revision:0})
      if(mode!=='plain'){await engine.park(1);await engine.resume(1)}
      const p=v.p
      if(mode==='priorAction')await pressHome(p)
      const live=await state(p)
      assert.deepEqual(live.selection,mode==='priorAction'?home:range)
      const row={mode,live,edits:0,checks:0,applies:0}
      const edit=engine.edit,verify=engine.verifyRecovered,shot=p.shot
      engine.onApplied=()=>{row.applies++}
      engine.verifyRecovered=async function(target){
        if(target!==v)return verify.call(this,target)
        row.checks++
        if(mode==='invalid'&&row.checks===1)await p.eval('document.activeElement.blur()')
        const proof=await verify.call(this,target)
        if(row.checks===1){
          row.entry=proof.current
          if(['remount','failed-frame','reload-required'].includes(mode))row.transient=await remount(p)
        }
        if(row.checks===2&&mode==='preapply-action')await pressHome(p)
        return proof
      }
      engine.edit=async function(...args){
        row.edits++
        if(row.transient)await p.eval('window.__revealBefore()')
        if(mode==='action')await pressHome(p)
        return edit.apply(this,args)
      }
      const request={command:'edit',version:1,file:spec.path,source:mode==='reload-required'?source(2)+'\nexport const extraBoundary = 1\n':source(2),revision:1,request_id:randomUUID()}
      const first=await send(request)
      const read=()=>fs.readFileSync(`${output}/requests/${request.request_id}.json`,'utf8')
      const bytes=read()
      assert.deepEqual(JSON.parse(bytes).result,first)
      checkPublic(JSON.parse(bytes).result)
      if(mode==='failed-frame'){
        p.shot=async()=>{throw Error('Injected capture failure')}
        assert.equal((await send({command:'shot',version:1})).ok,false)
        p.shot=shot
      }
      if(mode==='priorAction')await p('Input.insertText',{text:'Z'})
      assert.deepEqual(await send(request),first)
      assert.equal(bytes,read())
      row.before=first.before
      row.after=first.version?.state
      row.revision=v.revision
      row.status=JSON.parse(bytes).status
      rows.push(row)
      json('before-proof',rows)
      const refused=['invalid','preapply-action','reload-required'].includes(mode)
      assert.equal(first.ok,!refused,first.error)
      assert.equal(row.applies,refused?0:1)
      assert.equal(row.edits,mode==='invalid'?0:1)
      assert.equal(v.revision,refused?1:2)
      if(mode==='invalid'||mode==='preapply-action')assert(!first.before)
      else assert.deepEqual(first.before,row.entry??live)
      if(mode==='reload-required')assert.equal(first.mode,mode)
      if(mode==='action')assert.deepEqual(first.version.state.selection,home)
      if(mode==='preapply-action')assert.deepEqual((await state(p)).selection,home)
      if(mode==='priorAction')assert.equal((await state(p)).value,'Z'+live.value)
      engine.edit=edit
      engine.verifyRecovered=verify
      engine.onApplied=undefined
      await engine.dispose(1)
      assert.deepEqual(await checkpoint(peer),savedPeer)
    }
  })
}finally{await engine.close()}
