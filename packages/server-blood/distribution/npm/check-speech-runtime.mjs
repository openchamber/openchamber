import { createRequire } from 'node:module';
import { EventEmitter, once } from 'node:events';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtempSync, rmSync } from 'node:fs';
import assert from 'node:assert/strict';
const require = createRequire(import.meta.url);
const express = require(process.argv[3] || 'express');
const root = resolve(process.argv[2], 'lib/dictation');
const dir = mkdtempSync(resolve(tmpdir(),'speech-runtime-'));
process.env.OPENCHAMBER_DATA_DIR = dir;
const { createDictationRuntime } = await import(`${root}/runtime.js`);
const { createDictationService, preferredSpeaker } = await import(`${root}/service.js`);
const service = createDictationService({ modelsDir: dir });
const app = express();
const server = createServer(app);
let starts = 0;
let closed = 0;
const fragments = [];
const runtime = createDictationRuntime({app,server,express,modelsDir:dir,
  isRequestOriginAllowed: () => true,
  rejectWebSocketUpgrade(socket,status) {socket.end(`HTTP/1.1 ${status} Rejected\r\n\r\n`);},
  service:{...service, async createSttSession() {
    starts++;
    return {session:Object.assign(new EventEmitter(),{requiredSampleRate:16000,
      appendPcm16(b){fragments.push(b.toString('hex'));}, clear(){fragments.length=0;}, close(){closed++;},
      commit(){ this.emit('committed',{segmentId:'one'});queueMicrotask(()=>this.emit('transcript',{segmentId:'one',transcript:'tested',isFinal:true})); },
    })};
  }},
});
server.listen(0,'127.0.0.1');await once(server,'listening');
const address=`127.0.0.1:${server.address().port}/api/dictation`;
const socketURL=`ws://${address}/ws`;
const timeout=setTimeout(()=>assert.fail('socket timed out'),10000);
const sockets=[];
async function open() {
  const ws=new WebSocket(socketURL);
  sockets.push(ws);
  const inbox=[];
  const waiters=[];
  ws.addEventListener('message',ev=>{
    const value=JSON.parse(ev.data);
    if(waiters.length) waiters.shift()(value); else inbox.push(value);
  });
  const next=()=>inbox.length?Promise.resolve(inbox.shift()):new Promise(resolve=>waiters.push(resolve));
  const send=(type,fields={})=>ws.send(JSON.stringify({type,dictationId:'a',...fields}));
  assert.deepEqual(await next(),{type:'ready',opencodeVoice:true});
  return {next,send,ws};
}
try {
  const voice = { language:'uk', model:'holos-uk-v1', speakerId:0 };
  assert.equal(preferredSpeaker([voice],'uk'),voice);
  assert.equal(preferredSpeaker([{...voice,speakerId:99}],'uk'),undefined);
  assert.equal((await service.getStatus()).reasonCode,'models_missing');
  assert.equal((await service.getStatus({provider:'openai-compatible'})).available,true);
  assert.equal((await service.createSttSession({provider:'openai-compatible'})).reasonCode,'stt_not_configured');
  assert.equal((await service.synthesizeSpeech({text:'test',model:'supertonic-3'})).reasonCode,'models_missing');
  const request = async (path, data) => fetch(`http://${address}${path}`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(data)});
  const refusal=await request('/models/supertonic-3/download',{});
  assert.equal(refusal.status,400);
  assert.match((await refusal.json()).error,/license/);
  assert.equal((await request('/tts/speak',{text:' '})).status,400);
  assert.equal((await request('/tts/speak',{text:'read',model:'supertonic-3'})).status,503);
  const first=await open();
  first.send('start',{format:'pcm'});
  assert.equal((await first.next()).ackSeq,-1);
  first.send('chunk',{seq:0,audio:'AAQ='});
  assert.equal((await first.next()).ackSeq,0);
  first.ws.close(); await once(first.ws,'close');
  const second=await open();
  second.send('start',{format:'pcm'});
  assert.equal((await second.next()).ackSeq,0);
  assert.equal(starts,1);
  second.send('finish',{finalSeq:0});
  assert.equal((await second.next()).type,'finish_accepted');
  assert.equal((await second.next()).type,'partial');
  const final=await second.next();
  assert.deepEqual(final,{type:'final',dictationId:'a',text:'tested'});
  second.send('start',{format:'pcm'});
  assert.deepEqual(await second.next(),final);
  second.send('cancel');second.send('start',{format:'pcm'});
  assert.equal((await second.next()).ackSeq,-1);
  second.send('cancel');second.send('ping');
  assert.deepEqual(await second.next(),{type:'pong'});
  assert.equal(closed,2);
  assert.deepEqual(fragments,['0004']);
  console.log('model status, service, resume, replay, cancel passed');
} finally {
  clearTimeout(timeout);
  runtime.stop();
  assert.equal(server.listenerCount('upgrade'),0);
  for(const socket of sockets) socket.close();
  server.close();server.closeAllConnections();
  rmSync(dir,{recursive:true,force:true});
}
