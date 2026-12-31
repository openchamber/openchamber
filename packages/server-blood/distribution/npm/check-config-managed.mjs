import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';

const temp = await fs.mkdtemp(path.join(tmpdir(), 'config-managed-'));
Object.assign(process.env,{ HOME:temp, XDG_CONFIG_HOME:temp, OPENCHAMBER_DATA_DIR:temp });
const load = name => import(pathToFileURL(path.resolve(process.argv[2], 'lib/opencode', `${name}.js`)));
const instanceDir = path.join(temp,'instance');
const dataDir = path.join(temp,'data');
const options = [];
const marker = { $openchamberPluginSecret:1 };
let supported = false;
let catalog = [{package:'file:///test',options:{visible:'yes',private:marker}}];
let pause;
let error;
const events = [];
const deps = {
  fsPromises:{ ...fs, async rename(src,dst) {
    if(error && dst.endsWith(runtime.filePath.slice(instanceDir.length))) throw error;
    await fs.rename(src,dst);
  } }, path, dataDir, instanceDir, env:{OPENCHAMBER_PLUGIN_KEY_FILE:'local-key-path'},
  agentToolRuntime:{
    async materializePlugin(flags,dir){ options.push(flags); return path.join(dir,'agent'); },
    createChildEnv(){ return {node:'callback'}; },
  },
  readSettings:()=>({agentImageToolEnabled:true,agentWebToolEnabled:false,titleModelOverride:'vendor/model'}),
  getOpenCodePluginSecretSupport:()=>supported,
  getOpenCodePluginDelivery:()=> 'file',
  listExtensionPlugins:async()=>{
    const entries = catalog;
    events.push('start');
    if (pause) { const barrier=pause; pause=null; barrier.started(); await barrier.pending; }
    events.push('end');
    return entries;
  },
  materializeAuthoringCommands:async()=>({custom:{description:'fixture',template:'local'}}),
  listExtensionSkillDirectories:async()=>['/local/skills'],
};
let runtime;
try {
  const api=await load('managed-config-file');
  assert.equal(api.retireClaudePlugin,(await load('retired-plugins')).retireClaudePlugin);
  runtime=api.createManagedConfigRuntime(deps);
  const read=async file=>JSON.parse(await fs.readFile(file,'utf8'));
  assert.equal(runtime.ownsConfigFile(),true);
  assert.equal(runtime.filePath,path.join(instanceDir,api.MANAGED_CONFIG_FILE_NAME));
  assert.equal(runtime.readExternalBridgeToken(),null);
  assert.deepEqual(await runtime.syncExternalBridge(),{active:false});
  const env = await runtime.buildManagedChildEnv();
  assert.deepEqual(env,{node:'callback',OPENCODE_CONFIG:runtime.filePath});
  assert.equal((await fs.stat(runtime.filePath)).mode & 0o777,0o600);
  const doc = await read(runtime.filePath);
  assert.deepEqual(doc.plugins.at(-1),{package:'file:///test',options:{visible:'yes'}});
  assert.equal(doc.agents.title.model,'vendor/model');
  assert.equal(doc.commands.custom.template,'local');
  assert.equal(doc.skills.at(-1),'/local/skills');
  assert.equal(options[0].includeImage,true);
  assert.equal(options[0].includeWeb,false);
  supported=true;
  const bundled=await runtime.buildManagedChildEnv();
  assert.equal(bundled.OPENCHAMBER_PLUGIN_SECRETS_DIR,dataDir);
  assert.equal(bundled.OPENCHAMBER_PLUGIN_KEY_FILE,'local-key-path');
  assert.deepEqual((await read(runtime.filePath)).plugins.at(-1),catalog[0]);
  let enter,release;
  const started=new Promise(resolve=>{enter=resolve;});
  pause={started:enter,pending:new Promise(resolve=>{release=resolve;})};
  const first=runtime.refreshManagedConfigFile();
  await started;
  catalog=['file:///new'];
  const second=runtime.refreshManagedConfigFile({pluginOptions:true});
  release();
  await Promise.all([first,second]);
  assert.deepEqual(events.slice(-4),['start','end','start','end']);
  assert.equal((await read(runtime.filePath)).plugins.at(-1),catalog[0]);
  error = new Error('injected rename failure');
  await assert.rejects(runtime.refreshManagedConfigFile(),err=>err===error);
  error = undefined;
  assert.equal((await fs.readdir(instanceDir)).some(name=>name.includes('.tmp-')),false);
  assert.equal((await read(runtime.filePath)).plugins.at(-1),catalog[0]);
  await runtime.refreshManagedConfigFile();
  const previous = path.join(temp,'previous');
  assert.equal(await runtime.managedChildMatches(previous),false);
  await fs.cp(instanceDir,previous,{recursive:true});
  const old = path.join(previous,api.MANAGED_CONFIG_FILE_NAME);
  await fs.writeFile(old,(await fs.readFile(old,'utf8')).replaceAll(instanceDir,previous));
  assert.equal(await runtime.managedChildMatches(previous),true);
  runtime.useManagedChildDirectory(previous);
  catalog=['file:///adopted'];
  await runtime.refreshManagedConfigFile();
  assert.equal((await read(old)).plugins.at(-1),catalog[0]);
  assert.equal((await read(runtime.filePath)).plugins.at(-1),'file:///new');
  runtime.stopPluginReloads();
  const external=api.createManagedConfigRuntime({...deps,env:{OPENCODE_CONFIG:'external',OPENCODE_CONFIG_CONTENT:'{"keep":true}'}});
  try {
    const wrapped = JSON.parse((await external.buildManagedChildEnv()).OPENCODE_CONFIG_CONTENT);
    assert.equal(wrapped.keep,true);
    assert.ok(wrapped.plugins.includes('file:///adopted'));
    assert.deepEqual(await external.refreshManagedConfigFile(),{updated:false,reason:'external-config'});
  } finally { await external.close(); }
  console.log(JSON.stringify({flags:options[0],events,permissions:doc.permissions,disabled:doc.plugins.filter(item=>typeof item==='string'&&item.startsWith('-'))}));
} finally {
  await runtime?.close();
  await fs.rm(temp,{recursive:true,force:true});
}
