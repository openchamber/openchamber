import fs from 'node:fs'
import assert from 'node:assert/strict'
import {fixture,site} from './site.mjs'
import {output,json} from './engine.mjs'
import {inspect} from './compiler.mjs'
import {openForm,fill,state,select} from './form.mjs'
import {compare} from './scenario.mjs'
import {setTimeout as delay} from 'node:timers/promises'

// This function runs in the page. Coordinates are CSS pixels in the viewport.
function visible({selector,text}) {
  const candidates=selector?[...document.querySelectorAll(selector)]:[...document.body.querySelectorAll('*')].filter(el=>el.childElementCount===0)
  const found=[]
  for(const el of candidates){
    const actual=el.innerText?.trim()
    if(text!==undefined&&text!==actual)continue
    const {x,y,width,height}=el.getBoundingClientRect()
    if(!width||!height||x<0||y<0||x+width>innerWidth||y+height>innerHeight||!el.checkVisibility({opacityProperty:true,visibilityProperty:true}))continue
    const top=document.elementFromPoint(x+width/2,y+height/2)
    if(!top||(!el.contains(top)&&!top.contains(el)))continue
    const style=getComputedStyle(el)
    const route=[]
    for(let node=el;node&&node!==document.body;node=node.parentElement){
      if(node.dataset.testid){route.push(node.dataset.testid);break}
      route.push([...node.parentElement.children].indexOf(node))
    }
    found.push({route,text:actual,x,y,width,height,color:style.color,weight:style.fontWeight,value:el.value,checked:el.getAttribute('aria-checked'),expanded:el.getAttribute('aria-expanded')})
  }
  if(found.length>1)throw Error('Ambiguous visible target')
  if(found.length===1&&(text===undefined||found[0].text===text))return found[0]
}
async function observe(p,goal){
  const {selector,text,...constraints}=goal
  assert(selector||text)
  const expression=`(${visible})(${JSON.stringify({selector,text})})`
  return p.wait(`(()=>{const found=${expression};if(!found)return;const constraints=${JSON.stringify(constraints)};for(const [key,want] of Object.entries(constraints)){
    if(Array.isArray(want)?!(found[key]>=want[0]&&found[key]<=want[1]):found[key]!==want)return;
  }return found})()`,6000).catch(async e=>{
    const hints=await p.eval(`(()=>{let el=[...document.querySelectorAll('*')].find(el=>!el.childElementCount&&el.innerText===${JSON.stringify(text)});const result=[];for(;el;el=el.parentElement)result.push([el.tagName,el.dataset.testid,el.getAttribute("role"),el.getAttribute("aria-label"),[...el.parentElement?.children??[]].indexOf(el)]);return result})()`)
    throw Error(`Expected ${JSON.stringify(goal)}: ${e.message.split('\\n')[0]}, ancestry: ${JSON.stringify(hints)}`)
  })
}
export async function perform(p,action){
  if(action.expect)return observe(p,action.expect)
  if(action.click){
    const r=await observe(p,action.click)
    for(const type of ['mouseMoved','mousePressed','mouseReleased']){
      await p('Input.dispatchMouseEvent',{type,x:r.x+r.width/2,y:r.y+r.height/2,button:type==='mouseMoved'?'none':'left',buttons:type==='mousePressed'?1:0,clickCount:1})
    }
    return r
  }
  if(action.type===String(action.type))return p('Input.insertText',{text:action.type})
  throw Error('Expected click, type or expect')
}
export async function custom(engine,spec){
  const {path,baseSource,before,after,actions=[],change}=spec
  assert(before&&after&&Array.isArray(actions))
  assert(['text','width','height','x','y','weight','color','value','checked','expanded'].includes(change))
  assert(before.selector&&before.selector===after.selector)
  assert(before[change]!==undefined&&after[change]!==undefined)
  assert.notDeepEqual(before[change],after[change])
  const previous=inspect(path,fs.readFileSync(`${baseSource}/${path}`,'utf8'))
  assert.equal(previous.digest,spec.baseHash)
  assert.equal(engine.files.get(path).digest,spec.hash)
  const prior=await engine.compile(new Map([[path,previous]]),false)
  const session=await fixture(1)
  const evidence={candidate:engine.meta.candidate,scope:spec.scope,path,session:session.id,change}
  for(const [name,build,goal,hash] of [['before',prior,before,spec.baseHash],['after',engine.build,after,spec.hash]]){
    const web=await site(build.pub)
    const p=await engine.browser.page(web.origin)
    let step='open'
    try{
      await openForm(p,web,1,session)
      const trace=[]
      for(const [i,action] of actions.entries()){
        step=`action-${i}`
        trace.push(await perform(p,action))
      }
      step='postcondition'
      const observed=await observe(p,goal)
      assert.deepEqual(p.state.errors,[])
      await p.shot(name)
      evidence[name]={hash,observed,trace,generation:p.state.targetId}
      json('observations',evidence)
      if(name==='after'){
        assert.deepEqual(observed.route,evidence.before.observed.route)
        assert.notEqual(observed[change],evidence.before.observed[change])
        fs.writeFileSync(`${output}/scenario-passed`,'custom')
      }
    }catch(e){
      await p.shot(`${name}-failure`).catch(()=>{})
      fs.writeFileSync(`${output}/scenario-failed`,`live-${name}-${step}`)
      throw e
    }finally{await p.close();await web.close()}
  }
}
export async function trial(engine,spec){
  const {path,before,after,replace:[old,next],actions=[],change}=spec
  assert(before.selector&&before.selector===after.selector)
  const v=await engine.open(1)
  const source=v.files.get(path).source
  assert.equal(source.split(old).length,2)
  const edit=source.replace(old,()=>next)
  const prepare=async p=>{
    for(const action of actions)await perform(p,action)
    await select(p)
    await delay(500)
  }
  await prepare(v.p)
  const original=await state(v.p)
  const initial=await observe(v.p,before)
  await v.p.shot('before')
  const generation=v.p.state.targetId
  const candidate=`${output}/candidate.tsx`
  const start=performance.now()
  fs.writeFileSync(candidate,edit)
  const revision=await engine.edit(1,path,fs.readFileSync(candidate,'utf8'),{revision:0})
  assert.equal(revision.mode,'hot',JSON.stringify(revision))
  const visible=await observe(v.p,after)
  const ms=performance.now()-start
  assert.notEqual(initial[change],visible[change])
  assert.deepEqual(initial.route,visible.route)
  assert.equal(v.p.state.targetId,generation)
  assert.equal(v.p.state.navigations,1)
  assert.deepEqual(await state(v.p),original)
  await v.p.shot('live')
  const ordinary=await engine.compile(v.files,false)
  const web=await site(ordinary.pub)
  const p=await engine.browser.page(web.origin)
  try{
    await openForm(p,web,1,v.session)
    await fill(p,1)
    await prepare(p)
    assert.deepEqual(await observe(p,after),visible)
    await p.shot('ordinary')
    const x=Math.floor(visible.x),y=Math.floor(visible.y)
    const pixels=compare('live','ordinary',{x,y,w:Math.ceil(visible.width),h:Math.ceil(visible.height)})
    const result={path,ms,initial,visible,original,generation,revision,pixels,ordinaryMs:ordinary.bundleMs}
    json('trial',result)
    console.log(result)
    assert.equal(pixels.regionDifferent,0)
    assert.deepEqual(p.state.errors,[])
    assert.deepEqual(v.p.state.errors,[])
  }finally{await p.close();await web.close()}
}
