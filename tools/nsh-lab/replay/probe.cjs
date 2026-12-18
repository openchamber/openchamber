'use strict';
const fs=require('node:fs');
const {observe,SHA}=require('./engine.cjs');
const {replay,scenarios,digest,diff}=require('./replay.cjs');
const {extra,failures}=require('./extra.cjs');
const {eligible,scenario,expected}=JSON.parse(fs.readFileSync(0,'utf8'));
const names=[...Object.keys(scenarios),...(scenario?['external']:[])];
function change(value){
  if(Number.isFinite(value))return value===500?200:500;
  if(value===true||value===false)return !value;
  if(Object(value)!==value&&String(value)===value)return value+'-lab-mutant';
  return undefined;
}
async function pass(target){
  let flow;
  const hits=eligible.map(()=>({})),output={};
  observe({
    source(file,text){
      const edits=eligible.map((x,i)=>({...x,i})).filter(x=>x.file===file).sort((a,b)=>b.site.start-a.site.start);
      if(edits.length&&SHA(text)!==edits[0].hash)throw Error('Source changed');
      for(const {i,site:{start,end}} of edits){
        text=text.slice(0,start)+`__labObserveValue(${i},(${text.slice(start,end)}))`+text.slice(end);
      }
      return text;
    },
    hit(i,value){
      hits[i][flow]=(hits[i][flow]??0)+1;
      return i===target?change(value):value;
    }
  });
  for(flow of names)output[flow]=flow==='external'?await extra(scenario):await replay(flow);
  return {hits,output};
}
async function main(){
  const clean=await pass(-1);
  if(digest(clean.output)!==expected)throw Error('Instrumentation drift');
  const evidence=[];
  for(const [i,hits] of clean.hits.entries()){
    const item={hits,reason:'not-executed'};
    evidence.push(item);
    if(!Object.keys(hits).length)continue;
    item.reason='no-assertion-witness';
    try{
      const mutant=await pass(i);
      for(const name of Object.keys(hits)){
        if(!mutant.hits[i][name])continue;
        const a=clean.output[name],b=mutant.output[name];
        if(name==='external'){
          const contract=x=>x.checks.map(({label,expected})=>({label,expected}));
          if(a.sha256!==b.sha256||digest(contract(a))!==digest(contract(b)))continue;
          const failure=failures(b)[0];
          if(failure)item.witness={scenario:a.name,assertion:failure.event.op,index:failure.index};
        }else if(a.hash!==b.hash){
          const delta=diff({trace:a.trace,effects:a.effects},{trace:b.trace,effects:b.effects});
          if(delta)item.witness={scenario:name,assertion:delta.path};
        }
        if(item.witness){delete item.reason;break}
      }
    }catch{item.reason='mutant-execution-error'}
  }
  if(digest((await pass(-1)).output)!==expected)throw Error('Replay drift');
  process.stdout.write(JSON.stringify(evidence));
}
main().catch(()=>{process.exitCode=2});
