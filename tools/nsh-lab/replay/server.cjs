'use strict';
const {dep,clock,realm,ui,fork,SHA}=require('./engine.cjs');
const {createQueue,httpServer,baseData,config,directory,queuePath,sessionId}=require('./queue.cjs');
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const control='/api/openchamber/events',wire='/api/global/event';
const defaultSeed=Object.freeze({
  'GET /api/session/active':JSON.stringify({data:{}}),
  'GET /api/session':JSON.stringify({data:[{id:sessionId,directory,title:'Replay',time:{created:1730000000000,updated:1730000000000}}],cursor:{}}),
  'GET /api/form':JSON.stringify({location:{directory},data:[]}),
});
function compileSeed(seed={}) {
  const routes={...defaultSeed,...Object.fromEntries(Object.entries(seed.routes||{}).map(([k,v])=>[k,JSON.stringify(v)]))};
  let last=0;
  const timeline=(seed.timeline||[]).map(e=>{
    assert.ok(Number.isSafeInteger(e.at)&&e.at>=last,'Unordered timeline');
    assert.ok(e.body!==undefined && (e.route || e.channel==='control'||e.channel==='wire'),'Missing event channel or route');
    last=e.at;
    return Object.freeze({at:e.at,route:e.route,channel:e.channel,json:JSON.stringify(e.body)});
  });
  const files={...baseData};
  if(seed.queue) files['message-queue.json']=JSON.stringify(seed.queue);
  return Object.freeze({routes:Object.freeze(routes),timeline:Object.freeze(timeline),files:Object.freeze(files)});
}
const base=compileSeed();
async function serve({scratch,seed,compiled=seed?compileSeed(seed):base,site,disk=false,restartDir}={}) {
  const express=dep('express'),app=express();
  const channels={control:new Set(),wire:new Set()};
  const routes=fork(compiled.routes),data=fork(compiled.files);
  const time=clock();
  const misses=new Set();
  let next=0,frames=0,origin,requests=0,connections=0;
  app.disable('x-powered-by');
  app.use((req,res,go)=>{
    const url=`http://${req.headers.host}`;
    if(url!==origin || (req.headers.origin && req.headers.origin!==origin))return res.sendStatus(403);
    res.set('Cache-Control','no-store');
    requests++;
    go();
  });
  app.use(express.json({limit:'2mb'}));
  const broadcast=(channel,json)=>{
    frames++;
    for(const res of channels[channel]){
      if(!res.write(`data: ${json}\n\n`) && res.writableLength>1024*1024)res.end();
    }
  };
  const build=require('./site.cjs').verify(site);
  const history=[];
  let offline=false,wireConnections=0;
  const record=(event,extra={})=>{
    if(history.length<300)history.push({event,wireConnections,offline,frames,...extra});
  };
  const dir=restartDir||(disk?fs.mkdtempSync(path.join(scratch,'real-')):null);
  const cleanup=()=>{if(dir&&!restartDir)fs.rmSync(dir,{recursive:true,force:true})};
  let q;
  try{
  if(dir&&!restartDir)fs.writeFileSync(path.join(dir,'message-queue.json'),compiled.files['message-queue.json'],{mode:0o600});
  q=createQueue({time,data,dir,app,broadcast:event=>broadcast('control',JSON.stringify(event))});
  const stats=()=>({ms:time.ms,frames,requests,connections,wireConnections,offline,pending:compiled.timeline.length-next,
    changedKeys:data.changed+routes.changed,misses:[...misses],listeners:Object.fromEntries(Object.entries(channels).map(([k,s])=>[k,s.size]))});
  for(const [url,key] of [[control,'control'],[wire,'wire'],['/api/event','wire']]){
    app.get(url,(req,res)=>{
      if(offline)return res.sendStatus(503);
      if(key==='wire')wireConnections++;
      record('connect',{channel:key});
      res.set({'Content-Type':'text/event-stream','X-Accel-Buffering':'no'});
      const ready=key==='control'?{type:'openchamber:event-stream-ready',properties:{connectedAt:time.now(),connectionId:`fixture-${++connections}`}}:
        {type:'server.connected',id:`evt_connected${++connections}`,data:{},created:time.now()};
      res.write(`data: ${JSON.stringify(ready)}\n\n`);
      channels[key].add(res);
      res.once('close',()=>channels[key].delete(res));
    });
  }
  app.get('/__replay/status',(_,res)=>res.json(stats()));
  let moving=false;
  app.post('/__replay/advance',async(req,res)=>{
    const at=req.body?.at;
    if(moving||!Number.isSafeInteger(at)||at<time.ms)return res.status(409).json({error:'Expected monotonic at in milliseconds'});
    moving=true;
    try{
      while(next<compiled.timeline.length&&compiled.timeline[next].at<=at) {
        const event=compiled.timeline[next];
        await time.advance(event.at);
        if(event.route)routes.setItem(event.route,event.json);
        else broadcast(event.channel,event.json);
        next++;
      }
      await time.advance(at);
      await q.runtime.flush();
      res.json(stats());
    }finally{moving=false}
  });
  app.post('/__replay/disconnect',(req,res)=>{
    offline=req.body?.hold===true;
    for(const set of Object.values(channels)){
      for(const stream of set)stream.end();
      set.clear();
    }
    record('disconnect');
    res.json({disconnected:true});
  });
  app.use((req,res,go)=>{
    const key=`${req.method} ${req.path}`;
    if(key==='GET /api/form'&&offline)return res.sendStatus(503);
    const body=routes.getItem(`${req.method} ${req.originalUrl}`)??routes.getItem(key);
    if(key==='GET /api/session'||key==='GET /api/session/active'){
      const data=JSON.parse(body).data;
      record('sessions',{ms:time.ms,endpoint:req.originalUrl,observed:Array.isArray(data)?data[0]?.time:Object.keys(data)});
    }
    if(key==='GET /api/form')record('snapshot',{titles:JSON.parse(body).data?.map(f=>f.title)});
    if(body!==null)return res.type('json').send(body);
    if(key==='POST /api/git/projects' && Array.isArray(req.body?.directories)){
      return res.json({projects:req.body.directories.map(directory=>({directory,isGitRepository:false,root:null}))});
    }
    if(req.path.startsWith('/api/')||req.path==='/health'){
      if(misses.size<100)misses.add(key);
      return res.status(501).json({error:'Unrecorded fixture route',route:key});
    }
    go();
  });
  if(site){
    app.use(express.static(site,{dotfiles:'deny',redirect:false}));
  }else{
    app.get('/',(_,res)=>res.type('html').send(`<!doctype html><meta charset="utf-8"><title>Replay</title>
      <button id="enqueue">Queue follow-up</button> <button id="advance">Advance 500 ms</button>
      <pre id="events"></pre><script>
      const log=document.getElementById('events');
      for(const url of ['${wire}','${control}']){
        const s=new EventSource(url);
        s.onmessage=e=>{log.textContent+=e.data+'\\n'};
        s.onopen=()=>{log.dataset.connected=Number(log.dataset.connected||0)+1};
      }
      const post=(url,body)=>fetch(url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
      document.getElementById('enqueue').onclick=()=>post('${queuePath}/items',${JSON.stringify({directory,item:{content:'follow up',sendConfig:config}})});
      document.getElementById('advance').onclick=async()=>post('/__replay/advance',{at:(await (await fetch('/__replay/status')).json()).ms+500});
      </script>`));
  }
  const server=await httpServer(app);
  origin=server.url;
  return {url:origin,stats,build,history,restoreForms(snapshot){
    assert.ok(offline&&!channels.wire.size&&!channels.control.size);
    routes.setItem('GET /api/form',JSON.stringify(snapshot));
    record('replace',{titles:snapshot.data.map(f=>f.title),listeners:stats().listeners});
    offline=false;
  },async close(){
    for(const set of Object.values(channels))for(const stream of set)stream.end();
    try{await server.close();await q.close()}finally{cleanup()}
  }};
  }catch(error){
    try{await q?.close()}finally{cleanup()}
    throw error;
  }
}
async function json(url,body,status=200) {
  const signal=AbortSignal.timeout(5000);
  const response=await fetch(url,body===undefined?{signal}:{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body),signal});
  const result=await response.json();
  assert.equal(response.status,status,JSON.stringify(result));
  return result;
}
async function isolation(n,scratch) {
  const rssStart=process.memoryUsage().rss;
  const compiled=compileSeed(require('./seed.json'));
  const before=SHA(JSON.stringify(compiled)),start=performance.now();
  const opened=await Promise.allSettled(Array.from({length:n},()=>serve({scratch,compiled})));
  const lanes=opened.filter(x=>x.status==='fulfilled').map(x=>x.value);
  const listenMs=performance.now()-start,rssListening=process.memoryUsage().rss;
  let streamCount=0;
  try{
    for(const entry of opened)if(entry.status==='rejected')throw entry.reason;
    assert.equal(new Set(lanes.map(s=>s.url)).size,n);
    const {readControlEvents}=realm(clock())(ui+'lib/readControlEvents.ts');
    const events=await Promise.all(lanes.map(async({url},i)=>{
      const received=[];
      const abort=new AbortController();
      const controlResponse=await fetch(url+control,{signal:AbortSignal.timeout(10000)});
      assert.equal(controlResponse.status,200);
      const listen=readControlEvents(controlResponse.body,abort.signal,raw=>received.push(JSON.parse(raw)));
      const body={directory,item:{content:`private-${i}`,sendConfig:config},clientKey:'fixture_same_key'};
      await json(url+queuePath+'/items',body);
      await json(url+queuePath+'/items',body);
      await json(url+'/__replay/advance',{at:i%2===0?500:0});
      await json(url+'/__replay/disconnect',{});
      await listen;
      assert.equal(received.length,2);
      assert.equal(received[0].type,'openchamber:event-stream-ready');
      assert.equal(received[1].properties.session.items[0].content,body.item.content);
      streamCount++;
      return received[1].properties;
    }));
    const changed=await Promise.all(lanes.map(async({url,stats},i)=>{
      const q=await json(url+'/api/message-queue');
      assert.equal(q.revision,1);
      assert.deepEqual(q.sessions,[events[i].session]);
      assert.equal(q.sessions[0].items[0].content,`private-${i}`);
      const forms=await json(url+'/api/form');
      assert.equal(forms.data.length,i%2===0?1:0);
      return stats().changedKeys;
    }));
    const exercisedMs=performance.now()-start,rssExercised=process.memoryUsage().rss;
    const virgin=await serve({scratch,compiled});
    try{
      assert.deepEqual(await json(virgin.url+'/api/message-queue'),{revision:0,sessions:[]});
      assert.equal(virgin.stats().changedKeys,0);
      await json(virgin.url+'/api/unrecorded',undefined,501);
      await json(virgin.url+'/__replay/advance',{at:-1},409);
    }finally{await virgin.close()}
    const after=SHA(JSON.stringify(compiled));
    assert.equal(before,after);
    return {agents:n,distinctOrigins:n,streamCount,sharedSeedBefore:before,sharedSeedAfter:after,listenMs,exercisedMs,rssStart,rssListening,rssExercised,
      minChanged:Math.min(...changed),maxChanged:Math.max(...changed),elapsedMs:performance.now()-start};
  }finally{await Promise.all(lanes.map(s=>s.close()))}
}
module.exports={serve,compileSeed,isolation,json};
