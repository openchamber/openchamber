import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { resolve } from 'node:path';
const load = name => import(resolve(process.argv[2], `lib/${name}.js`));
const { configureOpenCodeCredentials } = await load('opencode/auth');
const { configureOpenCodeRuntimeProviders } = await load('small-model/client');
const { readOpenCodeVoiceModels, generateOpenCodeSpeech, OpenCodeVoiceError, transcribeWithOpenCode } = await load('tts/opencode-voice');
const { OpenCodeTranscriptionSession } = await load('dictation/opencode-session');
const entered = Promise.withResolvers();
const disconnected = Promise.withResolvers();
const calls = [];
const id = 'gpt-4o-mini-tts';
const server = createServer(async (req,res) => {
  const path = new URL(req.url,'http://localhost').pathname;
  const json = (data,status = 200) => res.writeHead(status,{'content-type':'application/json'}).end(JSON.stringify(data));
  if (path === '/api/info') return json({version:'2.6.0'});
  if (path === '/api/plugin') return json({data:[{id:'one'}]});
  if (path === '/api/provider') return json({data:[{id:'example',name:'Example'}]});
  if (path === '/api/model') return json({data:[{id,name:id,modelID:id,providerID:'example',enabled:true,type:'speech'}]});
  const chunks=[];
  for await (const chunk of req) chunks.push(chunk);
  const body=JSON.parse(Buffer.concat(chunks).toString());
  assert.equal(req.headers['x-opencode-directory'],'%2Fvoice-fixture');
  calls.push(body.format ?? body.language);
  if(body.language==='uk') return json({data:{text:'так'}});
  if(body.language==='de') {
    res.once('close',()=>disconnected.resolve());
    entered.resolve();
    return;
  }
  if(body.text==='bad') return json({_tag:'ProviderRequestError',message:'Fixture sent an invalid stream event',providerID:'example',reason:'provider'},502);
  if(body.format==='mp3') return json({_tag:'InvalidRequestError',message:'only accepts raw PCM as an explicit format'},400);
  res.writeHead(200,{'content-type':'audio/mpeg'}).end(Buffer.alloc(480));
});
server.listen(0,'127.0.0.1');await once(server,'listening');
configureOpenCodeCredentials({list:async()=>[],launchEnvironment:()=>({OPENCODE_CONFIG_DIR:'/voice-fixture'})});
configureOpenCodeRuntimeProviders({buildOpenCodeUrl:()=>`http://127.0.0.1:${server.address().port}/`,getOpenCodeAuthHeaders:()=>({})});
const deadline=setTimeout(()=>assert.fail('cancel did not disconnect the request'),10000);
try {
  const models=await readOpenCodeVoiceModels();
  assert.equal(models.speech[0].provider,'Example');
  assert(models.speech[0].voices.includes('marin'));
  const input={model:`example/${id}`,signal:AbortSignal.timeout(5000)};
  const result=await generateOpenCodeSpeech({...input,text:'read'});
  assert.equal(result.contentType,'audio/wav');
  assert.equal(result.buffer.readUInt32LE(24),24000);
  await assert.rejects(generateOpenCodeSpeech({...input,text:'bad'}), error => error instanceof OpenCodeVoiceError && error.status===502 && error.reasonCode==='provider_response_unreadable');
  assert.equal(await transcribeWithOpenCode({...input,wav:result.buffer,language:'uk'}),'так');
  const session=new OpenCodeTranscriptionSession({model:input.model,language:'de'});
  await session.connect();
  const failed=once(session,'error');
  session.appendPcm16(Buffer.alloc(40));session.commit();
  await entered.promise;
  session.close();
  const [error]=await failed;
  assert.equal(error.name,'AbortError');
  await disconnected.promise;
  assert.deepEqual(calls,['mp3','pcm','mp3','uk','de']);
  console.log(calls);
} finally {
  clearTimeout(deadline);
  configureOpenCodeCredentials(null);
  configureOpenCodeRuntimeProviders(null);
  server.close();server.closeAllConnections();
}
