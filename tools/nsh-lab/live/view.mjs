import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import net from 'node:net'
import {randomUUID,createHash} from 'node:crypto'
import {openForm} from './form.mjs'
import {site,viewAssets} from './site.mjs'
import {fixtureApi} from './fixture-api.mjs'

// This bridge exists inside the private network namespace for the readiness
// check only. SSH forwards directly to the HTTP socket, never to Chrome.
async function probe(engine,v,view){
  const sockets=new Set()
  const server=net.createServer(client=>{
    const upstream=net.connect(view.socket)
    for(const s of [client,upstream]){
      sockets.add(s)
      s.on('error',()=>s.destroy())
      s.on('close',()=>{sockets.delete(s);client.destroy();upstream.destroy()})
    }
    client.pipe(upstream).pipe(client)
  })
  await new Promise((ok,no)=>server.once('error',no).listen(Number(new URL(view.identity.origin).port),'127.0.0.1',ok))
  let page
  try{
    const origin=`http://127.0.0.1:${server.address().port}`
    page=await engine.browser.page(origin,null,engine.contexts)
    await page('Page.removeScriptToEvaluateOnNewDocument',{identifier:page.state.bootstrap})
    assert.equal((await openForm(page,{origin,probe:true},v.i,v.session)).formId,v.formId)
    assert.deepEqual(await page.eval('window.__lab'),view.boot)
    assert.deepEqual(page.state.errors,[])
    assert.equal(await page.eval('new URL(location.href).searchParams.get("session")'),v.session.id)
  }catch(e){
    if(page){
      await page.shot('view-failed',view.identity.run+'/adapters/live').catch(()=>{})
      console.error('view probe',page.state.errors.map(x=>x.split('\n')[0].slice(0,140)),e.message.slice(0,150))
    }
    throw e
  }finally{
    for(const s of sockets)s.destroy()
    server.close()
    await page?.close()
  }
}
export async function publish(engine,v,r,lease,valid){
  assert(lease.run&&engine.shared&&engine.meta.candidate===r.candidate,'Expected a shared preview of this candidate')
  assert(v.revision===0&&!v.quarantine,'A view requires the unchanged candidate')
  assert.deepEqual(r.digests,engine.inputHashes,'Loaded source differs from verified preview')
  assert(/^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/.test(r.origin)&&new URL(r.origin).origin===r.origin)
  if(v.view){
    assert(v.view.valid()&&v.view.identity.origin===r.origin,'Wrong origin or expired view')
    return {...v.view.identity,socket:v.view.socket,ready:true}
  }
  const run=path.resolve(lease.run,'../..')
  const api=await fixtureApi(v)
  const build=await engine.compile(v.files,false)
  const boot={run:path.basename(run),runId:path.basename(run),candidate:r.candidate,version:v.i,revision:0,origin:r.origin,
    session:v.session.id,generation:randomUUID(),path:`/?session=${v.session.id}`}
  const assets=viewAssets(build.pub,boot)
  const manifest=assets.manifest
  const identity={...boot,run,
    manifest,entryHash:manifest.files[manifest.entry],
    bundleHash:createHash('sha256').update(JSON.stringify({candidate:r.candidate,manifest})).digest('hex')}
  const socket=`${process.env.SCRATCH}/v${randomUUID().slice(0,12)}.sock`
  let web,closed=false
  const view={socket,identity,boot,publicIdentity:{...identity,run:identity.runId},assets,api,ready:false,valid:()=>!closed&&assets.intact()&&valid()&&v.revision===0&&!v.quarantine,
    async close(){
      closed=true
      view.ready=false
      await web?.close()
      fs.rmSync(build.dir,{recursive:true,force:true})
    }}
  try{
    web=await site(build.pub,false,v.session,view)
    fs.chmodSync(socket,0o600)
    await probe(engine,v,view)
    assert(view.valid(),'View lease expired during startup')
    v.view=view
    view.ready=true
    return {...identity,socket,ready:true}
  }catch(e){await view.close();throw e}
}
