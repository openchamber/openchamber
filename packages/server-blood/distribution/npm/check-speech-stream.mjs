import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { EventEmitter } from 'node:events';
import { setImmediate as tick } from 'node:timers/promises';
const { DictationStreamManager } = await import(resolve(process.argv[2],'lib/dictation/stream-manager.js'));
const output = [];
let instance;
let corrections;
let closed = 0;
const received = [];
const manager = new DictationStreamManager({ emit: m => output.push(m),
  async createSttSession() {
    const session = Object.assign(new EventEmitter(), { requiredSampleRate:16000, close(){closed++;},clear(){received.push('clear');},
      commit(){this.emit('committed',{segmentId:this});}, appendPcm16(b){received.push(b.readInt16LE(0));} });
    instance = session;
    return {session};
  }, correctTranscript: () => new Promise(resolve=>{corrections=resolve;}),
});
const chunk = (seq,n) => manager.handleChunk({dictationId:'x',seq,audioBase64:Buffer.from([0,n]).toString('base64')});
try {
  const late = manager.handleStart('x','pcm');
  manager.handleCancel('x'); await late;
  assert.equal(closed,1);
  await manager.handleStart('x','pcm');
  chunk(1,3); chunk(1,7); chunk(0,2); chunk(0,4);
  assert.deepEqual(received,[512,768]);
  const original = instance;
  await manager.handleStart('x','pcm'); assert.equal(instance,original);
  manager.handleFinish('x',1);
  assert.equal(output.at(-1).payload.timeoutMs,26500);
  instance.emit('transcript',{segmentId:instance,transcript:'first',isFinal:true});
  assert.equal(output.at(-1).payload.text,'first'); assert.equal(manager.streams.size,0);
  await manager.handleStart('x','pcm',{correct:true});
  chunk(0,4); manager.handleFinish('x',0);
  instance.emit('transcript',{segmentId:instance,transcript:'second',isFinal:true});
  manager.handleCancel('x'); corrections('late'); await tick();
  assert.equal(output.filter(m=>m.type==='final').length,1);
  await manager.handleStart('x','pcm');
  const state = manager.streams.get('x'); state.segmentMinBytes=2;
  const frames = Buffer.alloc(8000); frames.fill(0x20,0,1600);
  manager.forwardAudio(state,frames);
  assert.equal(state.bytesSinceCommit,3200);
  assert.equal(state.quietRunFrames,4);
  assert.equal(state.committedSegmentIds[0],instance);
  original.emit('transcript',{segmentId:original,transcript:'stale',isFinal:true});
  assert(!JSON.stringify(output).includes('stale'));
  console.log(JSON.stringify(output));
} finally { manager.cleanupAll(); }
