'use strict';
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {suite,metadata,validate,replay,scenarios,compare,diff,digest}=require('./replay.cjs');
const [cmd='check',...args]=process.argv.slice(2);
const out=path.resolve(process.env.NSH_LAB_RUN || path.join(__dirname,'runs'));
fs.mkdirSync(out,{recursive:true,mode:0o700});
const run=fs.mkdtempSync(path.join(out,`replay-${cmd.replace(/\W/g,'')}-`));
const save=(name,obj)=>fs.writeFileSync(path.join(run,name+'.json'),JSON.stringify(obj,null,2)+'\n',{mode:0o600});
const emit=x=>console.log(JSON.stringify(x));
const report={cmd,run,mode:cmd,failure_id:null,regressions:[]};
// Do not include author, candidate or run: minimization replays subsets in new directories.
// Only the fixed scenario label and numeric index are public; never print input values in the ID.
function identity(label,{index,event,path,react,nsh}){
  const stable=value=>Object(value)===value&&!(value instanceof Function)
    ?Array.isArray(value)?value.map(stable):Object.fromEntries(Object.keys(value).sort().map(key=>[key,stable(value[key])]))
    :value;
  const fingerprint=digest(stable([1,label,index??null,event?.op,event?.at,path,react,nsh]));
  return `replay-${label}-${index??'effects'}-${fingerprint.slice(0,32)}`;
}
function failure(id) {
  report.failure_id=id;
  process.exitCode=1;
  fs.writeFileSync(path.join(run,'failure-id'),id+'\n');
  if(process.env.NSH_LAB_RUN&&['check','proof','strict'].includes(cmd)&&!fs.existsSync(path.join(out,'failure-id')))fs.writeFileSync(path.join(out,'failure-id'),id+'\n',{flag:'wx'});
}
function summarize(result) {
  return Object.fromEntries(Object.entries(result).map(([key,{checkpoints,first,hash}])=>[key,{checkpoints,first,hash}]));
}
function count(){
  const n=Number(args[0]||100);
  assert.ok(Number.isSafeInteger(n)&&n>0&&n<=10000);
  return n;
}
function differences(a,b,path='$'){
  if(a===b)return [];
  if(Object(a)===a&&Object(b)===b&&!(a instanceof Function)&&!(b instanceof Function)&&Array.isArray(a)===Array.isArray(b)){
    return [...new Set([...Object.keys(a),...Object.keys(b)])].flatMap(k=>differences(a[k],b[k],Array.isArray(a)?`${path}[${k}]`:`${path}.${k}`));
  }
  return [diff(a,b,path)];
}
function regressions(result) {
  const baseline=require('./baseline.json');
  const expected=require('./expected.json');
  assert.deepEqual(Object.keys(result),Object.keys(expected),'Unregistered baseline');
  const changes=[];
  for (const [key,hash] of Object.entries(expected)) {
    const {trace,effects}=baseline[key];
    assert.equal(digest({trace,effects}),hash,`Damaged baseline for ${key}`);
    if(result[key].hash===hash)continue;
    const add=(change,extra)=>changes.push({name:key,failure_id:identity(`${key}-regression`,{...change,...extra}),...extra,path:change.path,baseline:change.react,candidate:change.nsh});
    const count=changes.length;
    for(let index=0;index<Math.max(trace.length,result[key].trace.length);index++){
      const row=trace[index],current=result[key].trace[index];
      for(const change of differences(row,current))add(change,{index,event:current?.event??row.event});
    }
    for(const change of differences(effects,result[key].effects,'$.effects'))add(change,{});
    if(changes.length===count)add({path:'$.hash',react:hash,nsh:result[key].hash},{});
  }
  if(!changes.length)validate(result);
  return changes;
}
async function main(){
  let receipt;
  if(cmd==='activity-browser'){
    assert.ok(args.length===2&&args[0]==='--site');
    const result=await require('./activity-browser.cjs').probe(run,path.resolve(args[1]));
    report.outcome=result.outcome;report.build=result.build;
    report.stop=result.observations.map(o=>o.stop);
    if(result.outcome==='inconclusive')throw Error('Activity controls did not establish a live status signal');
    if(result.outcome==='reproduced')failure(identity('activity-browser',{index:2,path:'$.stop',react:true,nsh:false}));
  }else if(cmd==='restart'||cmd==='scale'){
    const result=await require('./measure.cjs')[cmd](run);
    save(cmd,result);
    report[cmd]=cmd==='restart'?result.processes:result.map(({n,runs})=>({n,cold:runs[0].processAgeMs,warm:runs.slice(1).map(r=>r.inclusiveMs)}));
  }else if(cmd==='browser'){
    const site=args[0]==='--site'?args[1]:args[0];
    if(args.length)assert.ok(site,'Expected --site directory');
    const receipt=await require('./browser.cjs').proof(run,site?path.resolve(site):null);
    Object.assign(report,{stats:receipt.stats,build:receipt.build,probes:receipt.probes});
    if(site&&!receipt.recovered){
      const observed=receipt.probes.map(p=>[p.read,p.visible,p.deliveries]);
      failure(identity('browser-missed-snapshot',{index:observed[0][0]&&!observed[0][1]?1:0,path:'$.probes',react:[[true,false,0],[true,true,0]],nsh:observed}));
    }
  }else if(cmd==='serve'||cmd==='real'){
    const {serve}=require('./server.cjs');
    const opt={scratch:run,disk:cmd==='real'};
    for(let i=0;i<args.length;i++){
      if(args[i]==='--site') opt.site=path.resolve(args[++i]);
      else if(args[i]==='--seed') opt.seed=JSON.parse(fs.readFileSync(args[++i]));
      else if(args[i]==='--disk')opt.disk=true;
      else throw Error(`Invalid argument: ${args[i]}`);
    }
    const server=await serve(opt);
    Object.assign(report,{url:server.url,pid:process.pid,mode:opt.disk?'disk':'memory',build:server.build});
    save('ready',report);
    emit(report);
    await new Promise(resolve=>{process.once('SIGTERM',resolve);process.once('SIGINT',resolve)});
    await server.close();
    save('stats',server.stats());
  } else if(cmd==='run'){
    const disk=args.includes('--disk')?run:null;
    const [name,file]=args.filter(s=>s!=='--disk');
    assert.ok(Object.hasOwn(scenarios,name),'Expected draft, queue, reconnect or activity');
    const result=await replay(name,file?JSON.parse(fs.readFileSync(file)):scenarios[name],{disk});
    report.mode=disk&&name==='queue'?'http-disk':'virtual';
    save('trace',result);report.flows=summarize({[name]:result});
    if(result.first)failure(identity(`${name}-divergence`,result.first));
  } else {
    assert.ok(['check','strict','control','bench','isolate','proof'].includes(cmd),'Unknown command, see --help');
    let scenario;
    if(['check','proof'].includes(cmd)){
      scenario=process.env.NSH_REPLAY_SCENARIO;
      if(args[0]==='--scenario'&&args[1])scenario=args.splice(0,2)[1];
      if(scenario)scenario=fs.realpathSync(scenario);
    }
    if(!['bench','isolate'].includes(cmd))assert.equal(args.length,0,'Unexpected arguments');
    if(['check','strict','proof'].includes(cmd)){
      const result=await suite();
      save('trace',result);report.flows=summarize(result);
      report.regressions=regressions(result);
      const {extra,failures}=require('./extra.cjs');
      const external=await extra(scenario);
      if(external){
        save('scenario',external);
        report.scenario={name:external.name,sha256:external.sha256,checks:external.checks.length};
        for(const change of failures(external)){
          report.regressions.push({...change,failure_id:identity(`${external.name}-regression`,{
            ...change,react:change.baseline,nsh:change.candidate
          })});
        }
      }
      report.regression=report.regressions[0]??null;
      report.divergences=Object.values(result).flatMap(({name,trace})=>trace.flatMap(({event,react,nsh},index)=>
        differences(react,nsh).map(d=>({name,index,event,...d,failure_id:identity(`${name}-divergence`,{index,event,...d})}))));
      if(cmd==='strict'){
        if(report.divergences.length)failure(report.divergences[0].failure_id);
      }else {
        if(report.regression)failure(report.regression.failure_id);
        else{
          let review=require('./coverage.cjs').coverage(result,metadata());
          if(review.receipt){
            const expected=digest(external?{...result,external}:result);
            review=require('./delta.cjs').trace(review,metadata(),scenario,expected,false);
            save('delta',review.decisions);
          }
          receipt=review.receipt;
          report.coverage_decisions=review.decisions;
          report.coverage=receipt;
        }
      }
    }
    if(!report.regression && ['proof','control','check'].includes(cmd)){
      const result=await replay('draft',scenarios.draft,{control:true});
      save('control',result);report.control=result.first;
      assert.equal(result.first?.index,1);
      assert.equal(result.first?.path,'$.text');
    }
    if(cmd==='proof'&&!report.regression){
      report.realTimers=await require('./replay.cjs').realTimers();
      save('real-timers',report.realTimers);
    }
    if(!report.regression&&['proof','bench'].includes(cmd)){
      const bench=await compare(count(),run);
      save('bench',bench);
      delete bench.memory.ms; delete bench.http.ms;
      report.bench=bench;
    }
    if(!report.regression&&['proof','isolate'].includes(cmd)){
      report.isolation=await require('./server.cjs').isolation(count(),run);
      save('isolation',report.isolation);
    }
  }
  report.ok=!process.exitCode;
  save('inputs',metadata());
  save('result',report);
  if(report.ok&&receipt&&process.env.NSH_LAB_RUN&&process.env.NSH_LAB_SOURCE&&/^[a-f0-9]{64}$/.test(receipt.candidate)){
    save('coverage',receipt);
    const tmp=path.join(run,'coverage.tmp');
    fs.writeFileSync(tmp,JSON.stringify(receipt)+'\n',{flag:'wx',mode:0o600});
    fs.renameSync(tmp,path.join(out,'coverage.json'));
  }
  emit(report);
}
main().catch(err=>{
  process.exitCode=2;
  save('result',{...report,ok:false,error:err.message});
  save('failure',{error:err.stack});
  console.error(run,err.stack);
});
