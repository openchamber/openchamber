'use strict';
const fs=require('node:fs');
const {isDeepStrictEqual}=require('node:util');
const assert=require('node:assert/strict');
const {SHA,files,tree,dep,root}=require('./engine.cjs');
const {client,forms,queueClient}=require('./clients.cjs');
const extensions={activity:require('./activity.cjs')};
const scenarios={...require('./scenarios.json'),...Object.fromEntries(Object.entries(extensions).map(([k,x])=>[k,x.events]))};
const digest=o=>SHA(JSON.stringify(o));
const clone=o=>JSON.parse(JSON.stringify(o));
function diff(react,nsh,path='$') {
  if(isDeepStrictEqual(react,nsh))return null;
  if(Object(react)===react && Object(nsh)===nsh && !(react instanceof Function) && !(nsh instanceof Function) && Array.isArray(react)===Array.isArray(nsh)) {
    for (const k of new Set([...Object.keys(react),...Object.keys(nsh)])) {
      const first=diff(react[k],nsh[k],Array.isArray(react)?`${path}[${k}]`:`${path}.${k}`);
      if(first) return first;
    }
  }
  return {path,react:react===undefined?{missing:true}:react,nsh:nsh===undefined?{missing:true}:nsh};
}
async function replay(name,events=scenarios[name],{disk,control=false}={}) {
  const factory=extensions[name]?.factory??{draft:client,reconnect:forms,queue:queueClient}[name];
  assert.ok(factory && Array.isArray(events) && events.length>0,'Expected a known scenario and nonempty event array');
  const trace=[],instances=[];
  let first=null;
  try {
    for (const side of ['react','nsh']) instances.push(await factory(side,name==='queue'?disk:undefined));
    const [left,right]=instances;
    for(const [index,event] of events.entries()) {
      for (const instance of instances) {
        await instance.time.advance(event.at);
        // Fault injection upstream of the product: the NSH editor loses the second edit.
        if(control && instance===right && index===1)continue;
        await instance.step(clone(event));
      }
      const react=clone(left.state()),nsh=clone(right.state());
      const difference=diff(react,nsh);
      if(difference && !first) first={index,event,...difference};
      trace.push({event,react,nsh});
    }
    const effects=instances.map(instance=>clone({requests:instance.requests,broadcasts:instance.broadcasts,warnings:instance.warnings}));
    return {name,first,checkpoints:trace.length,hash:digest({trace,effects}),trace,effects};
  } finally {
    const outcomes=await Promise.allSettled(instances.map(async i=>i.close()));
    for(const o of outcomes) if(o.status==='rejected')throw o.reason;
  }
}
async function suite(options={}) {
  const result={};
  for (const name of Object.keys(scenarios)) result[name]=await replay(name,scenarios[name],options);
  return result;
}
// Signals independent of the pair: a no-op on both sides must fail too.
function validate(result) {
  const {draft,reconnect,queue}=result;
  for(const [name,extension] of Object.entries(extensions))extension.validate(result[name]);
  assert.equal(draft.first,null);
  assert.equal(reconnect.first,null);
  assert.equal(queue.first,null);
  const d=draft.trace.map(r=>r.react);
  assert.equal(d[2].saved,'');
  assert.equal(d[3].saved,'review @helper now');
  assert.equal(d[6].saved,'next thought\n\nreview @helper now');
  assert.deepEqual(d[6].mentions,['helper']);
  assert.equal(d[9].saved,'closing');
  assert.equal(d.at(-1).saved,'');
  const f=reconnect.trace.map(r=>r.react.forms.map(x=>x.title));
  assert.deepEqual(f[0],['Choose a color']);
  assert.deepEqual(f[3],[]);
  assert.deepEqual(f[8],['Pick a file']);
  assert.deepEqual(f[10],['Updated file']);
  assert.deepEqual(f.at(-1),[]);
  assert.deepEqual(reconnect.effects.map(x=>x.warnings),[['fixture 503'],['fixture 503']]);
  const q=queue.trace.map(r=>r.react);
  assert.deepEqual(q[8].items.map(i=>i.sendConfig.modelID),['fixture-a','fixture-b']);
  assert.equal(q.at(-1).text,'follow up');
  assert.deepEqual(q.at(-1).items.map(i=>i.content),['another follow up']);
  assert.deepEqual(queue.effects[0].broadcasts.map(e=>e.properties.revision),[1,2,3]);
}
function metadata() {
  const paths=Object.fromEntries([...files].sort(([a],[b])=>a.localeCompare(b,'en')));
  return {schema:1,source:root,base:process.env.NSH_LAB_BASE||tree,candidate:process.env.NSH_LAB_CANDIDATE||null,
    node:process.version,dependencies:Object.fromEntries(['react','react-dom','happy-dom','zustand','zod','express'].map(n=>[n,dep(n+'/package.json').version])),
    files:paths,inputDigest:digest(paths),scenarios:digest(scenarios)};
}
function stats(ms) {
  const ordered=[...ms].sort((a,b)=>a-b);
  const pick=q=>ordered[Math.ceil(ms.length*q)-1];
  return {n:ms.length,p50:pick(.5),p95:pick(.95),max:ordered.at(-1),total:ms.reduce((a,b)=>a+b,0),ms};
}
async function compare(count,dir) {
  const start=performance.now();
  const baseline=await suite({disk:dir});
  const firstHttpMs=performance.now()-start;
  validate(baseline);
  assert.deepEqual(await suite(),baseline);
  const hashes={},elapsed={http:[],memory:[]};
  for(let i=0;i<count;i++) {
    for (const mode of i%2===0?['http','memory']:['memory','http']) {
      const start=performance.now();
      const run=await suite(mode==='http'?{disk:dir}:{});
      elapsed[mode].push(performance.now()-start);
      const hash=digest(run);
      hashes[hash]=(hashes[hash]||0)+1;
      assert.deepEqual(run,baseline,`Run ${i} ${mode}`);
    }
  }
  return {firstHttpMs,hashes,http:stats(elapsed.http),memory:stats(elapsed.memory),rss:process.memoryUsage().rss};
}
async function realTimers(){
  const events=[{at:0,op:'edit',text:'review @helper now'},{at:750,op:'tick'}];
  const reference=await replay('draft',events);
  const sides=['react','nsh'],instances=[];
  const start=performance.now();
  try{
    for(const side of sides)instances.push(client(side,{bindings:[Date,Math,setTimeout,clearTimeout,cb=>setTimeout(()=>cb(performance.now()),16)]}));
    const states=[];
    for(const event of events){
      if(event.at)await new Promise(resolve=>setTimeout(resolve,event.at));
      for(const item of instances)item.step(event);
      states.push({event,...Object.fromEntries(instances.map((item,i)=>[sides[i],item.state()]))});
    }
    assert.deepEqual(states,reference.trace);
    assert.equal(states.at(-1).react.saved,events[0].text);
    return {states,elapsedMs:performance.now()-start};
  }finally{for(const item of instances)item.close()}
}
module.exports={replay,suite,metadata,validate,compare,diff,digest,scenarios,realTimers};
