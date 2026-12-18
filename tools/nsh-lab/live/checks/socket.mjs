import {serveClient} from './client.mjs'
import {createHash,randomUUID} from 'node:crypto'
import {registerHooks} from 'node:module'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

// Load the unmodified controller and replace only its unavailable dependencies.
const mocks=new Map([
  ['./engine.mjs','export const output=null'],
  ['./form.mjs','export const state=p=>p.read(),recoverThaw=()=>{throw Error("unexpected recovery")}'],
  ['./lease-wire.mjs','export const workLeaseProof=()=>{throw Error("unexpected bound call")}']
])
const hooks=registerHooks({resolve(spec,ctx,next){
  if(!mocks.has(spec))return next(spec,ctx)
  return {url:'data:text/javascript,'+encodeURIComponent(mocks.get(spec)),shortCircuit:true}
}})
const root=fs.mkdtempSync(path.resolve('probe-'))
process.env.SCRATCH=path.basename(root)
const target='../control.mjs'
const {serve}=await import(target)
hooks.deregister()
const results=[]
try{
  for(const mode of ['remount','action','plain','reload-required','lost-frame','failed-proof','missing-current','failed-after','preapply-action']){
    const run=fs.mkdtempSync(root+'/case-')
    const initial={selection:[3,12,'backward'],value:'synthetic',focused:true}
    const later={...initial,selection:[0,0,'forward']}
    const transient={...initial,selection:[56,56,'forward']}
    let live=initial,checks=0,reads=0,edits=0,applied=0,shots=0
    const p={state:{errors:[],targetId:'test'},eval:async()=>null,
      read(){reads++;return structuredClone(live)},
      async shot(){shots++;throw Error('lost frame')}}
    const v={i:1,revision:1,session:{id:'synthetic'},formId:'form',files:new Map(),p,
      recovered:mode==='plain'?null:{frozen:{current:{selection:[7,7,'forward']}}}}
    const engine={meta:{candidate:'a'.repeat(64)},versions:new Map([[1,v]]),get:()=>v,
      async verifyRecovered(){
        checks++
        if(mode==='failed-proof'||mode==='failed-after'&&applied)throw Error('unverified')
        if(mode==='missing-current')return {}
        const current=structuredClone(live)
        if(!edits&&['remount','reload-required','lost-frame'].includes(mode))live=transient
        return {current,seq:checks}
      },
      async edit(i,file,source){
        edits++
        live=later
        if(mode==='preapply-action')throw Error('New input before apply. Retry the edit.')
        if(mode==='reload-required')return {mode,revision:v.revision,reason:'reload'}
        v.files.set(file,{digest:createHash('sha256').update(source).digest('hex')})
        applied++
        return {revision:++v.revision,mode:'hot'}
      }}
    await serveClient(serve,engine,run,async send=>{
      const request={command:'edit',version:1,file:'sample.tsx',source:'example',revision:1,request_id:randomUUID()}
      const first=await send(request)
      const record=()=>fs.readFileSync(`${run}/requests/${request.request_id}.json`,'utf8')
      const bytes=record(),receipt=JSON.parse(bytes)
      assert.deepEqual(receipt.result,first)
      if(mode==='lost-frame'){
        const shot=await send({command:'shot',version:1})
        assert(!shot.ok&&shots===1)
      }
      live={...initial,selection:[6,6,'forward']}
      assert.deepEqual(await send(request),first)
      assert.equal(record(),bytes)
      assert(!(await send({...request,source:'conflict'})).ok)
      assert.equal(record(),bytes)
      const denied=['failed-proof','missing-current'].includes(mode)
      const interrupted=mode==='failed-after'
      const rejected=denied||['preapply-action','reload-required'].includes(mode)
      assert.equal(edits,denied?0:1)
      assert.equal(applied,rejected?0:1)
      assert.equal(receipt.status,rejected?'rejected':interrupted?'interrupted':'committed')
      assert.equal(first.ok,!rejected&&!interrupted)
      if(denied||interrupted||mode==='preapply-action')assert(!('before' in first))
      else assert.deepEqual(first.before,initial,`${mode}: ${JSON.stringify(first.before)}`)
      if(first.ok)assert.deepEqual(first.version.state,later)
      if(mode==='plain')assert(checks===0&&reads===2)
      if(mode==='reload-required')assert(reads===0)
      results.push({mode,checks,reads,edits,applied,shots,status:receipt.status,before:first.before?.selection})
    })
  }
  fs.writeFileSync('socket.json',JSON.stringify(results,null,2))
  console.log('Passed',results.length)
}finally{fs.rmSync(root,{recursive:true,force:true})}
