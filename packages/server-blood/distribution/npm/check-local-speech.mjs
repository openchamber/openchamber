import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';

const [server, mode, models, clip] = process.argv.slice(2);
const local = resolve(server, 'lib/dictation/local');
const load = name => import(`${local}/${name}.js`);
const { DictationWorkerClient, WorkerBackedTranscriptionSession } = await load('worker-client');
const catalog = await load('model-catalog');
const client = new DictationWorkerClient({ requestTimeoutMs: 90000 });
async function shutdown() {
  const closed = client.worker && once(client.worker, 'exit');
  client.shutdown();
  await closed;
}
try {
  if (mode === 'asr') {
    const modelId = 'parakeet-uk-v3-int8';
    const modelDir = catalog.getLocalSttModelDir(models, modelId);
    const session = new WorkerBackedTranscriptionSession(client, { modelId, modelDir });
    await Promise.all([session.connect(), session.connect()]);
    assert.equal(client.sessionEmitters.size, 1);
    assert.equal(client.sessionEmitters.get(session.connectedSessionId), session);
    assert.equal(session.requiredSampleRate, 16000);
    session.appendPcm16(Buffer.alloc(96000));
    session.clear();
    const audio = readFileSync(clip);
    const commit = once(session, 'committed');
    const transcript = once(session, 'transcript');
    for (let i = 0; i < audio.length; i += 3200) session.appendPcm16(audio.subarray(i, i + 3200));
    session.commit();
    const [event] = await commit;
    const [result] = await transcript;
    assert.equal(result.segmentId, event.segmentId);
    assert.equal(result.isFinal, true);
    assert.match(result.transcript, /[а-яіїєґ]/iu);
    session.close();
    assert.equal(client.sessionEmitters.size, 0);
    console.log('Parakeet', result.transcript.length);
  } else if (mode === 'tts') {
    const result = await client.synthesizeSpeech({ modelsDir: models, modelId: 'kokoro-v1_0', text: 'Hello world.', speakerId: 3, speed: 1.1 });
    assert.equal(result.format, 'audio/wav');
    assert(Buffer.isBuffer(result.audio));
    assert.equal(result.audio.toString('ascii', 0, 4), 'RIFF');
    assert.equal(result.audio.readUInt32LE(24), 24000);
    assert(result.audio.length > 9600 && result.audio.subarray(44).some(Boolean));
    console.log('Kokoro', result.audio.length);
  } else {
    const { loadSherpaOnnxNode, applySherpaLoaderEnv } = await load('sherpa-loader');
    const native = loadSherpaOnnxNode();
    assert.equal(native, loadSherpaOnnxNode());
    assert.equal(native.version, '2.0.4');
    assert.equal(typeof native.OfflineRecognizer, 'function');
    assert.equal(typeof native.OfflineTts, 'function');
    const env = {};
    const { key, libDir } = applySherpaLoaderEnv(env);
    applySherpaLoaderEnv(env);
    assert(libDir && env[key] === libDir);
    const { resolveEngineThreads } = await load('engine-threads');
    assert.equal(resolveEngineThreads({ parallelism: 16, platform: 'linux', readText: file => ({
      '/proc/self/cgroup': '0::/a/b\n', '/sys/fs/cgroup/cgroup.controllers': 'cpu',
      '/sys/fs/cgroup/a/cpu.max': '250000 100000', '/sys/fs/cgroup/cpu.max': '500000 100000',
    })[file] }), 3);
    const { resolveModelLanguage } = await load('model-language');
    assert.equal(resolveModelLanguage(undefined, 'qwen3_asr', 'uk'), '');
    assert.equal(resolveModelLanguage('whisper-large-v3-turbo-int8', 'whisper', 'Yue-HK'), 'yue');
    assert.equal(catalog.resolveLocalTtsModelForLanguage('uk'), 'holos-uk-v1');
    assert.equal(catalog.resolveLocalTtsModelForLanguage('uk', 'supertonic-3'), 'supertonic-3');
    assert.equal(catalog.holosBackend('darwin', 'arm64', '23.2'), 'mlx');
    const { kokoroSpeakers } = await load('speech-models');
    assert.equal(catalog.getLocalSttModelSpec('kokoro-v1_0').speakers, kokoroSpeakers);
    const { kokoroPhonemes } = await load('kokoro-frontend');
    assert.deepEqual(kokoroPhonemes('你好！', 'en', new Set([33]), new Map([['你好', [97, 98]]])), [[97, 98, 33]]);
    const { workerRequestSchema } = await load('worker-protocol');
    assert.equal(createRequire(import.meta.url)(`${local}/worker-protocol.js`).workerRequestSchema, workerRequestSchema);
    const { pronounceEnglish } = await load('holos-english');
    assert.equal(pronounceEnglish('Hello'), 'хело́у');
    assert.equal(await client.pronounceEnglish('Hello'), 'хело́у');
    const worker = client.liveWorker();
    assert(worker?.pid && worker === client.ensureWorker());
    await assert.rejects(client.sendRequest({ type: 'invalid' }), /Unknown dictation worker request/);
    await assert.rejects(client.sendRequest({ type: 'session.append', sessionId: 'x', audio: 3 }), /Unsupported audio/);
    await assert.rejects(client.createSession({ modelId: 'whisper-tiny-int8', modelDir: '/missing' }, client), /Missing encoder/);
    const pending = client.pronounceEnglish('Stop');
    const rejected = assert.rejects(pending, /shut down/);
    await shutdown();
    await rejected;
    assert.equal(client.pendingRequests.size, 0);
    console.log('Local speech IPC, identity, phonemes and cancellation OK');
  }
} finally { await shutdown(); }
