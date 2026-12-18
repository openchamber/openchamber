import fs from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'

export async function until(read, label, ms = 30000) {
  const end = Date.now() + ms
  do {
    const value = await read()
    if (value) return value
    await delay(70)
  } while (Date.now() < end)
  throw Error(`Timeout: ${label}`)
}

export async function chrome() {
  const version = await (await fetch(`http://127.0.0.1:${process.env.CDP}/json/version`)).json()
  const ws = new WebSocket(version.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject })
  const pending = new Map(), pages = new Map()
  let next = 0
  ws.onmessage = event => {
    const msg = JSON.parse(event.data)
    const cb = pending.get(msg.id)
    if (cb) { cb(msg); return }
    const state = pages.get(msg.sessionId)
    if (!state) return
    if (msg.method === 'Page.frameNavigated' && !msg.params.frame.parentId) state.navigations++
    if (msg.method === 'Runtime.exceptionThrown') {
      const e = msg.params.exceptionDetails
      state.errors.push(e.exception?.description ?? e.text)
    }
    if (msg.method === 'Runtime.consoleAPICalled' && ['error', 'assert'].includes(msg.params.type)) {
      state.errors.push(msg.params.args.map(a => a.description ?? a.value).join(' '))
    }
    if (msg.method === 'Page.javascriptDialogOpening') {
      void call('Page.handleJavaScriptDialog', { accept: true }, msg.sessionId).catch(() => {})
    }
  }
  ws.onclose = () => { for (const cb of pending.values()) cb({error:{message:'browser closed'}}) }
  function call(method, params = {}, sessionId) {
    return new Promise((resolve, reject) => {
      const id = ++next
      const timer = setTimeout(() => { pending.delete(id); reject(Error(`CDP ${method} timed out`)) }, 60000)
      pending.set(id, msg => {
        pending.delete(id)
        clearTimeout(timer)
        if (msg.error) reject(Error(`${method}: ${msg.error.message}`))
        else resolve(msg.result)
      })
      ws.send(JSON.stringify({ id, method, params, sessionId }))
    })
  }
  async function page(origin,checkpoint,contexts) {
    const {browserContextId} = await call('Target.createBrowserContext', {disposeOnDetach:true})
    contexts?.add(browserContextId)
    try{
    const {targetId} = await call('Target.createTarget', {url:'about:blank', browserContextId, newWindow:true})
    const {sessionId} = await call('Target.attachToTarget', {targetId, flatten:true})
    const p = (method, params) => call(method, params, sessionId)
    p.state = { errors:[], navigations:0, browserContextId, targetId }
    pages.set(sessionId, p.state)
    p.close = async () => {
      try{await call('Target.disposeBrowserContext', {browserContextId})}
      catch(error){
        const {browserContextIds}=await call('Target.getBrowserContexts')
        if(browserContextIds.includes(browserContextId))throw error
      }
      pages.delete(sessionId)
    }
    p.eval = async expression => {
      const r = await p('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true,userGesture:true})
      if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)
      return r.result.value
    }
    p.wait = (expression,ms) => until(() => p.eval(expression), expression,ms)
    p.shot = async (file,output=process.env.NSH_LAB_RUN) => {
      const {data} = await p('Page.captureScreenshot',{format:'png'})
      fs.writeFileSync(`${output}/${file}.png`, Buffer.from(data,'base64'))
    }
    p.click = async selector => {
      const at = await p.wait(`(()=>{const el=document.querySelector(${JSON.stringify(selector)}); if(!el)return;const r=el.getBoundingClientRect();return r.width && r.height && {x:r.left+r.width/2,y:r.top+r.height/2}})()`, 12000)
      for (const type of ['mouseMoved','mousePressed','mouseReleased']) {
        await p('Input.dispatchMouseEvent',{...at,type,button:type==='mouseMoved'?'none':'left',buttons:type==='mousePressed'?1:0, clickCount:1})
      }
    }
    p.navigate = async url => {
      const r = await p('Page.navigate',{url})
      assert(!r.errorText,r.errorText)
      await p.wait(`location.href===${JSON.stringify(url)} && document.readyState==='complete'`)
    }
    await p('Runtime.enable')
    await p('Page.enable')
    await p('Emulation.setFocusEmulationEnabled',{enabled:true})
    await p('Emulation.setDeviceMetricsOverride',{width:1360,height:850,deviceScaleFactor:1,mobile:false})
    const conn = JSON.stringify({server:origin,project:process.env.PROJECT,token:''})
    const bootstrap=await p('Page.addScriptToEvaluateOnNewDocument',{source:`if (window===top && location.origin===${JSON.stringify(origin)}) {
      localStorage.setItem('themeMode','light')
      window.__ocCheckpoint=${JSON.stringify(checkpoint??null)}
      for(const id of ['dev.openchamber.nsh.testbuild','openchamber.nsh.testbuild'])
        localStorage.setItem('nsh:'+id+':openchamber.nsh.testbuild.connection',${JSON.stringify(conn)})
    }`})
    p.state.bootstrap=bootstrap.identifier
    return p
    }catch(e){
      await call('Target.disposeBrowserContext',{browserContextId})
      throw e
    }
  }
  return {version:version.Browser,call,page,close:()=>ws.close()}
}
