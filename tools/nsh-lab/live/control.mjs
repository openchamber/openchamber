import fs from 'node:fs'
import net from 'node:net'
import {output as defaultOutput} from './engine.mjs'
import {randomUUID,createHmac,createHash} from 'node:crypto'
import {state,recoverThaw} from './form.mjs'
import {workLeaseProof} from './lease-wire.mjs'

const recoveryId=value=>value===String(value)&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(value)

async function syncPath(path,directory=false){
  const {O_RDONLY,O_NOFOLLOW,O_DIRECTORY}=fs.constants
  const fd=await fs.promises.open(path,O_RDONLY|O_NOFOLLOW|(directory?O_DIRECTORY:0))
  try{await fd.sync()}finally{await fd.close()}
}

async function publishTerminal({run,leaseId,host,owner,candidate,socket},written){
  // Reopen the final inodes after all result renames. IDs belong only to
  // this serve; receipt replays from older leases never enter this list.
  if(written.length){
    const folder=`${run}/requests`
    for(let i=0;i<written.length;i+=4){
      const group=written.slice(i,i+4).flatMap(id=>[
        syncPath(`${folder}/${id}.tsx`),syncPath(`${folder}/${id}.json`)
      ])
      const failed=(await Promise.allSettled(group)).find(r=>r.status==='rejected')
      if(failed)throw failed.reason
    }
    await syncPath(folder,true)
    await syncPath(run,true)
  }
  const file=`${run}/terminal-${leaseId}.json`
  const pending=`${run}/terminal-${leaseId}.pending`
  const data={schema:1,state:'drained',leaseId,host,owner,run,candidate,socket}
  const fd=await fs.promises.open(pending,'wx',0o600)
  try{
    await fd.writeFile(JSON.stringify(data))
    await fd.sync()
  }finally{await fd.close()}
  // The blocker must survive a crash even if the final link does too.
  await syncPath(run,true)
  fs.linkSync(pending,file)
  try{
    await syncPath(run,true)
    // Commit point. A lost unlink can only leave the receipt blocked.
    fs.unlinkSync(pending)
  }catch(error){
    // Never remove pending on failure. Even if rollback fails, readers
    // reject a terminal whose generation still has a pending name.
    try{fs.unlinkSync(file)}
    catch(rollback){throw new AggregateError([error,rollback],'Terminal publication and rollback failed')}
    throw error
  }
}

export async function serve(engine,seconds,parkSeconds,lease={}) {
  const output=lease.run??defaultOutput
  const owner=lease.owner??process.env.NSH_LAB_LIVE_OWNER
  const socket=`${process.env.SCRATCH}/${randomUUID().slice(0,12)}.sock`
  const control=`${output}/live.json`
  const marker={socket,run:output,owner,versions:engine.versions.size,candidate:engine.meta.candidate,source:engine.meta.source,host:lease.host}
  if(lease.run)marker.leaseId=randomUUID()
  let published=false,drainFailed=false
  let stop
  const done=new Promise(resolve=>{stop=resolve})
  let timeout,closing=false
  const requests=new Set()
  const written=[]
  let expires=Date.now()+seconds*1000
  function idle(renew=false){
    if(renew)expires=Date.now()+seconds*1000
    clearTimeout(timeout)
    if(!closing)timeout=setTimeout(()=>{
      if(active.size&&!closing){timeout=setTimeout(()=>idle(),250);return}
      stop()
    },Math.max(0,expires-Date.now()))
  }
  const active = new Set()
  const parking=new Map()
  let prepareAfter=0
  const sweep=parkSeconds && setInterval(()=>{
    for(const v of engine.versions.values()){
      if(v.cold||v.parked||v.locked||v.quarantine||active.has(v.i))continue
      const elapsed=Date.now()-v.lastUse
      const low=Number(fs.readFileSync('/proc/meminfo','utf8').match(/MemAvailable:\s+(\d+)/)[1])<16*1024*1024
      if(elapsed<Math.min(15000,parkSeconds*1000))continue
      const evict=low||elapsed>=parkSeconds*1000
      if(v.frozen&&!evict)continue
      const task=(evict?engine.park(v.i):engine.freeze(v.i)).catch(e=>{
        console.warn('Kept active',v.i,e.message)
        v.lastUse=Date.now()
      }).finally(()=>parking.delete(v.i))
      parking.set(v.i,task)
    }
    if(!lease.run&&engine.canWarm&&!engine.warm&&Date.now()>prepareAfter&&[...engine.versions.values()].some(v=>v.parked&&v.build===engine.build)){
      const pending=engine.prewarm()
      const owner=engine.warm
      pending.catch(e=>{
        console.warn('Prewarm unavailable:',e.message)
        if(engine.warm===owner)engine.warm=null
        prepareAfter=Date.now()+60000
      })
    }
  },1000)
  const clients = new Set()
  const describe=async v=>{
    const version={
    version:v.i,session:v.session.id,form:v.formId,revision:v.revision,generation:v.p?.state.targetId,
    parked:!!v.parked,quarantined:!!v.quarantine,thawRecovery:v.thawFailure?.spent?undefined:v.thawFailure?.attempt,errors:v.p?.state.errors,files:Object.fromEntries([...v.files].map(([file,r])=>[file,r.digest])),
    cold:v.cold,frozen:!!v.frozen,state:v.cold?null:v.parked?.current??v.frozen?.current??await state(v.p),
    }
    if(lease.run&&v.p){
      version.context=v.p.state.browserContextId
      version.sidebar=await v.p.eval(`document.body.innerText.match(/NSH lab [a-f0-9-]+/g)??[]`)
    }
    version.formText=v.p?await v.p.eval(`document.querySelector('[data-testid="composer-live-form-surface"]')?.innerText`):null
    return version
  }
  async function checked(v,frame){
    const version=await describe(v)
    if(v.recovered){
      const proof=await engine.verifyRecovered(v)
      if(frame&&frame.seq!==proof.seq)throw Error('Input changed during capture. Request a fresh frame.')
      if(frame&&(frame.changes!==proof.changes||frame.mounts!==proof.mounts))return null
      version.state=proof.current
    }
    return version
  }
  async function handle(r) {
    if(r.command==='status'){
      await Promise.all(parking.values())
      const pages=[...engine.versions.values()].sort((a,b)=>a.i-b.i)
      if(pages.some(v=>active.has(v.i)||v.locked))throw Error('Version busy')
      for(const v of pages)active.add(v.i)
      try{
        const versions=[]
        for(const v of pages){
          let version
          try{version=await checked(v)}
          catch(error){
            if(!v.quarantine)throw error
            version=await describe(v)
          }
          if(r.expectedWorkRevision!==undefined&&version.thawRecovery)
            version.homeOffer=await recoverThaw(v,v.thawFailure,{offer:true}).catch(()=>null)
          versions.push(version)
        }
        if(r.expectedWorkRevision!==undefined&&engine.get(1).revision!==r.expectedWorkRevision)
          throw Error('Work revision changed during status')
        return {versions}
      }finally{for(const v of pages)active.delete(v.i)}
    }
    if(r.command==='dispose' && r.version==null) {
      if(active.size)throw Error('Request in progress')
      return {stop:true}
    }
    const v=engine.get(r.version)
    const recovering=r.command==='resume'&&r.recover_thaw!=null
    if(r.confirm_home!=null&&(!recovering||!recoveryId(r.confirm_home)))throw Error('Invalid Home confirmation')
    if(recovering&&(!v.quarantine||!v.thawFailure||v.thawFailure.spent||r.recover_thaw!==v.thawFailure.attempt))
      throw Error('Stale thaw recovery')
    if(v.quarantine&&!recovering&&r.command!=='dispose')throw Error('Unverified page. Check status before retrying.')
    if(r.command==='touch'){
      const current=v.view?.identity
      if(!v.view?.ready||!v.view.valid()||current.candidate!==r.candidate||current.generation!==r.generation||current.origin!==r.origin)
        throw Error('Unknown view generation or origin')
      idle(true)
      return {generation:current.generation,expires}
    }
    if(active.has(v.i))throw Error('Version busy')
    active.add(v.i)
    try {
      await parking.get(v.i)
      if(recovering){
        await engine.recoverThaw(v.i,r.confirm_home)
        return {version:await checked(v)}
      }
      if(r.command==='dispose') {
        await engine.dispose(v.i)
        return {disposed:v.i,stop:engine.versions.size===0}
      }
      let result
      if(r.command==='park'){
        if(!v.parked&&!v.cold)await engine.park(v.i)
        return {version:await describe(v)}
      }
      if((r.command==='edit'||r.expectedWorkRevision!==undefined)&&
        (r.expectedWorkRevision??r.revision)!==v.revision)
        throw Error(`Stale revision ${r.expectedWorkRevision??r.revision}; expected ${v.revision}`)
      if(['click','type'].includes(r.command)&&(!v.p||r.generation!==v.p.state.targetId||r.revision!==v.revision))throw Error('Stale page or revision; refresh status')
      if(v.cold)await engine.open(v.i)
      else if(v.parked)await engine.resume(v.i)
      else if(v.frozen)await engine.thaw(v.i)
      if(r.command==='resume')return {version:await checked(v),phases:v.phases}
      if(r.command==='view'){
        const {publish}=await import('./view.mjs')
        const result=await publish(engine,v,r,lease,()=>!closing&&engine.versions.get(v.i)===v)
        idle(true)
        return result
      }
      if(r.command==='edit') {
        if(v.view)throw Error('Immutable interactive view. Create a new preview run for edits.')
        // A separate DOM read can land inside the next remount, after verification.
        const before=v.recovered?(await engine.verifyRecovered(v))?.current:await state(v.p)
        if(!before)throw Error('Cannot verify the pre-edit state')
        const edit=await engine.edit(v.i,r.file,r.source,{revision:r.revision??undefined,reload:r.reload})
        result={...edit,before}
        if(edit.mode==='reload-required')return {...result,ok:false}
        if(edit.mode!=='unchanged') {
          const dest=`${output}/versions/${v.i}/${r.file}`
          fs.mkdirSync(dest.slice(0,dest.lastIndexOf('/')),{recursive:true})
          fs.writeFileSync(dest,r.source)
          fs.appendFileSync(`${output}/edits.jsonl`,JSON.stringify(edit)+'\n')
        }
      } else if(r.command==='shot') {
        const file=`v${v.i}-r${v.revision}-${Date.now()}`
        const path=`${output}/${file}.png`
        try{
          for(let n=0;n<2;n++){
            const frame=v.recovered&&await engine.verifyRecovered(v)
            await v.p.shot(file,output)
            const version=await checked(v,frame)
            if(version)return {path,version}
            fs.rmSync(path,{force:true})
          }
          throw Error('Field changed during both captures')
        }catch(error){fs.rmSync(path,{force:true});throw error}
      } else if(r.command==='click')await v.p.click(r.selector)
      else if(r.command==='type')await v.p('Input.insertText',{text:r.text})
      else throw Error('Unknown request')
      return {...result,version:await checked(v)}
    } finally {if(!recovering)v.lastUse=Date.now();active.delete(v.i)}
  }
  async function apply(r){
    if(r.command!=='edit'||!r.request_id)return {ok:true,...await handle(r)}
    const id=r.request_id
    if(!/^(?:[a-f0-9]{32}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/.test(id))throw Error('Invalid request ID')
    const folder=`${output}/requests`
    fs.mkdirSync(folder,{recursive:true,mode:0o700})
    const target=`${folder}/${id}.json`
    const draft=`${folder}/${id}.tsx`
    const identity={requestId:id,run:output,candidate:engine.meta.candidate,version:r.version,revision:r.revision,file:r.file,reload:!!r.reload,sourceHash:createHash('sha256').update(r.source).digest('hex')}
    if(fs.existsSync(target)){
      const previous=JSON.parse(fs.readFileSync(target))
      if(Object.keys(identity).some(k=>previous[k]!==identity[k]))throw Error('Request ID already bound to a different edit')
      if(previous.result)return previous.result
      throw Error(previous.owner===owner?'Request pending':'Request interrupted; restore the saved draft with a new ID')
    }
    const publish=(status,result)=>{
      fs.writeFileSync(target+'.tmp',JSON.stringify({...identity,owner,draft,status,result}))
      fs.renameSync(target+'.tmp',target)
    }
    try{
      fs.writeFileSync(draft+'.tmp',r.source)
      fs.renameSync(draft+'.tmp',draft)
      publish('pending')
      if(lease.run)written.push(id)
    }catch(e){drainFailed=true;throw e}
    let result
    try{result={ok:true,...await handle(r),requestId:id}}
    catch(e){result={ok:false,error:e.message,requestId:id}}
    const applied=engine.versions.get(r.version)?.revision===r.revision+1&&engine.versions.get(r.version)?.files.get(r.file)?.digest===identity.sourceHash
    try{publish(result.ok?'committed':applied?'interrupted':'rejected',result)}
    catch(e){drainFailed=true;throw e}
    return result
  }
  const server=net.createServer(client=>{
    if(closing)return client.destroy()
    clients.add(client)
    client.on('error',()=>client.destroy())
    client.on('close',()=>clients.delete(client))
    client.setEncoding('utf8')
    let data=''
    let authenticated=false
    let expectedWorkRevision
    client.on('data',chunk=>{
      if(closing)return client.destroy()
      data+=chunk
      if(data.length>4*1024*1024)return client.destroy()
      if(!data.includes('\n'))return
      if(!authenticated){
        let identity
        try{identity=JSON.parse(data)}catch{return client.destroy()}
        if(identity?.run!==output||!(/^[a-f0-9]{64}$/).test(identity.challenge)||identity.candidate!==engine.meta.candidate)return client.destroy()
        const bound=Object.hasOwn(identity,'leaseId')
        const mac=bound?workLeaseProof(marker,identity):role=>createHmac('sha256',owner).update(role+identity.challenge).digest('hex')
        if(!mac)return client.destroy()
        if(bound)expectedWorkRevision=identity.revision
        authenticated=mac('client')
        client.write(JSON.stringify({proof:mac('server')})+'\n')
        data=''
        return
      }
      client.pause()
      if(closing)return client.destroy()
      const task=(async()=>{
        let result
        try {
          const request=JSON.parse(data)
          if(request.proof!==authenticated)throw Error('Invalid client proof')
          delete request.expectedWorkRevision
          if(expectedWorkRevision!==undefined){
            const status=request.command==='status'&&request.version===undefined
            const recover=request.command==='resume'&&recoveryId(request.recover_thaw)
            if(!status&&(request.version!==1||(!recover&&!['edit','shot'].includes(request.command))||
              (request.command==='edit'&&request.revision!==expectedWorkRevision)))throw Error('Wrong bound work request')
            if((status||recover)&&(engine.versions.size!==1||active.has(1)||engine.get(1).revision!==expectedWorkRevision))
              throw Error('Stale or busy work revision')
            request.expectedWorkRevision=expectedWorkRevision
          }
          if(lease.run&&request.command==='resume'&&request.recover_thaw!=null&&expectedWorkRevision===undefined)
            throw Error('Thaw recovery requires the original work lease')
          result=await apply(request)
          if(result.ok&&!['view','status','touch'].includes(request.command))idle(true)
        }
        catch(e){result={ok:false,error:e.message}}
        if(!client.destroyed)await new Promise(resolve=>{
          client.once('close',resolve)
          client.end(JSON.stringify(result)+'\n',resolve)
        })
        if(result.stop)stop()
      })()
      requests.add(task)
      task.then(()=>requests.delete(task),()=>{drainFailed=true;requests.delete(task)})
    })
  })
  await new Promise((resolve,reject)=>server.once('error',reject).listen(socket,resolve))
  if(!lease.run){
    process.once('SIGTERM',stop)
    process.once('SIGINT',stop)
  }
  try {
    fs.writeFileSync(`${output}/live.tmp.json`,JSON.stringify(marker))
    fs.renameSync(`${output}/live.tmp.json`,control)
    published=true
    lease.ready?.(marker)
    console.log('READY',control)
    idle(true)
    await Promise.race([done,lease.cancel??done])
  } finally {
    closing=true
    clearInterval(sweep)
    clearTimeout(timeout)
    // Reject new work immediately, but keep the socket bound while in-flight
    // edits settle: a disconnected socket is also used as a liveness signal.
    for(const c of clients)c.setTimeout(5000,()=>c.destroy())
    try{
      const results=await Promise.allSettled([...requests,...parking.values()])
      if(drainFailed||results.some(r=>r.status==='rejected'))throw Error('Lease drain failed')
      if(published&&lease.run)await publishTerminal(marker,written)
    }finally{
      server.close()
      for(const c of clients)c.destroy()
      if(published&&fs.existsSync(control)){
        const current=JSON.parse(fs.readFileSync(control))
        if(current.socket===socket&&current.owner===owner&&current.leaseId===marker.leaseId)fs.rmSync(control)
      }
    }
  }
}
