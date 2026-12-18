'use strict';
// Verify the reviewed expressions against the sealed baseline, in disposable
// source copies only. The actual validator never instruments its candidate.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process');
const {base,SHA}=require('./engine.cjs');
const {checkedDelta}=require('./coverage.cjs');
const {suite,digest}=require('./replay.cjs');
const hashes=require('./covered-base.json');
async function verify(){
  if(process.argv[2]==='probe'){
    globalThis.__replaySlotHits={};
    const result=await suite();
    console.log(JSON.stringify({digest:digest(result),hits:globalThis.__replaySlotHits}));
    return;
  }
  assert.equal(process.env.NSH_LAB_SOURCE,undefined);
  const reference=await suite();
  const scratch=fs.mkdtempSync(path.join(__dirname,'slots-'));
  try{
    for(const file of require('./engine.cjs').files.keys()){
      let text=fs.readFileSync(path.join(base,file),'utf8');
      if(Object.hasOwn(hashes,file)){
        assert.equal(SHA(text),hashes[file]);
        const {start,end}=checkedDelta(file,text,text);
        const key=JSON.stringify(file);
        text=text.slice(0,start)+`(globalThis.__replaySlotHits[${key}]=(globalThis.__replaySlotHits[${key}]||0)+1,${text.slice(start,end)})`+text.slice(end);
      }
      fs.mkdirSync(path.dirname(path.join(scratch,file)),{recursive:true});
      fs.writeFileSync(path.join(scratch,file),text);
    }
    const probe=spawnSync(process.execPath,[__filename,'probe'],{env:{...process.env,NSH_LAB_SOURCE:scratch},encoding:'utf8'});
    assert.equal(probe.status,0,probe.stderr);
    const result=JSON.parse(probe.stdout);
    assert.equal(result.digest,digest(reference));
    assert.deepEqual(Object.keys(result.hits).sort(),Object.keys(hashes).sort());
    console.log(JSON.stringify(result,null,2));
  }finally{fs.rmSync(scratch,{recursive:true,force:true})}
}
verify().catch(error=>{console.error(error);process.exitCode=2});
