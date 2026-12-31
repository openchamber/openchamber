import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, rmSync, mkdirSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';

const temp = mkdtempSync(join(tmpdir(),'config-callbacks-'));
const root = join(temp,'user');
Object.assign(process.env,{HOME:temp,XDG_CONFIG_HOME:temp,OPENCODE_CONFIG_DIR:root});
delete process.env.OPENCODE_CONFIG;
delete process.env.OPENCODE_CONFIG_CONTENT;
const load = name => import(pathToFileURL(resolve(process.argv[2], 'lib', name+'.js')));
try {
  mkdirSync(root);
  const cfg = join(root,'opencode.json');
  writeFileSync(cfg,JSON.stringify({
    agents:{tester:{system:'{file:./agent.txt}',model:'p/m',request:{body:{temperature:0.75}}}},
    commands:{greet:{template:'{file:./command.txt}'}},
  }));
  const a=await load('opencode/agents');
  const b=await load('opencode/commands');
  a.updateAgent('tester',{prompt:'new prompt',temperature:null},null);
  b.updateCommand('greet',{template:'new command'},null);
  assert.equal(readFileSync(join(root,'agent.txt'),'utf8'),'new prompt');
  assert.equal(readFileSync(join(root,'command.txt'),'utf8'),'new command');
  assert.equal(a.getAgentConfig('tester',null).config.system,'{file:./agent.txt}');
  assert.equal(a.getAgentConfig('tester',null).config.request,undefined);
  assert.equal(b.getCommandConfig('greet',null).config.template,'{file:./command.txt}');
  const {registerConfigEntityRoutes}=await load('opencode/config-entity-routes');
  const {registerBehaviorConfigRoutes}=await load('opencode/behavior-config-routes');
  const {markHubRequest}=await load('upstreams/own-origin');
  const handlers=new Map();
  const app=Object.fromEntries(['get','post','patch','delete','use','put'].map(method=>[method,(paths,handler)=>{
    for (const path of [paths].flat()) handlers.set(method+' '+path,handler);
  }]));
  const response={status(code){this.code=code;return this;},json(body){this.body=body;return this;}};
  const req={params:{name:'demo'},query:{},path:'/api/config/mcp/demo',body:{type:'remote',url:'local',disabled:true}};
  const original={name:'demo',type:'remote',url:'hidden',headers:{private:'fixture'}};
  let patch;
  const conflict={conflict:true};
  registerConfigEntityRoutes(app,{
    resolveOptionalProjectDirectory:async request=>{assert.equal(request,req);return {directory:null};},
    getMcpConfig:()=>original,
    updateMcpConfig(name,updates){patch=updates;return {name};},
    updateAgent(name,updates,dir,guard){
      assert.equal(updates,req.body);
      assert.equal('overrideRevision' in updates,false);
      assert.equal(guard.overrideRevision,'revision');
      return conflict;
    },
  });
  const get=handlers.get('get /api/config/mcp/:name');
  assert.equal(await get(req,response),undefined);
  assert.equal(response.body,original);
  markHubRequest(req,'fixture');
  await get(req,response);
  assert.equal(response.body.url,undefined);
  assert.equal(response.body.headers,undefined);
  await handlers.get('patch /api/config/mcp/:name')(req,response);
  assert.equal(response.code,500);
  assert.equal(patch,undefined);
  delete req.body.url;
  await handlers.get("patch /api/config/mcp/:name")(req,response);
  assert.deepEqual(patch,{disabled:true});
  req.body={overrideRevision:'revision',removeIfEmpty:true};
  assert.equal(await handlers.get('patch /api/config/agents/:name')(req,response),response);
  assert.equal(response.code,409);
  assert.equal(response.body,conflict);
  let calls=0;
  registerBehaviorConfigRoutes(app,async()=>({directory:null}),directory=>{
    assert.equal(directory,null);
    return {debug:{location:{list:async()=>{ calls++; return []; }}}};
  });
  req.body={enabled:true};
  for(const name of ['skill-mcp','mcp-apps']) {
    const put=handlers.get(`put /api/config/${name}`);
    assert.equal(await put(req,response),response);
    assert.equal(response.body.changed,true);
    await put(req,response);
    assert.equal(response.body.changed,false);
    handlers.get(`get /api/config/${name}`)(req,response);
    assert.equal(response.body.enabled,true);
  }
  assert.equal(calls,2);
  console.log(JSON.stringify({calls,patch,handlers:handlers.size}));
} finally { rmSync(temp,{force:true,recursive:true}); }
