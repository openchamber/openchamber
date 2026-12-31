import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';

const home = await fs.mkdtemp(path.join(tmpdir(), 'config-bridge-'));
Object.assign(process.env,{ HOME:home, XDG_CONFIG_HOME:home, OPENCHAMBER_DATA_DIR:home });
const load = name => import(pathToFileURL(path.resolve(process.argv[2], 'lib/opencode', `${name}.js`)));
let runtime;
try {
  const {createManagedConfigRuntime} = await load('managed-config-file');
  const {EXTERNAL_BRIDGE_FILE_NAME} = await load('external-plugin-bridge');
  const express = createRequire(path.resolve(process.argv[3],'package.json'))('express');
  const app = express();
  const dataDir = path.join(home,'data');
  const instanceDir = path.join(home,'instance');
  const token = randomUUID();
  let calls = 0;
  runtime = createManagedConfigRuntime({
    instanceDir, path, dataDir, fsPromises:fs, env:{}, readSettings:()=>({}),
    getOpenCodePluginDelivery:()=> 'none',
    materializeAuthoringCommands:async target=>{
      assert.equal(target,instanceDir);
      return {fixture:{template:'test',description:'fixture'}};
    },
    agentToolRuntime:{ensureBridgeCredentials(){ calls++; return {url:'http://127.0.0.1:1',token}; }},
  });
  runtime.registerExternalBridgeRoutes(app, async()=>false);
  const paths=app.router.stack.map(layer=>layer.route?.path).filter(Boolean);
  assert.ok(paths.includes('/api/config/external-opencode-plugin'));
  assert.equal(runtime.readExternalBridgeToken(),null);
  const file=path.join(dataDir,EXTERNAL_BRIDGE_FILE_NAME);
  assert.deepEqual(await runtime.syncExternalBridge(),{active:true});
  assert.ok(runtime.readExternalBridgeToken()===token);
  const doc=JSON.parse(await fs.readFile(file,'utf8'));
  assert.ok(doc.token===token);
  assert.equal(doc.commands.find(item=>item.name==='fixture').template,'test');
  assert.ok(doc.skills.some(item=>item.path.startsWith(instanceDir)));
  await runtime.close();
  assert.equal(runtime.readExternalBridgeToken(),null);
  await assert.rejects(fs.stat(file),{code:'ENOENT'});
  assert.equal(calls,1);
  console.log(JSON.stringify({paths,calls,commands:doc.commands.map(item=>item.name)}));
} finally {
  await runtime?.close();
  await fs.rm(home,{recursive:true,force:true});
}
