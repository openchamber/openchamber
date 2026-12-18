import assert from 'node:assert/strict'
import {Engine,json} from './engine.mjs'
import {site,fixture} from './site.mjs'
import {openForm,fill,verify,state} from './form.mjs'

// Use a clean throwaway context for the positive control. A real preview is
// never permitted to inherit another preview's origin or storage partition.
const e=new Engine()
const pages=[],sites=[]
try{
  await e.start()
  const a=await site(e.build.pub),b=await site(e.build.pub)
  sites.push(a,b)
  const p=await e.browser.page(a.origin)
  pages.push(p)
  const session=await fixture(401)
  await p('Page.addScriptToEvaluateOnNewDocument',{source:`if(window===top){
    const instantiate=WebAssembly.instantiate
    WebAssembly.instantiate=async(m,imports)=>{
      const result=await instantiate(m,imports)
      if(!window.__module&&m instanceof WebAssembly.Module&&WebAssembly.Module.imports(m).some(x=>x.module==='nsh_browser')){
        window.__module=m
        window.__instance=result
        window.__imports=imports
      }
      return result
    }
  }else if(location.search==='?module-check'){
    window.stop()
    let port
    window.onmessage=e=>{
      if(e.source!==parent)return
      if(e.data?.install)port=e.ports[0]
      else port?.postMessage(e.data.module instanceof WebAssembly.Module?'module':'other')
    }
    window.onmessageerror=()=>port?.postMessage('messageerror')
  }`})
  await openForm(p,a,401,session)
  const text=await fill(p,401)
  verify(await state(p),session,text)
  const trace=await p.eval(`(async()=>{
    const mod=window.__module
    if(!mod)throw Error('NSH WebAssembly.Module was not captured')
    const kinds=WebAssembly.Module.imports(mod).map(x=>x.kind)
    const isolated=Object.fromEntries(Object.entries(window.__imports).map(([name,items])=>[name,{...items}]))
    const primary=window.__instance
    const shared=await WebAssembly.instantiate(mod,isolated)
    const memory=Object.values(shared.exports).find(v=>v instanceof WebAssembly.Memory)
    const live=Object.values(primary.exports).find(v=>v instanceof WebAssembly.Memory)
    if(memory===live)throw Error('Shared memory')
    const test=new Uint8Array(memory.buffer),original=new Uint8Array(live.buffer)
    const before=original[0]
    test[0]=before^255
    const canary=original[0]===before&&test[0]!==before
    const send=async origin=>{
      const frame=document.createElement('iframe')
      frame.style.display='none'
      frame.src=origin+'/?module-check'
      const loaded=new Promise(ok=>frame.onload=ok)
      document.body.append(frame)
      await Promise.race([loaded,new Promise(ok=>setTimeout(ok,500))])
      try{
        const channel=new MessageChannel()
        const result=new Promise(ok=>{
          channel.port1.onmessage=ev=>ok(ev.data)
          setTimeout(()=>ok('timeout'),2000)
        })
        frame.contentWindow.postMessage({install:true},origin,[channel.port2])
        frame.contentWindow.postMessage({module:mod},origin)
        return await result
      }catch(e){return e.name}
      finally{frame.remove()}
    }
    return {bytes:memory.buffer.byteLength,imports:[...new Set(kinds)],canary,
      distinct:shared!==primary&&memory!==live,
      sameOrigin:await send(location.origin),otherOrigin:await send(${JSON.stringify(b.origin)})}
  })()`)
  json('module',trace)
  console.log(trace)
  assert(trace.distinct&&trace.canary)
  assert.equal(trace.sameOrigin,'module')
  assert.equal(trace.otherOrigin,'messageerror')
  verify(await state(p),session,text)
}finally{
  await Promise.allSettled(pages.map(p=>p.close()))
  await Promise.allSettled(sites.map(s=>s.close()))
  await e.close()
}
