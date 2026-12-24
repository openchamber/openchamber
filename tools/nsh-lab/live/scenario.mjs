import fs from 'node:fs'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {setTimeout as delay} from 'node:timers/promises'
import {defaults,inspect,sha} from './compiler.mjs'
import {now,output,json,Engine} from './engine.mjs'
import {marker,finish,state,fill,verify,select,openForm} from './form.mjs'
import {site} from './site.mjs'
import {cpu,memory} from './scale.mjs'

const [dock,field]=defaults
const change=(source,from,to)=>{
  assert.equal(source.split(from).length,2,`Expected one edit anchor: ${from}`)
  return source.replace(from,()=>to)
}
const snapshot=async(v,expected)=>{
  const actual=await state(v.p)
  assert.deepEqual(actual,v.initial)
  assert.equal(v.p.state.navigations,1)
  assert.deepEqual(v.p.state.errors,[])
  if(expected)await marker(v.p,expected)
}
const region=`(()=>{const r=document.querySelector('[data-testid="composer-live-form-surface"]').getBoundingClientRect();return {x:Math.ceil(r.x),y:Math.ceil(r.y),w:Math.floor(r.width)-2,h:Math.floor(r.height)-2}})()`
// Chrome can rasterize the same rounded corners on different layers after a thaw.
// Keep both raw frames, check the unmodified geometry, then compare identical layers pixel for pixel.
async function comparisonFrame(p,name){
  await p.shot(`${name}-raw`)
  const surface=`document.querySelector('[data-testid="composer-live-form-surface"]')`
  const chain=await p.eval(`(()=>{const out=[];for(let e=${surface};e;e=e.parentElement){
    const c=getComputedStyle(e)
    out.push([e.tagName,e.getBoundingClientRect().toJSON(),c.borderRadius,c.backgroundColor,c.boxShadow,c.transform,c.opacity,c.willChange])
  }return out})()`)
  json(name+'-geometry',chain)
  const original=await p.eval(`(()=>{const s=${surface}.style;const old=s.willChange;s.willChange='transform';return old})()`)
  try{
    await p.eval('new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok(true))))')
    await p.shot(name)
  }finally{
    await p.eval(`${surface}.style.willChange=${JSON.stringify(original)}`)
  }
  return chain
}
export function compare(a,b,box){
  const {PNG}=createRequire(import.meta.url)(`${process.env.NSH_PROOF}/inputs/seal-chat/proofs/ref-e48fb08b/node_modules/.bun/pngjs@5.0.0/node_modules/pngjs`)
  const [x,y]=[a,b].map(name=>PNG.sync.read(fs.readFileSync(`${output}/${name}.png`)))
  assert.equal(x.width,y.width)
  assert.equal(x.height,y.height)
  const result={box,fullPixels:x.width*x.height,regionPixels:box.w*box.h,different:0,regionDifferent:0}
  for(let n=0;n<x.width*x.height;n++){
    if(x.data.readUInt32LE(n*4)===y.data.readUInt32LE(n*4))continue
    const col=n%x.width,row=Math.floor(n/x.width)
    result.different++
    if(col>=box.x&&col<box.x+box.w&&row>=box.y&&row<box.y+box.h)result.regionDifferent++
  }
  return result
}
export function stats(data) {
  const s=data.toSorted((a,b)=>a-b)
  const q=p=>Math.round(s[Math.ceil(s.length*p)-1]*100)/100
  return {n:s.length,p50:q(.5),p95:q(.95),max:q(1)}
}
async function reference(engine,v) {
  const build=await engine.compile(v.files,false)
  const web=await site(build.pub)
  let p
  try{
    p=await engine.browser.page(web.origin)
    await openForm(p,web,v.i,v.session)
    await fill(p,v.i)
    verify(await state(p),v.session,v.value)
    const comparisons=[]
    for(const step of ['filled','choice']){
      if(step==='choice')await Promise.all([v.p,p].map(page=>finish(page,v.session,v.formId)))
      await delay(600)
      const box=await p.eval(region)
      assert.deepEqual(await v.p.eval(region),box)
      await Promise.all([v.p.shot(`live-${step}`),p.shot(`plain-${step}`)])
      const pixels=compare(`live-${step}`,`plain-${step}`,box)
      comparisons.push({step,...pixels})
      json('before-edits',comparisons)
      assert.equal(pixels.regionDifferent,0)
    }
    await fill(v.p,v.i)
    await snapshot(v)
  }finally{
    await p?.close()
    await web.close()
    fs.rmSync(build.dir,{recursive:true,force:true})
  }
}
export async function single(engine,v,count,baseline) {
  const entity=new Engine()
  entity.compiler=engine.compiler
  const sample='function X(){ return <View title="a &amp; b"/> }'
  const equivalent=sample.replace('&amp;','&#38;')
  const files=new Map([[dock,inspect(dock,sample)]])
  entity.versions.set(1,{revision:0,base:files,files:new Map(files)})
  const resultOnly=await entity.edit(1,dock,equivalent,{revision:0})
  assert.equal(resultOnly.mode,'source-only')
  assert.equal(entity.get(1).revision,1)
  assert.equal(entity.get(1).files.get(dock).digest,sha(equivalent))
  let {p,i,session,formId}=v
  const receipts=[]
  const edit=async(file,source,kind,visibleText,options)=>{
    const beforeCPU=cpu(),t=now()
    const dir=`${output}/versions/${i}`
    fs.mkdirSync(dir,{recursive:true})
    const candidate=`${dir}/${file.split('/').at(-1)}`
    fs.writeFileSync(candidate,source)
    const result=await engine.edit(i,file,fs.readFileSync(candidate,'utf8'),{revision:v.revision,...options})
    p=v.p
    assert.equal(result.mode,options?.ordinary?'reload':'hot',JSON.stringify(result))
    const visible=visibleText ? await marker(p,visibleText) : null
    const ms=now()-t
    if(!options?.ordinary) await snapshot(v)
    const receipt={kind,ms,visible,cpuSeconds:cpu()-beforeCPU,...result}
    fs.appendFileSync(`${output}/edits.jsonl`,JSON.stringify(receipt)+'\n')
    receipts.push(receipt)
    return receipt
  }
  if(baseline)await reference(engine,v)
  await p.shot('before')
  let last
  for(let n=1;n<=count;n++){
    last=`Edit ${String(n).padStart(2,'0')}`
    await edit(dock,change(v.base.get(dock).source,'{title()}</Text>\n        <If','{`'+last+' ${title()}`}</Text>\n        <If'),'text',last+' Questions')
    if(n===1)await p.shot('first')
  }
  const textMs=stats(receipts.map(r=>r.ms))
  console.log('text',textMs)
  const current=file=>v.files.get(file).source
  const styled=await edit(dock,change(current(dock),'text-foreground">{`'+last,'text-primary font-bold">{`'+last),'style',last)
  assert.notEqual(styled.visible.color,receipts[0].visible.color)
  assert.notEqual(styled.visible.weight,receipts[0].visible.weight)
  const insert=change(current(dock),'${title()}`}</Text>','${title()}`}</Text><Text class="text-primary text-[12px]">Added</Text>')
  await edit(dock,insert,'insert','Added')
  await edit(field,change(current(field),'{label()}</Text>','{`Field: ${label()}`}</Text>'),'field','Field: Retry limit')
  const event=change(current(dock),'onPress={() => step.set(index())}','onPress={() => step.set(1 - index())}')
  await edit(dock,event,'handler',last)
  const preserved=await state(p)
  const rejected=[]
  const invalid=current(field)+'\nexport const broken = ('
  await assert.rejects(engine.edit(i,field,invalid,{revision:v.revision}),e=>{rejected.push(e.message);return e instanceof SyntaxError})
  await assert.rejects(engine.edit(i,field,current(field)),/Stale/)
  await assert.rejects(engine.edit(i,field,current(field),{revision:0}),e=>{rejected.push(e.message);return /Stale/.test(e.message)})
  const incompatible=current(field)+'\nconst outsideBoundary=1;'
  const invalidation=await engine.edit(i,field,incompatible,{revision:v.revision})
  assert.equal(invalidation.mode,'reload-required')
  const expected=v.revision
  await p.eval(`(()=>{const w=[...document.querySelectorAll('iframe')].map(f=>f.contentWindow).find(w=>w.__ocLive);w.__danger=()=>{const el=window.__probe.el;el.value="corrupted";el.dispatchEvent(new Event('input',{bubbles:true}));throw Error("mutation")}})()`)
  const dangerous=current(field).replace('Field: ${label()}','Field: ${globalThis.__danger()}')
  const refused=await engine.edit(i,field,dangerous,{revision:expected})
  assert.equal(refused.mode,'reload-required')
  await snapshot(v,'Field: Retry limit')
  json('rejection',{refused,resultOnly})
  engine.onApplied=()=>{throw Error('Injected post-apply failure')}
  try {
    await assert.rejects(engine.edit(i,field,current(field).replace('Field: ','Failed: '),{revision:expected}),/Injected/)
  } finally {delete engine.onApplied}
  assert.equal(v.revision,expected)
  await snapshot(v,'Field: Retry limit')
  if(baseline){
    engine.onStaged=()=>{throw Error('Injected replacement failure')}
    try{
      await assert.rejects(engine.edit(i,field,incompatible,{revision:expected,reload:true}),/Injected/)
    }finally {delete engine.onStaged}
    assert.equal(v.revision,expected)
    assert.equal(v.p,p)
  }
  await snapshot(v,'Field: Retry limit')
  await p.shot('preserved')
  const rendered=await p.eval(region)
  engine.beforeFreeze=async()=>{await p('Input.insertText',{text:'newer'});await delay(200)}
  try {
    await assert.rejects(engine.park(i),/Draft changed/)
    assert.equal(v.p,p)
    assert((await state(p)).value.includes('newer'))
  }finally{delete engine.beforeFreeze}
  await p.eval('document.querySelector(\'textarea[aria-label="Your answer"]\').select()')
  await p('Input.insertText',{text:v.value})
  await delay(200)
  await select(p)
  await engine.park(i)
  await engine.prewarm()
  await engine.resume(i)
  p=v.p
  verify(v.initial,session,v.value)
  await snapshot(v,'Field: Retry limit')
  await marker(p,'Added')
  await marker(p,last)
  await p.shot('resumed')
  json('timings',await p.eval(`performance.getEntriesByType('resource').map(({name,startTime,duration,transferSize})=>({path:new URL(name).pathname,startTime,duration,transferSize}))`))
  // The edited tab now switches to the opposite step. Both answers must survive this round trip.
  await p.click('[data-testid="composer-live-form-step-1"]')
  await p.wait(`document.querySelector('[data-testid="composer-live-form-q0-option-0"]')?.getAttribute('aria-pressed')==='true'`,5000)
  await p.click('[data-testid="composer-live-form-step-0"]')
  await p.wait(`document.querySelector('textarea')?.value===${JSON.stringify(v.value)}`,5000)
  await select(p)
  await edit(dock,insert,'restore-handler',last)
  await delay(500)
  await snapshot(v,'Added')
  await p.shot('hot')
  let ordinary,pixels
  if(baseline){
    const from=current(dock)
    const to=change(from,last,'Compare')
    const live=await edit(dock,to,'matched-hot','Compare Questions')
    const geometry=await comparisonFrame(p,'matched-hot')
    await edit(dock,from,'reset',last)
    const resources=memory()
    const cpuStart=cpu(),start=now()
    engine.onRetire=()=>{throw Error('Injected cleanup failure')}
    try {
      ordinary=await edit(dock,to,'ordinary','Compare Questions',{ordinary:true,reload:true})
    } finally {delete engine.onRetire}
    assert.equal(ordinary.cleanupPending,'Injected cleanup failure')
    assert.equal(v.revision,ordinary.revision)
    for(const old of engine.retired)await engine.retire(old)
    assert.equal(ordinary.sourceHash,live.sourceHash)
    assert.deepEqual(ordinary.before,v.initial)
    assert.notEqual(ordinary.before.timeOrigin,ordinary.after.timeOrigin)
    await p.wait(`document.body.innerText.includes('Parity Live Fixture')`,10000)
    await fill(p,i)
    const matched={live,ordinary,withReentryMs:now()-start,cpuWithReentry:cpu()-cpuStart,resources,after:memory()}
    json('matched',matched)
    await delay(1200)
    verify(await state(p),session,v.value)
    await marker(p,'Added')
    await marker(p,'Field: Retry limit')
    const ordinaryGeometry=await comparisonFrame(p,'ordinary')
    json('raw-pixels',compare('matched-hot-raw','ordinary-raw',rendered))
    pixels=compare('matched-hot','ordinary',rendered)
    json('pixels',pixels)
    assert.deepEqual(ordinaryGeometry,geometry)
    assert.deepEqual(await p.eval(region),rendered)
    assert.equal(pixels.regionDifferent,0)
  }
  await finish(p,session,formId)
  const result={textMs,session,formId,initial:v.initial,preserved,rejected,invalidation,pixels,ordinary,receipts}
  json('result',result)
  console.log('single passed',{textMs,ordinary:ordinary?.ms,pixels})
}
