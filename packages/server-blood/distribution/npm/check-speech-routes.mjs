import { createRequire } from 'node:module';
import { once } from 'node:events';
import { resolve } from 'node:path';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';
const dir = mkdtempSync(resolve(tmpdir(), 'speech-routes-'));
process.env.OPENCHAMBER_DATA_DIR = dir;
const express = createRequire(import.meta.url)(process.argv[3] || 'express');
const root = resolve(process.argv[2], 'lib/tts');
const { registerTtsRoutes, speechVoiceHeaderValue } = await import(`${root}/routes.js`);
const { detectSayTtsCapability } = await import(`${root}/capability-runtime.js`);
const app = express();
app.use(express.json());
registerTtsRoutes(app, { sayTTSCapability: detectSayTtsCapability({platform:'linux'}) });
const server = app.listen(0,'127.0.0.1');
await once(server,'listening');
const url = `http://127.0.0.1:${server.address().port}/api`;
async function request(path, method, data, status) {
  const response = await fetch(url+path,{method,headers:data ? {'content-type':'application/json'} : {},body:JSON.stringify(data)});
  const answer = await response.json();
  assert.equal(response.status,status,JSON.stringify(answer));
  return answer;
}
try {
  assert.equal(speechVoiceHeaderValue('Марія A'),encodeURIComponent('Марія A'));
  assert.equal((await request('/tts/say/status','GET',undefined,200)).reason,'Not macOS');
  await request('/tts/speak','POST',undefined,415);
  await request('/tts/speak','POST',{text:'hello',endpointPath:'voice'},400);
  await request('/voice/opencode/speech','POST',{text:'hello',model:'bad'},400);
  await request('/voice/token','POST',{},410);
  const keys = await request('/voice/keys','PUT',{openaiCompatible:'fixture'},200);
  assert.equal(keys.openaiCompatible,true);
  const approval = await request('/tts/voices/approval','POST',{keyId:keys.openaiCompatibleKeyId,baseURL:url},200);
  assert.equal(approval.approval,'added');
  console.log('voice routes passed');
} finally {server.close();server.closeAllConnections();rmSync(dir,{recursive:true,force:true});}
