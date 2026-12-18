import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {pathToFileURL} from 'node:url'

for(const arm of ['baseline','warm-first-12']){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'nsh-election-'))
  try{
    fs.mkdirSync(path.join(root,'live'))
    fs.copyFileSync(process.argv[2],path.join(root,'live','trial.mjs'))
    fs.writeFileSync(path.join(root,'arm'),arm)
    process.env.NSH_LAB_RUN=root
    const trial=await import(pathToFileURL(path.join(root,'live','trial.mjs')))
    trial.startTrial()
    const leader={session:{id:'first'},revision:1,parked:true}
    const follower={session:{id:'next'},revision:1,parked:true}
    const engine={versions:new Map([[1,leader],[2,follower]])}
    const run=(version,command,fn)=>trial.request(engine,{version,command},new EventEmitter(),fn)
    const edit=(version,v,canTake)=>run(version,'edit',async()=>{
      await trial.prioritize(v,canTake)
      return {ok:true}
    })
    await edit(1,leader,()=>{throw Error('preparation entered election')})
    fs.writeFileSync(path.join(root,'trial-barrier.json'),
      JSON.stringify({wave:'control',releaseNs:Number(process.hrtime.bigint())}))
    await edit(1,leader,()=>true)
    let admitted=false
    const next=edit(2,follower,()=>{throw Error('follower entered election')}).then(()=>{admitted=true})
    await new Promise(resolve=>setImmediate(resolve))
    assert.equal(admitted,arm==='baseline')
    await run(1,'shot',async()=>({ok:true}))
    await next
    await edit(2,follower,()=>{throw Error('second election')})
    const events=fs.readFileSync(path.join(root,'trial.jsonl'),'utf8').trim().split('\n').map(JSON.parse)
    assert.equal(events.filter(x=>x.event==='activation').length,1)
    assert.deepEqual(events.filter(x=>/^(priority|release|follower-)/.test(x.event)).map(x=>x.event),
      arm==='baseline'?[]:['priority','follower-wait','release','follower-released'])
    console.log(`${arm}: preparation did not consume election; barrier and follower routing verified`)
  }finally{fs.rmSync(root,{recursive:true,force:true})}
}
