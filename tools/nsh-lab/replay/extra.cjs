'use strict';
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {clock,realm,SHA,fork,ui,nsh,web}=require('./engine.cjs');
const {createQueue,config,directory,queuePath}=require('./queue.cjs');
const {diff}=require('./replay.cjs');

// Trusted lab code outside the candidate. A new module instance, clock, queue
// and product realm for each pass. Assertions remain data so the probe can
// distinguish the expected value changing from a failing observation.
async function extra(file){
  if(!file)return null;
  const key=fs.realpathSync(file);
  assert.ok(path.isAbsolute(key)&&key.endsWith('.cjs'),'Expected a scenario.cjs path');
  delete require.cache[key];
  const {name,run}=require(key);
  assert.ok(/^[a-z][a-z0-9-]{0,39}$/.test(name)&&run instanceof Function,'Invalid scenario');
  const time=clock(),checks=[],broadcasts=[];
  const queue=createQueue({time,broadcast:value=>broadcasts.push(structuredClone(value))});
  async function request(method,url,body){
    const response=await queue.request(url,{method,body:body===undefined?undefined:JSON.stringify(body)});
    await queue.runtime.flush();
    return {status:response.status,body:await response.json()};
  }
  function expect(label,actual,expected){
    assert.ok(label===String(label)&&label.length&&!checks.some(c=>c.label===label),'Expected a unique assertion label');
    assert.ok(expected!==undefined,'Explicit expected value required');
    checks.push(JSON.parse(JSON.stringify({label,expected,actual:actual===undefined?{missing:true}:actual})));
  }
  try{
    await run({expect,time,request,queuePath,config:{...config},directory,broadcasts,realm:ports=>realm(time,ports),fork,ui,nsh,web});
    assert.ok(checks.length,'Scenario must assert an observation');
    return {name,sha256:SHA(fs.readFileSync(key)),checks};
  }finally{await queue.close()}
}
function failures(result){
  if(!result)return [];
  return result.checks.flatMap(({label,expected,actual},index)=>{
    const d=diff(expected,actual);
    return d?[{name:result.name,index,event:{op:label},path:d.path,baseline:d.react,candidate:d.nsh}]:[];
  });
}
module.exports={extra,failures};
