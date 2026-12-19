'use strict';
const {fork,realm,web,missing,dep,clock} = require('./engine.cjs');
const fs = require('node:fs');
const path = require('node:path');
const {once} = require('node:events');
const assert = require('node:assert/strict');
const directory='/fixture', sessionId='ses_replay', target={directory,sessionId,runtimeKey:'host'};
const queuePath=`/api/message-queue/sessions/${sessionId}`;
const config={providerID:'fixture',modelID:'fixture-a',agent:'build',variant:'high'};
const initial = JSON.stringify({version:1,revision:0,sessions:{}});
const baseData = Object.freeze({'message-queue.json':initial});

function memoryFS(data) {
  return {promises:{
    mkdir:async()=>{},
    readFile:async file=>{
      const value=data.getItem(path.basename(file));
      if (value===null) throw Object.assign(Error('missing'),{code:'ENOENT'});
      return value;
    },
    writeFile:async (file,value)=>data.setItem(path.basename(file),value),
    rename:async (from,to)=>{
      const value=data.getItem(path.basename(from));
      assert.notEqual(value,null);
      data.setItem(path.basename(to),value);
      data.removeItem(path.basename(from));
    }
  }};
}
// The queue runtime registers its own routes. The fast path replaces HTTP framing only.
function router() {
  const routes=[];
  const app={};
  for (const method of ['get','post','put','delete']) {
    app[method]=(pattern,handler)=>routes.push({method:method.toUpperCase(),parts:pattern.split('/'),handler});
  }
  async function request(url,init={}) {
    const parts=url.split('?')[0].split('/');
    for (const r of routes) {
      if (r.method!==(init.method||'GET') || r.parts.length!==parts.length) continue;
      const params={};
      if (!r.parts.every((part,i)=>part.startsWith(':')?Boolean(params[part.slice(1)]=decodeURIComponent(parts[i])):part===parts[i])) continue;
      let status=200, response;
      await r.handler({params,body:init.body?JSON.parse(init.body):undefined},{
        status(code){status=code;return this},json(body){response=Response.json(body,{status})}
      });
      assert.ok(response,'Missing route response');
      return response;
    }
    throw Error(`Unknown route ${url}`);
  }
  return {app,request};
}
function createQueue({time=clock(),data=fork(baseData),dir,broadcast=()=>{},app}={}) {
  const load=realm(time,{fs:dir?fs:memoryFS(data),'../routing/runtime.js':{attachmentHint:missing('routing')}});
  const {createMessageQueueRuntime}=load(web+'message-queue/runtime.ts');
  const {registerMessageQueueRoutes}=load(web+'message-queue/routes.ts');
  const runtime=createMessageQueueRuntime({
    globalEventHub:{isConnected:()=>true},dataDir:dir||'/memory',broadcastGlobalUiEvent:broadcast,now:time.now,isDeliveryHeld:()=>true,
    buildOpenCodeUrl:missing('dispatch'),getOpenCodeAuthHeaders:missing('auth'),fetchImpl:missing('fetch')
  });
  const fast=app?null:router();
  registerMessageQueueRoutes(app||fast.app,runtime);
  return {time,data,request:fast?.request,runtime,async close(){runtime.stop();await runtime.flush()}};
}
async function httpServer(app) {
  const server=app.listen(0,'127.0.0.1');
  await once(server,'listening');
  const url=`http://127.0.0.1:${server.address().port}`;
  return {url,async close(){
    const closed=once(server,'close');
    server.close();
    server.closeAllConnections();
    await closed;
  }};
}
async function diskQueue(scratch,options={}) {
  const express=dep('express');
  const app=express();
  app.use(express.json());
  const dir=fs.mkdtempSync(path.join(scratch,'queue-'));
  const q=createQueue({...options,app,dir});
  const server=await httpServer(app);
  return {...q,dir,request:(url,init={})=>{
    assert.ok(url.startsWith('/api/message-queue'));
    return fetch(server.url+url,{method:init.method,body:init.body,headers:{'content-type':'application/json'},redirect:'error'});
  },async close(){
    try {await server.close();await q.close()} finally {fs.rmSync(dir,{recursive:true,force:true})}
  }};
}
module.exports={directory,sessionId,target,queuePath,config,createQueue,diskQueue,httpServer,baseData};
