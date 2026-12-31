import assert from 'node:assert/strict';
import { once, EventEmitter } from 'node:events';
import { setImmediate as tick } from 'node:timers/promises';
import { resolve } from 'node:path';
const load = name => import(resolve(process.argv[2], `lib/dictation/${name}.js`));
const { PendingTranscriptionSession: Pending } = await load('pending-session');
const { resumeOptionsOf, sameResumeOptions } = await load('stream-resume-options');
const { createTranscriptCorrector } = await load('transcript-correction');
const vocabulary = ['voice'];
const opts = { provider: 'openai-compatible', openaiCompatible: { prompt: ' test ', baseUrl: 'url' }, localVocabulary: vocabulary, correct: 1 };
const normalized = resumeOptionsOf(opts);
assert.equal(normalized.localVocabulary, vocabulary);
assert.equal(normalized.openaiPrompt,'test');
assert.equal(normalized.correct,false);
assert(sameResumeOptions(normalized,resumeOptionsOf(opts)));
assert(!sameResumeOptions(normalized,resumeOptionsOf({...opts,localVocabulary:[...vocabulary]})));
const calls = [];
const audio = Buffer.from('audio');
const session = Object.assign(new EventEmitter(), {
  requiredSampleRate:16000,
  appendPcm16(chunk) { assert.equal(chunk,audio); assert.equal(this,session); calls.push('append'); },
  clear() { calls.push('clear'); }, commit() { calls.push('commit'); }, close() { calls.push('close'); },
});
const pending = new Pending({connect:async()=>({session})});
pending.appendPcm16(audio); pending.clear(); pending.commit();
await tick();
const cause = new Error('test');
const error = once(pending,'error');
session.emit('error',cause);
assert.equal((await error)[0],cause);
pending.close(); pending.close(); pending.commit();
const late = new Pending({connect:async()=>({session})});
late.close(); await tick();
assert.deepEqual(calls,['append','clear','commit','close','close']);
const refused = new Pending({connect:async()=>({error:'offline',retryable:false,reasonCode:'fixture'})});
const [refusal] = await once(refused,'error');
assert.equal(refusal.retryable,false);
assert.equal(refusal.reasonCode,'fixture');
let signal;
const correct = createTranscriptCorrector({ timeoutMs: 10, generate: input => { signal = input.signal; return new Promise(()=>{}); } });
const hold = setTimeout(()=>assert.fail('correction did not time out'),2000);
assert.equal(await correct('test'),'test');
clearTimeout(hold);
assert(signal.aborted);
console.log(normalized,calls);
