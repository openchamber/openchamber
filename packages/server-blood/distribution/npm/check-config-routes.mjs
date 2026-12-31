import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';

const express = createRequire(resolve(process.argv[3], 'package.json'))('express');
const app = express();
const home = mkdtempSync(join(tmpdir(), 'config-routes-'));
const dir = join(home,'checkout');
const load = name => import(pathToFileURL(resolve(process.argv[2], 'lib/opencode', `${name}.js`)));
Object.assign(process.env,{ HOME:home, XDG_CONFIG_HOME:home, OPENCODE_CONFIG_DIR:join(home,'user') });
delete process.env.OPENCODE_CONFIG;
delete process.env.OPENCODE_CONFIG_CONTENT;
let server;
try {
  mkdirSync(dir);
  writeFileSync(join(dir,'opencode.json'), JSON.stringify({websearch:false}));
  const {registerConfigEntityRoutes} = await load('config-entity-routes');
  const {registerBehaviorConfigRoutes} = await load('behavior-config-routes');
  const results = [];
  let original;
  const resolveDirectory = async req => {
    assert.equal(req, original);
    if (req.query.error) return {error:'invalid checkout'};
    return {directory:req.query.directory === 'repo' ? dir : null};
  };
  app.use(express.json(),(req,_res,next) => { original = req; next(); });
  const commands = await load('commands');
  registerConfigEntityRoutes(app, {
    ...await load('agents'), ...commands,
    resolveOptionalProjectDirectory:resolveDirectory,
    getCommandConfig(name, directory) {
      if (name === 'broken') throw new Error('unreadable');
      return commands.getCommandConfig(name,directory);
    },
    getMcpConfig:()=>null,
    listMcpConfigs:()=>[],
    updateMcpConfig(name) { throw new Error(`MCP server "${name}" not found`); },
    createMcpConfig(name,config,directory,scope) { return {name,config,scope}; },
    deleteMcpConfig:()=>({deleted:true}),
    listSnippets:()=>[], getSnippet:()=>null,
    previewSnippet:content=>`preview:${content}`, expandSnippets:text=>`expanded:${text}`,
    createSnippet(name,config,directory,scope) { assert.equal(config, original.body); return { name,scope }; },
    updateSnippet() { throw new Error('already exists'); }, deleteSnippet() { throw new Error('Snippet name invalid'); },
  });
  registerBehaviorConfigRoutes(app,resolveDirectory, directory=>{
    assert.equal(directory,null);
    return {config:{get:async()=>[{type:'document',info:{websearch:false}},{type:'document',info:{websearch:{provider:'test'}}}]}};
  });
  server=app.listen(0,'127.0.0.1');
  await once(server,'listening');
  async function check(method,path,status=200,body) {
    const response=await fetch(`http://127.0.0.1:${server.address().port}/api/config/${path}`,{
      method,headers:{'content-type':'application/json'},body:JSON.stringify(body),
    });
    const text=await response.text();
    assert.equal(response.status,status,`${method} ${path}: ${text}`);
    const result=JSON.parse(text);
    results.push(JSON.stringify(result, (key,value)=>key==='revision'?'revision':value).replaceAll(home,'HOME'));
    return result;
  }
  await check('GET','agents/a%2F..%2Fb',400);
  await check('GET','disabled-agents?error=1',400);
  await check('POST','agents/a',400,{scope:'project'});
  await check('POST','agents/a',200,{description:'test'});
  await check('GET','agents/a');
  await check('GET','agents/a/config');
  await check('GET','agents/a/permissions');
  await check('PATCH','agents/a',409,{removeIfEmpty:true,overrideRevision:'stale',description:null});
  await check('DELETE','agents/a');
  await check('POST','commands/c',200,{template:'hello'});
  await check('GET','commands/c');
  await check('GET','commands/c/config');
  await check('PATCH','commands/c',200,{template:'updated'});
  assert.equal((await check('GET','command-configs?name=broken&name=c')).commands.length,1);
  await check('GET','command-configs?name=..',400);
  await check('DELETE','commands/c');
  await check('GET','machine-mcp');
  await check('GET','mcp/m',404);
  await check('POST','mcp/m',200,{type:'local',scope:'user'});
  await check('PATCH','mcp/m',404,{});
  await check('DELETE','mcp/m');
  await check('GET','snippets');
  await check('GET','snippets/a',404);
  await check('POST','snippets/expand',200,{content:0});
  await check('POST','snippets/expand',200,{text:'a'});
  await check('POST','snippets/a',200,{});
  await check('PATCH','snippets/a',409,{});
  await check('DELETE','snippets/a',400);
  await check('PUT','websearch',400,{selection:true});
  await check('GET','websearch?directory=missing',404);
  await check('PUT','websearch?directory=repo',409,{selection:'test'});
  await check('PUT','websearch?scope=machine',200,{selection:false});
  assert.equal((await check('GET','websearch?scope=machine')).selection,false);
  assert.equal((await check('GET','websearch?view=selection')).selection,'test');
  await check('PUT','warming',400,{enabled:1});
  await check('PUT','warming',200,{enabled:true});
  for(const path of ['skill-mcp','mcp-apps']) {
    await check('GET',path);
    await check('PUT',path,400,{});
  }
  await check('PUT','video-model',400,{model:'broken'});
  await check('PUT','video-model',200,{model:'local/fixture'});
  await check('GET','video-model');
  await check('PUT','compaction',400,{buffer:-1});
  await check('PUT','compaction',200,{auto:false,buffer:'20%'});
  console.log(JSON.stringify(results.map(text=>JSON.parse(text, (key,value)=>value && !Array.isArray(value) && typeof value==='object' ? Object.fromEntries(Object.entries(value).sort(([a],[b])=>a.localeCompare(b))) : value))));
} finally {
  server?.close();
  rmSync(home,{force:true,recursive:true});
}
