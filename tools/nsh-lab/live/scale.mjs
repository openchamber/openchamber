import fs from 'node:fs'
import assert from 'node:assert/strict'
import {setTimeout as delay} from 'node:timers/promises'
import {now,json,output} from './engine.mjs'
import {stats} from './scenario.mjs'
import {marker,finish,state,select} from './form.mjs'
import {defaults} from './compiler.mjs'
import {execFileSync} from 'node:child_process'
import {fixture} from './site.mjs'
const hz=Number(execFileSync('getconf',['CLK_TCK']))
export function cpu() {
  let ticks=0
  for(const id of fs.readdirSync('/proc').filter(name=>/^\d+$/.test(name))){
    try {
      const stat=fs.readFileSync(`/proc/${id}/stat`,'utf8')
      ticks+=stat.slice(stat.lastIndexOf(')')+2).split(' ').slice(11,15).reduce((n,t)=>n+Number(t),0)
    }catch(e){if(e.code!=='ENOENT'&&e.code!=='ESRCH')throw e}
  }
  return ticks/hz
}

// /proc is mounted inside the run's PID namespace, including its stand and Chrome.
export function memory() {
  const totals={processes:0,rssKiB:0,pssKiB:0,pssRead:0,chromeRssKiB:0,chromePssKiB:0,renderers:0,byProcess:{}}
  for (const pid of fs.readdirSync('/proc').filter(name=>/^\d+$/.test(name))) {
    try {
      const name=fs.readFileSync(`/proc/${pid}/comm`,'utf8').trim()
      const rss=Number(fs.readFileSync(`/proc/${pid}/status`,'utf8').match(/VmRSS:\s+(\d+)/)?.[1])
      if (!rss)continue
      const chrome=name.startsWith('chrome')
      totals.processes++
      totals.rssKiB+=rss
      if(chrome) {
        totals.chromeRssKiB+=rss
        if(fs.readFileSync(`/proc/${pid}/cmdline`,'utf8').includes('--type=renderer'))totals.renderers++
      }
      const pss=Number(fs.readFileSync(`/proc/${pid}/smaps_rollup`,'utf8').match(/\nPss:\s+(\d+)/)?.[1])
      if(!Number.isFinite(pss))continue
      totals.pssRead++
      totals.pssKiB+=pss
      const group=String(process.pid)===pid?'driver':chrome?'chrome':name
      totals.byProcess[group]=(totals.byProcess[group]??0)+pss
      if(chrome)totals.chromePssKiB+=pss
    }catch(e){if(!['EACCES','ENOENT','ESRCH'].includes(e.code))throw e}
  }
  totals.hostAvailableKiB=Number(fs.readFileSync('/proc/meminfo','utf8').match(/MemAvailable:\s+(\d+)/)[1])
  assert(totals.hostAvailableKiB>10*1024*1024,'Host memory floor')
  return totals
}
export async function openAll(engine,count,width=4) {
  const versions=[]
  let failure
  const start=now(),startCpu=cpu()
  for(let at=1;at<=count;) {
    const next=[1,5,10,20].find(n=>n>=at)
    const batch=Array.from({length:Math.min(count-at+1,width,next-at+1)},(_,n)=>at+n)
    at+=batch.length
    await Promise.all(batch.map(async i=>{
      try {versions.push(await engine.open(i))}catch(e){failure??=Error(`version ${i}: ${e.message}`,{cause:e})}
    }))
    if(failure)throw failure
    const used=memory()
    console.log('ready',versions.length,'rss MiB',Math.round(used.rssKiB/1024),'pss MiB',Math.round(used.pssKiB/1024))
    fs.appendFileSync(`${output}/memory.jsonl`,JSON.stringify({versions:versions.length,cpuSeconds:cpu()-startCpu,elapsedMs:now()-start,...used})+'\n')
  }
  return versions.sort((a,b)=>a.i-b.i)
}
async function all(items,apply) {
  const results=await Promise.allSettled(items.map(apply))
  const fail=results.find(r=>r.status==='rejected')
  if(fail)throw fail.reason
  return results.map(r=>r.value)
}
async function probeOne(engine,versions,check) {
  const results=[]
  for(let n=0;n<20;n++){
    const v=versions[Math.floor(n/2)%versions.length],warm=n%2===1
    const pre=cpu(),t=now()
    if(warm)await engine.prewarm()
    const cost=cpu()-pre,ms=now()-t
    const ready=memory(),startCPU=cpu(),start=now()
    await engine.resume(v.i)
    await marker(v.p,v.label)
    await check(v)
    const latency=now()-start,seconds=cpu()-startCPU
    assert.equal((await engine.browser.call('Target.getBrowserContexts')).browserContextIds.length,1)
    await engine.park(v.i)
    await delay(700)
    assert.equal((await engine.browser.call('Target.getBrowserContexts')).browserContextIds.length,0)
    const parked=memory()
    results.push({i:v.i,warm,latency,seconds,prewarmMs:ms,prewarmCPU:cost,ready,parked,phases:v.phases})
    json('one-of-many',results)
  }
  for(const warm of [false,true]){
    const items=results.filter(x=>x.warm===warm)
    console.log('one of many',warm,stats(items.map(x=>x.latency)))
  }
}
export async function freezeProbe(engine,v,check=async v=>{
  assert.deepEqual(await state(v.p),v.initial)
  if(v.label)await marker(v.p,v.label)
}) {
  if(!v.label){
    const file=defaults[0]
    await engine.edit(v.i,file,v.files.get(file).source.replace('{title()}</Text>\n        <If','{`V1-R1 ${title()}`}</Text>\n        <If'),{revision:0})
    v.label='V1-R1 Questions'
  }
  const p=v.p
  await p('Performance.enable')
  const counters=async()=>{
    const {metrics}=await p('Performance.getMetrics')
    const task=metrics.find(m=>m.name==='TaskDuration').value
    const {processInfo}=await engine.browser.call('SystemInfo.getProcessInfo')
    return {task,renderCPU:processInfo.filter(r=>r.type==='renderer').reduce((n,r)=>n+r.cpuTime,0),cpu:cpu(),clock:now()}
  }
  await p.eval('window.__ticks=0;window.__clock=setInterval(()=>window.__ticks++,50)')
  const results=[]
  for(const mode of ['open','frozen']){
    if(mode==='frozen')await engine.freeze(v.i)
    await delay(500)
    const used=memory(),ticks=await p.eval('window.__ticks'),before=await counters()
    await delay(5000)
    const after=await counters()
    const delta=await p.eval('window.__ticks')-ticks
    results.push({mode,used,delta,task:after.task-before.task,cpu:after.cpu-before.cpu,renderer:after.renderCPU-before.renderCPU,elapsed:after.clock-before.clock})
    json('freeze',results)
  }
  assert.equal(results[1].delta,0)
  const added=await fixture(900)
  const restoreFocus=async()=>{
    await engine.thaw(v.i)
    const current=await state(v.p)
    assert.deepEqual({...current,blur:v.initial.blur},v.initial)
    v.initial=current
  }
  const t=now()
  await restoreFocus()
  await check(v)
  const wake=now()-t
  await p.eval('clearInterval(window.__clock)')
  await marker(p,added.title)
  const fresh=now()-t
  const latencies=[]
  for(let n=0;n<20;n++){
    await engine.freeze(v.i)
    await delay(200)
    const start=now()
    await restoreFocus()
    await check(v)
    const file=defaults[0]
    const next=v.files.get(file).source.replace(v.label.split(' ')[0],`V${v.i}-R${10000+n}`)
    await engine.edit(v.i,file,next,{revision:v.revision})
    v.label=`V${v.i}-R${10000+n} Questions`
    await marker(p,v.label)
    await check(v)
    latencies.push(now()-start)
  }
  json('freeze',{results,wake,fresh,added:added.title,latencies,ms:stats(latencies),blurOnFreeze:v.initial.blur})
  await select(p)
  v.initial=await state(p)
  console.log('freeze',wake,fresh,stats(latencies))
}
export async function scale(engine,count,rounds,one) {
  const idle=memory()
  const begin=now()
  const versions=await openAll(engine,count)
  const startupMs=now()-begin
  const prepared=memory()
  const identities=versions.map(v=>({i:v.i,session:v.session,formId:v.formId,origin:v.web.origin,browserContextId:v.p.state.browserContextId,readyMs:v.readyMs,initial:v.initial}))
  json('identities',identities)
  for(const key of [v=>v.session.id,v=>v.formId,v=>v.web.origin,v=>v.p.state.browserContextId,v=>v.value]){
    assert.equal(new Set(versions.map(key)).size,count)
  }
  const file=defaults[0],src=engine.files.get(file).source
  const records=[],batches=[]
  const check=async v=>{
    assert.deepEqual(await state(v.p),v.initial,`Changed form v${v.i}`)
    assert.deepEqual(v.p.state.errors,[])
    assert.equal(v.p.state.navigations,1)
    const labels=await v.p.eval(`document.body.innerText.match(/V\\d+-R\\d+ Questions/g)||[]`)
    assert.deepEqual(labels,[v.label])
  }
  const cpuStart=cpu()
  for(let round=1;round<=rounds;round++){
    const start=now()
    const receipts=await all(versions,async v=>{
      const stamp=now()
      const id=`V${v.i}-R${round}`
      const source=src.replace('{title()}</Text>\n        <If','{`'+id+' ${title()}`}</Text>\n        <If')
      const dir=`${output}/versions/${v.i}`
      fs.mkdirSync(dir,{recursive:true})
      const dest=`${dir}/form-dock.tsx`
      fs.writeFileSync(dest,source)
      const result=await engine.edit(v.i,file,fs.readFileSync(dest,'utf8'),{revision:round-1})
      assert.equal(result.mode,'hot')
      v.label=`${id} Questions`
      const visible=await marker(v.p,v.label)
      return {...result,visible,round,elapsedMs:now()-stamp,barrierMs:now()-start}
    })
    batches.push(now()-start)
    await all(versions,check)
    records.push(...receipts)
    fs.appendFileSync(`${output}/edits.jsonl`,receipts.map(r=>JSON.stringify(r)+'\n').join(''))
  }
  const editCPU=cpu()-cpuStart
  const after=memory()
  await all(versions,async v=>{
    await v.p.shot(`v${v.i}-final`)
    return check(v)
  })
  const first=versions[0]
  const parking=[],cycles=[],durations=[]
  const selections=[]
  async function audit(cycle,stage){
    const records=await all(versions,async v=>{
      const actual=await state(v.p)
      assert.deepEqual(actual,v.initial,`Lost state ${stage} cycle ${cycle}, version ${v.i}`)
      return {i:v.i,selection:actual.selection,focused:actual.focused,repairs:await v.p.eval('window.__probe.repairs??[]')}
    })
    selections.push({cycle,stage,records})
    json('selections',selections)
  }
  for(let cycle=1;cycle<=(one?6:3);cycle++){
  await audit(cycle,'before')
  for(const n of [...new Set([count,10,5,1,0])].filter(k=>k<=count)){
    const start=now(),before=cpu()
    await all(versions.slice(n).filter(v=>!v.parked),v=>engine.park(v.i))
    await delay(800)
    assert.equal((await engine.browser.call('Target.getBrowserContexts')).browserContextIds.length,n)
    const point={cycle,active:n,cpuSeconds:cpu()-before,ms:now()-start,...memory()}
    parking.push(point)
    json('parking',parking)
  }
  if(one&&cycle===1){
    await engine.resume(first.i)
    await freezeProbe(engine,first,check)
    await engine.park(first.i)
    await probeOne(engine,versions,check)
  }
  const resumeStart=now(),resumeCpu=cpu()
  const elapsed=await all(versions,async v=>{
    const old=v.initial
    const t=now()
    await engine.resume(v.i)
    assert.notEqual(v.initial.timeOrigin,old.timeOrigin)
    assert.deepEqual({...v.initial,timeOrigin:old.timeOrigin},old)
    await marker(v.p,v.label)
    await check(v)
    return now()-t
  })
  durations.push(...elapsed)
  await delay(5200)
  await audit(cycle,'settled')
  const resumed={cycle,ms:now()-resumeStart,cpuSeconds:cpu()-resumeCpu,latency:stats(elapsed),elapsed,...memory()}
  cycles.push(resumed)
  json('cycles',cycles)
  console.log('restored',cycle,resumed.latency)
  }
  const source=src.replace('{title()}</Text>\n        <If','{`Isolated ${title()}`}</Text>\n        <If')
  // Exercise the late caret write even on runs where Chrome settles immediately.
  await engine.park(first.i)
  await engine.resume(first.i)
  const page=first.p
  const late=await page.eval(`(()=>{const el=window.__probe.el;el.setSelectionRange(el.value.length,el.value.length);return el.selectionStart})()`)
  await page.wait('window.__probe.repairs.length===1',1500)
  await check(first)
  for(const type of ['keyDown','keyUp'])await page('Input.dispatchKeyEvent',{type,key:'ArrowRight',code:'ArrowRight',windowsVirtualKeyCode:39})
  await delay(200)
  const caret=await state(page)
  assert.deepEqual(caret.selection.slice(0,2),[12,12])
  json('caret',{late,repaired:first.initial.selection,afterArrow:caret.selection})
  await engine.edit(first.i,file,source,{revision:first.revision})
  await marker(first.p,'Isolated Questions')
  await all(versions.slice(1),check)
  await all(versions,v=>finish(v.p,v.session,v.formId))
  await all(versions,v=>engine.dispose(v.i))
  await delay(800)
  const disposed=memory()
  const summary={
    count,rounds,edits:records.length,startupMs,msFromWrite:stats(records.map(r=>r.elapsedMs)),
    msFromBarrier:stats(records.map(r=>r.barrierMs)),batchMs:stats(batches),
    bundleMs:stats(records.map(r=>r.bundleMs)),parseMs:stats(records.map(r=>r.parseMs)),
    idle,prepared,after,disposed,isolated:true,editCPU,parking,cycles,resumeMs:stats(durations)
  }
  json('scale',summary)
  console.log('parallel proof passed',summary)
}
