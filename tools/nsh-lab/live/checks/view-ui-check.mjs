import assert from 'node:assert/strict'
import fs from 'node:fs'
import {fill,verify,state} from '../form.mjs'
export async function exercise(p,view){
  const info=view.identity
  const prefix='[data-testid="composer-live-form-'
  const toggle=prefix+'toggle"]'
  const expanded=`document.querySelector('${toggle}')?.getAttribute('aria-expanded')`
  if(await p.eval(expanded)==='false')await p.click(toggle)
  await p.wait(`${expanded}==='true'`,3000)
  await p.click(toggle)
  await p.wait(`${expanded}==='false'`,3000)
  await p.click(toggle)
  await p.wait(`${expanded}==='true'`,3000)
  const value=await fill(p,info.runId.slice(0,6))
  verify(await state(p),{id:info.session},value)
  await p.click(prefix+'step-0"]')
  await p.wait(`document.querySelector('${prefix}q0-option-0"]')?.getAttribute('aria-checked')==='true'`,3000)
  await p.click(prefix+'step-1"]')
  await p.wait(`document.querySelector('${prefix}q1"] textarea')?.value===${JSON.stringify(value)}`,3000)
  await p.click('[data-testid="context-panel"] [role="button"][aria-label="Choose sections"]')
  await p.wait(`document.body.innerText.includes('Panel sections')`,3500)
  await p.shot(info.runId+'-menu',info.run+'/adapters/live')
  for(const type of ['keyDown','keyUp'])await p('Input.dispatchKeyEvent',{type,key:'Escape',code:'Escape',windowsVirtualKeyCode:27})
  await p.wait(`!document.body.innerText.includes('Panel sections')`,3500)
  const next=await state(p)
  assert.equal(next.value,value)
  assert.equal(next.session,info.session)
  const denied=await p.eval(`Promise.all(['/api/config/settings','/api/session','/api/form'].map(async path=>(await fetch(path,{method:'POST',body:'{}'})).status))`)
  assert.deepEqual(denied,[403,403,403])
  await p.shot(info.runId+'-form',info.run+'/adapters/live')
  fs.writeFileSync(info.run+'/adapters/live/interaction.json',JSON.stringify({
    runId:info.runId,candidate:info.candidate,expand:true,collapse:true,draft:true,stepNavigation:true,menu:true,writeResponses:denied
  }))
}
