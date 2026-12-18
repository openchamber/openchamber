'use strict';
const {fork,execFileSync}=require('node:child_process');
const {once}=require('node:events');
const path=require('node:path');
const fs=require('node:fs');
const assert=require('node:assert/strict');
async function child(){
  const {serve,isolation}=require('./server.cjs');
  const [mode,value]=process.argv.slice(2);
  if(mode==='restart'){
    const server=await serve({restartDir:value});
    const done=once(process,'disconnect');
    process.send(server.url);
    await done;
    await server.close();
  }else{
    const runs=[];
    for(let i=0;i<4;i++){
      const start=performance.now();
      const result=await isolation(Number(value));
      runs.push({...result,inclusiveMs:performance.now()-start,processAgeMs:performance.now(),kind:i?'warm':'cold'});
    }
    console.log(JSON.stringify(runs));
  }
}
function scale(){
  return [1,10,100].map(n=>{
    const start=performance.now();
    const runs=JSON.parse(execFileSync(process.execPath,[__filename,'scale',String(n)],{timeout:90000,encoding:'utf8'}));
    return {n,runs,processTotalMs:performance.now()-start};
  });
}
async function restart(scratch){
  const {json}=require('./server.cjs');
  const {directory,queuePath,config}=require('./queue.cjs');
  const dir=fs.mkdtempSync(path.join(scratch,'restart-'));
  const processes=[];
  async function launch(write){
    const worker=fork(__filename,['restart',dir],{stdio:['ignore','ignore','inherit','ipc']});
    const end=once(worker,'exit');
    const timer=setTimeout(()=>worker.kill('SIGKILL'),15000);
    try{
      const [url]=await Promise.race([once(worker,'message'),end.then(()=>{throw Error('No server URL')})]);
      processes.push({pid:worker.pid,url});
      if(write){
        for(const modelID of ['fixture-a','fixture-b']){
          await json(url+queuePath+'/items',{directory,item:{content:`private-${modelID}`,sendConfig:{...config,modelID}}});
        }
      }
      return await json(url+'/api/message-queue');
    }finally{
      if(worker.connected)worker.disconnect();
      const [code]=await end;
      clearTimeout(timer);
      assert.equal(code,0);
    }
  }
  try{
    const before=await launch(true);
    const persisted=JSON.parse(fs.readFileSync(path.join(dir,'message-queue.json')));
    const after=await launch(false);
    assert.equal(before.revision,2);
    assert.deepEqual(after,before);
    assert.deepEqual(after.sessions[0].items.map(x=>x.sendConfig.modelID),['fixture-a','fixture-b']);
    return {processes,before,persisted,after};
  }finally{fs.rmSync(dir,{recursive:true,force:true})}
}
if(require.main===module)child().catch(err=>{console.error(err);process.exit(2)});
module.exports={restart,scale};
