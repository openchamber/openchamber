import assert from 'node:assert/strict'
import fs from 'node:fs'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {Compiler,defaults,inspect,incremental} from './compiler.mjs'
import {publication,site,fixture,forms,removeFixture} from './site.mjs'
import {openForm,fill,state,verify,hot,checkpoint,restore,select,recoverThaw,coldRead,cleanColdFailure} from './form.mjs'
import {chrome} from './browser.mjs'
import {admitCatalogPage} from './catalog-readiness.mjs'

const exec=promisify(execFile)
const env=process.env
const scratch=env.SCRATCH
export const output=env.NSH_LAB_RUN
export const now=()=>performance.now()
export const json=(file,data)=>fs.writeFileSync(`${output}/${file}.json`,JSON.stringify(data,null,2))
const loss='Full reload creates a fresh Wasm instance. Focus, selection and any unsaved fields may be lost.'
let sequence=0

export class Engine {
  versions = new Map()
  contexts=new Set()
  removed=new Set()
  retired = new Set()
  closingShells=new Set()
  get canWarm(){
    return !this.browser?.warmDisabled&&!this.browser?.discarding
  }
  async discardShell(shell){
    if(shell.closing)return shell.closing
    if(shell.attempts>=2)throw shell.failure
    this.closingShells.add(shell)
    shell.attempts=(shell.attempts??0)+1
    this.browser.discarding=(this.browser.discarding??0)+1
    shell.closing=this.closeParts(shell)
    try{await shell.closing}
    catch(error){
      shell.failure=error
      if(shell.attempts===2)this.browser.warmDisabled=true
      throw error
    }finally{
      this.browser.discarding--
      delete shell.closing
    }
  }
  async closeParts(shell){
    const results=await Promise.allSettled(['p','web'].map(async key=>{
      if(!shell[key])return
      await shell[key].close()
      shell[key]=null
    }))
    if(!shell.p&&!shell.web)this.closingShells.delete(shell)
    const errors=results.filter(r=>r.status==='rejected').map(r=>r.reason)
    if(errors.length)throw new AggregateError(errors,'Incomplete shell cleanup')
  }
  async drainShells(){
    await Promise.all([...this.closingShells].map(async shell=>{
      if(shell.closing)await shell.closing.catch(()=>{})
      while(this.closingShells.has(shell)&&!(shell.attempts>=2)){
        await this.discardShell(shell).catch(()=>{})
      }
    }))
  }
  async retire(old){
    this.retired.add(old)
    if(old.p){await this.onRetire?.();await old.p.close();old.p=null}
    if(old.web){await old.web.close();old.web=null}
    if(old.build!==this.build)fs.rmSync(old.build.dir,{recursive:true,force:true})
    this.retired.delete(old)
  }
  queue = Promise.resolve()
  async start(files=defaults,instrument=true) {
    const start=now()
    const root=`${scratch}/src`
    await exec('/bin/bash',['./setup.sh',root],{timeout:90000})
    this.compiler=new Compiler(root)
    this.files=new Map(files.map(file=>{
      assert(/^packages\/nsh\/src\/(?:[\w.-]+\/)*[\w.-]+\.tsx$/.test(file)&&!file.includes('..'),'Expected NSH source TSX')
      const record=inspect(file,fs.readFileSync(`${env.NSH_LAB_SOURCE}/${file}`,'utf8'))
      return [file,record]
    }))
    const prepMs=now()-start
    this.build=await this.compile(this.files,instrument)
    this.browser=await chrome()
    this.meta={source:env.NSH_LAB_SOURCE,base:env.NSH_LAB_BASE,candidate:env.NSH_LAB_CANDIDATE,
      prepMs,bundleMs:this.build.bundleMs,chrome:this.browser.version,files:Object.fromEntries([...this.files].map(([f,r])=>[f,{digest:r.digest,slots:r.spans.length}]))}
    json('base',this.meta)
    console.log('base',this.meta)
  }
  compile(files,hot) {
    const task=this.queue.then(async()=>{
      const dir=`${scratch}/build-${++sequence}`
      try {
        const bundleMs=await this.compiler.bundle(files,dir,hot)
        return {pub:publication(dir),dir,bundleMs}
      }catch(e){
        fs.rmSync(dir,{recursive:true,force:true})
        throw e
      }
    })
    this.queue=task.catch(()=>{})
    return task
  }
  async reserve(i) {
    assert(!this.versions.has(i))
    const id=this.identify?.(i)??i
    const v={i,session:await fixture(id),cold:true,base:this.files,files:new Map(this.initialFiles??this.files),revision:0,realmRevision:0,build:this.build}
    this.versions.set(i,v)
    return v
  }
  async open(i) {
    const start=now()
    const v=this.versions.get(i)??await this.reserve(i)
    assert(v.cold && !v.locked)
    const web=await site(this.build.pub,false,this.shared?v.session:null)
    const p=await this.browser.page(web.origin,null,this.contexts).catch(async e=>{await web.close();throw e})
    try {
    Object.assign(v,await openForm(p,web,i,v.session))
    if(this.initialFiles){
      v.realmRevision=0
      for(const [file,record] of v.files){
        const base=v.base.get(file)
        if(record.digest===base.digest)continue
        const delta=await this.compiler.delta(base,base,record)
        if(delta.noop)continue
        assert(delta.code,delta.reload)
        await hot(p,v.realmRevision++,delta.code)
      }
    }
    v.shownMs=now()-start
    v.value=await fill(p,this.identify?.(i)??i)
    await this.prepareScreen(p)
    if(this.actions?.length&&await p.eval(`!!document.querySelector('[data-testid="composer-live-form-q1"] textarea')`))await select(p)
    v.initial=await state(p)
    if(!this.actions?.length)verify(v.initial,v.session,v.value)
    v.readyMs=now()-start
    assert.deepEqual(p.state.errors,[])
    Object.assign(v,{p,web,cold:false,lastUse:Date.now()})
    return v
    }catch(e){
      if(this.shared){
        await p.shot(`open-failure-${i}`,this.out).catch(()=>{})
        console.error('open failed',p.state.errors.slice(0,2),web.denied)
      }
      await p.close();await web.close();throw e
    }
  }
  get(i) {
    const v=this.versions.get(i)
    if (!v) throw Error(`Inactive version: ${i}`)
    return v
  }
  async prepareScreen(p){
    if(!this.actions?.length)return
    const {perform}=await import('./custom.mjs')
    for(const action of this.actions)await perform(p,action)
  }
  async freeze(i){
    const v=this.get(i)
    assert(v.p&&!v.frozen&&!v.locked&&!v.quarantine)
    v.locked=true
    try{
      await this.verifyRecovered(v)
      const saved=await checkpoint(v)
      await v.p('Emulation.setFocusEmulationEnabled',{enabled:false})
      try {
        await v.p('Page.setWebLifecycleState',{state:'frozen'})
        const latest=await checkpoint(v)
        assert.deepEqual(latest.saved,saved.saved)
        assert.deepEqual(latest.current.selection,saved.current.selection)
        v.frozen=saved
        v.recovered=null
      } catch(e){await v.p('Page.setWebLifecycleState',{state:'active'});await v.p('Emulation.setFocusEmulationEnabled',{enabled:true});throw e}
    }finally{v.locked=false}
  }
  async thaw(i){
    const v=this.get(i)
    assert(v.frozen&&!v.locked&&!v.quarantine)
    v.locked=true
    let activated=false
    const attempt=crypto.randomUUID()
    const frozen=v.frozen
    try{
      await restore(v,frozen,async()=>{
        await v.p('Page.setWebLifecycleState',{state:'active'})
        activated=true
        await v.p('Emulation.setFocusEmulationEnabled',{enabled:true})
        assert.equal((await forms(v.session.id))[0]?.id,v.formId,'Pending form changed while inactive')
      },attempt)
      v.frozen=null
      v.lastUse=Date.now()
    }catch(error){
      // The page may already have received input. Never replay the checkpoint
      // over it or expose the unverified page as a ready generation.
      v.quarantine=true
      if(activated){
        v.frozen=null
        if(frozen.current.focused){
          v.thawFailure={attempt,frozen,p:v.p,revision:v.revision,realmRevision:v.realmRevision}
        }
      }
      throw error
    }finally{v.locked=false}
  }
  async verifyRecovered(v){
    const failed=v.recovered
    if(!failed)return
    try{
      assert(v.p===failed.p&&v.revision===failed.revision)
      assert.equal((await forms(v.session.id))[0]?.id,v.formId)
      assert.deepEqual(v.p.state.errors,[])
      return await recoverThaw(v,failed,{verifyOnly:true})
    }catch(error){
      v.quarantine=true
      v.recovered=null
      const next=crypto.randomUUID()
      if(await coldRead(v.p,`(()=>{
        const t=window.__ocThaw
        if(t?.attempt!==${JSON.stringify(failed.attempt)})return false
        t.disarm?.()
        t.attempt=${JSON.stringify(next)}
        t.offer=null
        return true
      })()`,500).catch(()=>false))v.thawFailure={...failed,spent:false,attempt:next}
      throw error
    }
  }
  async recoverThaw(i,home){
    const v=this.get(i),failed=v.thawFailure
    assert(v.quarantine&&failed&&!failed.spent&&!v.locked&&v.p===failed.p&&v.revision===failed.revision)
    v.locked=true
    try{
      assert.equal((await forms(v.session.id))[0]?.id,v.formId)
      assert.deepEqual(v.p.state.errors,[])
      await recoverThaw(v,failed,{home})
      v.recovered=failed
      v.thawFailure=null
      v.quarantine=false
      v.lastUse=Date.now()
    }finally{v.locked=false}
  }
  async park(i) {
    const v=this.get(i)
    assert(!v.locked && !v.parked && !v.quarantine)
    v.locked=true
    try {
      await this.verifyRecovered(v)
      const saved=v.frozen??await checkpoint(v)
      await this.beforeFreeze?.(v)
      if(!v.frozen)await v.p('Page.setWebLifecycleState',{state:'frozen'})
      try {
        const final=await checkpoint(v)
        assert.deepEqual(final.saved,saved.saved,'Draft changed during checkpoint')
        assert.equal(final.current.value,saved.current.value)
        assert.deepEqual(final.current.selection,saved.current.selection)
        v.pending=structuredClone(saved)
        assert.deepEqual(v.pending,saved)
      }catch(e){
        v.frozen=null
        await v.p('Page.setWebLifecycleState',{state:'active'})
        await v.p('Emulation.setFocusEmulationEnabled',{enabled:true})
        throw e
      }
      await v.p.close()
      v.recovered=null
      const web=v.web
      Object.assign(v,{parked:v.pending,pending:null,p:null,web:null,frozen:null})
      await web.close()
    }finally{v.locked=false}
  }
  async prewarm(mode='app'){
    assert(this.canWarm,'Warm pages unavailable after shell cleanup failure')
    if(this.warm)return this.warm
    this.warm=(async()=>{
      const web=await site(this.build.pub,mode)
      let p
      try{
        p=await this.browser.page(web.origin)
        await p('Page.navigate',{url:web.origin+'/'})
        await p.wait('typeof window.__ocRelease==="function"')
        assert.deepEqual(p.state.errors,[])
        return {p,web}
      }catch(e){await this.discardShell({p,web}).catch(()=>this.drainShells());throw e}
    })()
    return this.warm
  }
  async resume(i) {
    const v=this.get(i)
    assert(v.parked && !v.locked)
    v.locked=true
    const phases={},start=now()
    try {
      const shell=this.canWarm&&v.build===this.build&&(this.takeShell?.()??this.warm)
      phases.prewarmed=!!shell
      try{
        await this.restorePage(v,shell,phases,start)
      }catch(e){
        if(!shell||phases.actionsStarted)throw e
        phases.coldRetry=true
        phases.failedWarmMs=now()-start
        await this.restorePage(v,null,phases,start)
      }
    }finally{v.locked=false}
  }
  async restorePage(v,shell,phases,start){
    const i=v.i
    let p,web,recovered,readiness,releaseCatalog
    const queued=now()
    try{
      if(this.shared)releaseCatalog=await admitCatalogPage()
      const queueMs=now()-queued
      if(shell){
        this.warm=null
        ;({p,web}=await shell)
        this.contexts.add(p.state.browserContextId)
        if(this.shared)readiness=web.beginCatalog()
        web.activate(v.session)
      }else{
        assert(!v.failedCold||!this.closingShells.has(v.failedCold),'Previous cold page still open')
        web=await site(v.build.pub,false,this.shared?v.session:null)
        if(this.shared)readiness=web.beginCatalog()
        p=await this.browser.page(web.origin,v.parked.saved,this.contexts)
      }
      phases.context=now()-start
      assert.equal((await openForm(p,web,i,v.session,shell?v.parked.saved:null,phases)).formId,v.formId)
      if(readiness){
        const began=now()
        const ready=await readiness.wait(p.state.errors,queueMs)
        phases.catalogReady=now()-began
        phases.catalogQueue=queueMs
        assert.deepEqual(p.state.errors,[])
        if(!ready)throw Error('Native catalog was not ready before restoring the draft')
        releaseCatalog()
      }
      const loaded=now()
      let realmRevision=0
      for(const [file,record] of v.files) {
        const b=v.base.get(file)
        if(record.digest===b.digest)continue
        const patch=await this.compiler.delta(b,b,record)
        if(patch.noop)continue
        assert(patch.code,patch.reload)
        await hot(p,realmRevision++,patch.code)
      }
      phases.reapply=now()-loaded
      const beginRestore=now()
      if(this.actions?.length)phases.actionsStarted=true
      await this.prepareScreen(p)
      recovered=v.parked.current.focused?{cold:true,attempt:crypto.randomUUID(),p,revision:v.revision,realmRevision,frozen:v.parked}:null
      const restored=await restore({...v,p,realmRevision},v.parked,null,recovered?.attempt)
      phases.restore=now()-beginRestore
      phases.total=now()-start
      assert.deepEqual(p.state.errors,[])
      Object.assign(v,{p,web,realmRevision,parked:null,initial:restored,lastUse:Date.now(),phases,recovered})
    }catch(e){
      if(recovered){
        // The page was already interactive. A failed check must not discard
        // a newer draft or replay the scenario over it on the next request.
        phases.actionsStarted=true
        const bound=await coldRead(p,`(()=>{
          const t=window.__ocThaw
          if(!t)return false
          t.disarm?.()
          return t.attempt===${JSON.stringify(recovered.attempt)}
        })()`,500).catch(()=>null)
        let available=bound
        if(bound===false){
          if(await cleanColdFailure(p,recovered).catch(()=>false)){
            const failed={p,web}
            if(!shell)v.failedCold=failed
            await this.discardShell(failed).catch(()=>this.drainShells())
            throw e
          }
          // The installation failed before touching the field. Only an
          // explicit, freshly bound Home may choose the next position.
          available=await restore({...v,p},v.parked,null,recovered.attempt,true).then(()=>true,()=>false)
        }
        Object.assign(v,{p,web,realmRevision:recovered.realmRevision,parked:null,phases,
          lastUse:Date.now(),quarantine:true,thawFailure:available?recovered:null,recovered:null})
        throw e
      }
      if(p&&!shell){
        await p.shot(`failed-resume-${i}`,this.out).catch(()=>{})
        console.error('restore error',p.state.errors.length)
      }
      if(!p&&!web)throw e
      const failed={p,web}
      if(!shell)v.failedCold=failed
      const cleanup=this.discardShell(failed).catch(()=>this.drainShells())
      if(!shell||phases.actionsStarted)await cleanup
      throw e
    }finally{
      releaseCatalog?.()
    }
  }
  async edit(i,file,source,{revision,reload=false,ordinary=false}={}) {
    const v=this.get(i)
    if(v.locked)throw Error(`Busy version: ${i}`)
    if(v.quarantine)throw Error('Unknown state. Dispose this version.')
    if(v.frozen||v.parked||v.cold)throw Error('Resume version before editing')
    if(revision!==v.revision)throw Error(`Stale revision ${revision}; expected ${v.revision}`)
    const base=v.base.get(file)
    if(!base)throw Error('Start serve with --file '+file)
    v.locked=true
    try {
      const start=now()
      const record=incremental(base,v.files.get(file),source)
      const parsed=now()
      const result={i,file,revision:v.revision+1,sourceHash:record.digest,parseMs:parsed-start,incremental:!!record.incremental}
      const patch=ordinary ? {reload:'Ordinary full build'} : await this.compiler.delta(base,v.files.get(file),record)
      const proof=v.recovered&&await this.verifyRecovered(v)
      if(patch.noop){
        if(record.digest===v.files.get(file).digest)return {...result,revision:v.revision,mode:'unchanged'}
        v.files.set(file,record)
        v.revision=result.revision
        if(v.recovered)v.recovered.revision=v.revision
        return {...result,mode:'source-only'}
      }
      if(patch.reload) {
        if(!reload) return {...result,revision:v.revision,mode:'reload-required',reason:patch.reload,warning:loss}
        const files=new Map([...new Map(v.files).set(file,record)].map(([f,r])=>[f,inspect(f,r.source)]))
        const build=await this.compile(files,!ordinary)
        // Stage the entire replacement in a fresh origin. Never navigate the last good page.
        const old={p:v.p,web:v.web,build:v.build}
        let web,p
        try {
          const saved=ordinary?null:await checkpoint(v)
          const before=saved?.current??await state(v.p)
          web=await site(build.pub,false,this.shared?v.session:null)
          p=await this.browser.page(web.origin,saved?.saved,this.contexts)
          const {formId}=await openForm(p,web,i,v.session)
          assert.equal(formId,v.formId)
          await this.prepareScreen(p)
          await this.onStaged?.(p)
          const after=saved?await restore({...v,p},saved):await state(p)
          assert.equal(after.session,v.session.id)
          assert.deepEqual(p.state.errors,[])
          if(saved){
            await v.p('Page.setWebLifecycleState',{state:'frozen'})
            try {
              const latest=await checkpoint(v)
              assert.deepEqual(latest.saved,saved.saved,'Newer draft exists')
              assert.equal(latest.current.value,saved.current.value)
              assert.deepEqual(latest.current.selection,saved.current.selection)
            } catch(e){await v.p('Page.setWebLifecycleState',{state:'active'});throw e}
          }
          Object.assign(result,{mode:'reload',restored:!!saved,warning:ordinary?loss:undefined,reason:patch.reload,before,after,bundleMs:build.bundleMs})
        }catch(e) {
          await p?.close().catch(()=>{})
          await web?.close()
          fs.rmSync(build.dir,{recursive:true,force:true})
          throw e
        }
        Object.assign(v,{p,web,base:files,files:new Map(files),build,realmRevision:0,revision:result.revision,recovered:null})
        try {await this.retire(old)}catch(e){result.cleanupPending=e.message}
      } else {
        const compiled=now()
        const {code,...receipt}=patch
        if(!await hot(v.p,v.realmRevision,code,this.onApplied,proof)){
          await this.verifyRecovered(v)
          throw Error('New input before apply. Retry the edit.')
        }
        v.realmRevision++
        v.revision=result.revision
        v.files.set(file,record)
        if(v.recovered)Object.assign(v.recovered,{revision:v.revision,realmRevision:v.realmRevision})
        Object.assign(result,{mode:'hot',...receipt,compileMs:compiled-parsed,renderMs:now()-compiled})
      }
      result.totalMs=now()-start
      return result
    } catch(e) {
      if(e.quarantine)v.quarantine=true
      throw e
    } finally {v.locked=false}
  }
  async dispose(i) {
    const v=this.get(i)
    if(v.locked) throw Error(`Busy version: ${i}`)
    this.versions.delete(i)
    await v.view?.close()
    try {await v.p?.close()} finally {
      await v.web?.close()
      if(this.shared){
        await removeFixture(v.session.id)
        this.removed.add(v.session.id)
      }
    }
    if(v.build!==this.build)fs.rmSync(v.build.dir,{recursive:true,force:true})
  }
  async cleanup(lease){
    const errors=[]
    const attempt=async fn=>{
      try{return await fn()}catch(e){errors.push(e.message??String(e))}
    }
    const report={host:lease?.host,errors}
    try{
      if(this.warm){
        const shell=await attempt(()=>this.warm)
        if(shell)this.closingShells.add(shell)
      }
      await this.drainShells()
      await Promise.all([...this.versions.keys()].map(i=>attempt(()=>this.dispose(i))))
      for(const old of this.retired)await attempt(()=>this.retire(old))
      const browser=lease?.browser??this.browser
      const current=async()=> (await browser.call('Target.getBrowserContexts')).browserContextIds
      const failed=[...this.closingShells].map(shell=>({
        context:shell.p?.state.browserContextId,web:!!shell.web,attempts:shell.attempts
      }))
      if(failed.length){
        report.failedShells=failed
        errors.push('Shell cleanup exhausted')
      }
      if(lease){
        if(this.build&&this.build!==lease.build)await attempt(()=>fs.rmSync(this.build.dir,{recursive:true,force:true}))
        report.contexts=[...this.contexts]
        const open=await attempt(current)
        for(const browserContextId of report.contexts){
          if(!open?.includes(browserContextId)||failed.some(f=>f.context===browserContextId))continue
          await attempt(()=>browser.call('Target.disposeBrowserContext',{browserContextId}))
        }
        const final=await attempt(current)
        report.residual=final?report.contexts.filter(id=>final.includes(id)):null
      }else report.browserContextIds=await attempt(current)??null
      if((report.residual??report.browserContextIds)?.length)errors.push('Browser contexts still open')
    }finally{
      report.versions=this.versions.size
      report.removedSessions=[...this.removed]
      const filename=`${lease?.run??output}/cleanup.json`
      fs.writeFileSync(filename+'.tmp',JSON.stringify(report))
      fs.renameSync(filename+'.tmp',filename)
    }
    assert(!errors.length,`Incomplete cleanup: ${errors.join(', ')}`)
  }
  async close() {
    if (!this.browser)return
    try{await this.cleanup()}finally{this.browser.close()}
  }
}
