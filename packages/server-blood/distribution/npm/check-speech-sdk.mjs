import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { createServer } from 'node:http';
import { once } from 'node:events';
const load = name => import(resolve(process.argv[2],`lib/tts/${name}.js`));
const { detectTextLanguage, pickVoiceForLanguage, languageOfLocale } = await load('language-detect');
assert.equal(detectTextLanguage('Він читає Dictation Engine.').language,'uk');
assert.equal(detectTextLanguage('The English translation').latinEvidence.matches,1);
assert.equal(languageOfLocale('EN-us'),'en');
assert.equal(pickVoiceForLanguage('en',[{locale:'en_US',name:'A'},{locale:'en_US',name:'B (Premium)'}]),'B (Premium)');
const { normalizeEndpointPath, createEndpointPathFetch } = await load('endpoint-path');
for(const path of ['//host','%2e%2e','one/%20','a%2fb','%zz','a b','a#b','/']) assert(normalizeEndpointPath(path).error,path);
assert.equal(normalizeEndpointPath(' voice/custom ').value,'/voice/custom');
const req = new Request('http://localhost/original');
const init = {signal: new AbortController().signal};
await createEndpointPathFetch({defaultPath:'/original',endpointPath:'/other',baseFetch(input,options){assert.equal(input,req);assert.equal(options,init);return new Response();}})(req,init);
const { normalizeCustomOpenAIBaseURL: base } = await load('base-url');
assert.equal(base('http://[::1]:8000/v1///?q=1').value,'http://[::1]:8000/v1');
assert.equal(base('file:///tmp/x').code,'invalid_base_url');
const { loadOpenAI } = await load('openai-sdk');
assert.equal(loadOpenAI(),loadOpenAI());
const api = await load('index');
const service = await load('service');
assert.equal(api.ttsService,service.ttsService);
assert.equal(api.TTSService,service.TTSService);
assert.equal(api.TTS_VOICES,service.TTS_VOICES);
assert.equal(api.transcribeAudio,(await load('stt')).transcribeAudio);
const { KeyedCallRefusal } = await load('keyed-call');
const { listCustomServerVoices, parseVoiceList } = await load('voices');
assert.deepEqual(parseVoiceList('{"voices":[null," a ",{},2,{"name":"b"},{"id":"a"}]}'),['a','b']);
const requests=[];
const server = createServer(async (req,res)=>{
  const chunks=[];
  for await (const chunk of req) chunks.push(chunk);
  const body=Buffer.concat(chunks).toString();
  requests.push(req.url);
  assert.equal(req.headers.authorization,'Bearer fixture');
  if(req.url==='/v1/say') {
    assert.deepEqual(JSON.parse(body),{model:'gpt-4o-mini-tts',voice:'coral',input:'read',speed:1,response_format:'mp3'});
    res.setHeader('content-type','audio/x-wav;rate=16000'); res.end('audio'); return;
  }
  res.setHeader('content-type','application/json');
  if(req.url==='/v1/hear') {assert.match(body,/audio.wav/); res.end('{"text":"ok"}');return;}
  if(req.url==='/v1/audio/voices'){res.end('{"data":[{"voices":["A",{"name":"B"}]}]}');return;}
  res.end('{"text":"fixture"}');
});
server.listen(0,'127.0.0.1'); await once(server,'listening');
try {
  const baseURL=`http://127.0.0.1:${server.address().port}/v1`;
  const options={baseURL,providerKey:'fixture'};
  assert.deepEqual(await listCustomServerVoices(baseURL,options),{voices:['A','B']});
  assert.deepEqual(await api.ttsService.generateSpeechStream({...options,text:'read',instructions:'ignored',endpointPath:'say'}),{buffer:Buffer.from('audio'),contentType:'audio/wav'});
  const audio={...options,mimeType:'audio/wave',audioBuffer:Buffer.from('pcm'),model:'test'};
  assert.equal(await api.transcribeAudio({...audio,endpointPath:'hear'}),'ok');
  await assert.rejects(api.transcribeAudio(audio),KeyedCallRefusal);
  console.log(requests);
} finally {server.close();server.closeAllConnections();}
