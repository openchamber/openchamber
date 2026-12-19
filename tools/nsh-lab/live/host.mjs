import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {Engine,output} from './engine.mjs'
import {defaults,inspect} from './compiler.mjs'
import {serve} from './control.mjs'
import {memory,cpu} from './scale.mjs'

const service=`${output}/service.sock`
const root=process.env.NSH_LAB_SOURCE
const host=randomUUID()
const main=new Engine()
const leases=new Map()
const baseFiles=[...defaults,'packages/nsh/src/ui/work-status-context-section.tsx']
const baseDigest='4857ccdf04d7a4b0142a80b07a637bfe88ef5fc37fb2a4f2d930bc5f3c3adc92'
const buildId=process.env.NSH_LAB_LIVE_OWNER
const verifyRuntime=()=>{
  const id=JSON.parse(execFileSync(process.execPath,['identity.mjs']))
  assert.equal(id.identity,buildId,'Runtime changed while starting')
  return id
}
verifyRuntime()
await Promise.all([import('./custom.mjs'),import('./view.mjs')])
let spare=null,preparing=false,stopping=false,retryAfter=0
const info=()=>({host,leases:leases.size,spare:!!spare,versions:[...leases.values()].reduce((n,e)=>n+e.versions.size,0),cpu:cpu(),memory:memory()})
function takeShell(){
  const clean=spare
  spare=null
  return clean
}
async function stock(){
  if(stopping||preparing)return
  await main.drainShells()
  const demand=[...leases.values()].some(e=>[...e.versions.values()].some(v=>v.parked&&v.build===main.build&&!v.locked))
  const low=Number(fs.readFileSync('/proc/meminfo','utf8').match(/MemAvailable:\s+(\d+)/)[1])<16*1024*1024
  if(!main.canWarm||!demand||low){
    const unused=takeShell()
    if(unused)await main.discardShell(unused)
  }else if(!spare&&Date.now()>=retryAfter){
    preparing=true
    try{
      const shell=await main.prewarm('shared')
      if(!stopping){main.warm=null;spare=shell}
    }catch(e){
      main.warm=null
      retryAfter=Date.now()+60000
      throw e
    }finally{preparing=false}
  }
}
const read=f=>JSON.parse(fs.readFileSync(f))
const fileSource=(dir,file)=>{
  const target=path.resolve(dir,file)
  assert(/^packages\/nsh\/src\/(?:[\w-]+\/)*[\w.-]+\.tsx$/.test(file),`Unsupported shared delta: ${file}`)
  assert(fs.existsSync(target)&&fs.realpathSync(target)===target&&fs.statSync(target).isFile(),`Missing or deleted shared input: ${file}`)
  return fs.readFileSync(target,'utf8')
}
async function attach(r,client,cancel){
  const {run,owner,source,candidate,args}=r
  assert(r.engine===buildId,'Different live engine. Stop the empty host and restart.')
  assert(path.isAbsolute(run)&&path.isAbsolute(source)&&fs.realpathSync(run)===run)
  assert(run.endsWith('/adapters/live')&&fs.readFileSync(`${run}/live-owner`,'utf8')===owner,'Bad run owner')
  assert(!leases.has(run),'Run busy')
  const receipt=read(path.resolve(run,'../../result.json'))
  assert(receipt.candidate===candidate&&receipt.base.digest===baseDigest,'Incompatible base or candidate')
  assert(['full','delta'].includes(r.mode),'Unknown source mode')
  assert(Array.isArray(r.changes),'Missing delta')
  if(receipt.changed_paths)assert.deepEqual(r.changes.toSorted(),receipt.changed_paths.toSorted())
  const engine=new Engine()
  const id=randomUUID().slice(0,8)
  leases.set(run,engine)
  clearTimeout(idle)
  try{
    const files=new Map(main.files)
    for(const file of new Set([...(args.file??[]),...r.changes])){
      const original=fileSource(root,file)
      assert.equal(fileSource(r.baseSource,file),original,`Different base: ${file}`)
      if(!files.has(file))files.set(file,inspect(file,original))
    }
    const initialFiles=new Map(files)
    for(const file of r.changes){
      const updated=inspect(file,fileSource(source,file))
      const b=files.get(file)
      const delta=await main.compiler.delta(b,b,updated)
      assert(!delta.reload,`Unsupported shared delta ${file}: ${delta.reload}. Use dedicated serve with full input.`)
      initialFiles.set(file,updated)
    }
    const build=files.size===main.files.size?main.build:await main.compile(files,true)
    engine.inputHashes=Object.fromEntries(r.changes.map(file=>[file,initialFiles.get(file).digest]))
    Object.assign(engine,{build,files,initialFiles,shared:true,out:run,browser:main.browser,compiler:main.compiler,
      takeShell:build===main.build?takeShell:null,compile:main.compile.bind(main),identify:i=>`${id}-${i}`,actions:args.scenario?.actions,
      meta:{candidate,source,base:receipt.base.label,host,build:path.basename(build.dir),mode:r.mode}})
    fs.writeFileSync(`${run}/base.json`,JSON.stringify(engine.meta))
    const admission=await Promise.allSettled(Array.from({length:args.versions},(_,i)=>args.lazy?engine.reserve(i+1):engine.open(i+1)))
    for(const result of admission)if(result.status==='rejected')throw result.reason
    if(client.destroyed)return
    await serve(engine,args.idle_seconds,args.park_seconds,{run,owner,host,cancel,ready(){
      client.write(JSON.stringify({ok:true,ready:true})+'\n')
    }})
  }finally{
    try{
      await engine.cleanup({host,run,browser:main.browser,build:main.build})
    }finally{
      leases.delete(run)
      if(!leases.size&&!stopping)reset()
    }
  }
}
await main.start(baseFiles)
fs.writeFileSync(`${output}/runtime.json`,JSON.stringify(verifyRuntime()))
let stocking
const timer=setInterval(()=>{
  if(!stocking)stocking=stock().catch(e=>console.warn('Shell unavailable',e.message)).finally(()=>{stocking=null})
},500)
let shutdown,idle
const stopped=new Promise(resolve=>{shutdown=resolve})
function reset(){
  clearTimeout(idle)
  if(!leases.size)idle=setTimeout(shutdown,120000)
}
const pending=new Set(),clients=new Set()
const server=net.createServer(client=>{
  clients.add(client)
  const cancel=new Promise(resolve=>client.once('close',()=>{clients.delete(client);resolve()}))
  client.on('error',()=>client.destroy())
  client.setEncoding('utf8')
  let data=''
  client.on('data',chunk=>{
    data+=chunk
    if(data.length>2**20)return client.destroy()
    if(!data.includes('\n'))return
    client.removeAllListeners('data')
    const task=(async()=>{
      try{
        const r=JSON.parse(data)
        if(r.command==='identity'){
          client.end(JSON.stringify({ok:true,identity:buildId})+'\n')
          return
        }
        if(r.command==='stop-host'){
          assert(!leases.size,'Host has active runs')
          server.close()
          shutdown()
        }else if(r.command==='attach'){
          assert(!stopping,'Host is stopping')
          await attach(r,client,cancel)
        }else assert.equal(r.command,'host-status')
        if(!client.destroyed)client.end(JSON.stringify({ok:true,closed:true,...info()})+'\n')
      }catch(e){if(!client.destroyed)client.end(JSON.stringify({ok:false,error:e.message})+'\n')}
    })()
    pending.add(task)
    task.finally(()=>pending.delete(task))
  })
})
fs.rmSync(service,{force:true})
server.listen(service,()=>console.log('HOST READY',host))
reset()
for(const s of ['SIGTERM','SIGINT'])process.once(s,shutdown)
await stopped
stopping=true
server.close()
clearInterval(timer)
await stocking
if(spare)main.warm=Promise.resolve(takeShell())
clearTimeout(idle)
for(const client of clients)client.destroy()
await Promise.allSettled(pending)
clearTimeout(idle)
await main.close()
