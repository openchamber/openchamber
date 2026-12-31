import { z } from 'zod';
import { resolveEngineThreads } from './engine-threads.js';
import { pronounceEnglish } from './holos-english.js';
import { getLocalSttModelDir, getLocalSttModelSpec } from './model-catalog.js';
import { resolveModelLanguage } from './model-language.js';
import { SherpaOfflineRecognizerEngine, SherpaSegmentTranscriptionSession } from './sherpa-recognizer.js';
import { SherpaTtsEngine } from './sherpa-tts.js';
import { speechWav } from './speech-controls.js';
import { requestHeadSchema, WORKER_REQUEST_TYPES, workerRequestSchema, type WorkerMessage, type WorkerRequest, type WorkerResult } from './worker-protocol.js';

process.title = 'OpenChamber Dictation';
type Rejection = { type: 'response'; requestId: ReturnType<typeof requestHeadSchema.parse>['requestId']; ok: false; error: string };
const numThreads = resolveEngineThreads();
const decoders = new Map<string, SherpaOfflineRecognizerEngine>();
const voices = new Map<string, SherpaTtsEngine<string>>();
const sessions = new Map<string, SherpaSegmentTranscriptionSession>();
const serialized = z.object({ type: z.literal('Buffer'), data: z.array(z.number()) });
let closing = false;

function send(message: WorkerMessage | Rejection) {
  if (closing || !process.connected) return;
  try { process.send?.(message, error => { if (error) closing = true; }); }
  catch { closing = true; }
}
function close(id: string) {
  const session = sessions.get(id);
  sessions.delete(id);
  try { session?.close(); } catch { return; }
}
function decoder({ modelId, modelDir, language, vocabulary }: Extract<WorkerRequest, { type: 'session.create' }>) {
  const { type, files } = getLocalSttModelSpec(modelId);
  const contextual = vocabulary !== undefined;
  const key = `${modelId}:${modelDir}:${resolveModelLanguage(modelId, type, language)}:${contextual}`;
  const existing = decoders.get(key);
  if (existing) return existing;
  const active = new Set(Array.from(sessions.values(), session => session.engine));
  for (const [other, engine] of decoders) {
    if (other.startsWith(`${modelId}:`) && !active.has(engine)) {
      engine.free();
      decoders.delete(other);
    }
  }
  const engine = new SherpaOfflineRecognizerEngine({ modelId, modelDir, type, files, contextual, language, numThreads });
  decoders.set(key, engine);
  return engine;
}
function voice(modelsDir: string, modelId: string) {
  const key = `${modelsDir}:${modelId}`;
  const current = voices.get(key);
  if (current) return current;
  const spec = getLocalSttModelSpec(modelId);
  const modelDir = getLocalSttModelDir(modelsDir, modelId);
  const { model, tokens, voices: bank } = spec.files;
  if (model === undefined || tokens === undefined) throw new Error(`Local TTS model ${modelId} names no model or tokens file`);
  const files = { ...spec.files, model, tokens };
  let engine: SherpaTtsEngine<string>;
  if (spec.type === 'vits') {
    engine = new SherpaTtsEngine<string>({ type: 'vits', files, modelDir, numThreads });
  } else if (spec.type === 'kokoro') {
    if (bank === undefined) throw new Error(`Local TTS model ${modelId} names no voices file`);
    engine = new SherpaTtsEngine<string>({ type: 'kokoro', files: { ...files, voices: bank }, modelDir, numThreads,
      lexicon: spec.lexicon, multilingual: 'bundle' in spec && spec.bundle === 'kokoro' });
  } else throw new Error(`Unsupported local TTS model type: ${spec.type}`);
  voices.set(key, engine);
  return engine;
}
function audioBuffer(value: unknown) {
  if (Buffer.isBuffer(value)) return value;
  if (value instanceof Uint8Array) return Buffer.from(value.buffer, value.byteOffset, value.byteLength);
  const parsed = serialized.safeParse(value);
  if (parsed.success) return Buffer.from(parsed.data.data);
  throw new Error('Unsupported audio payload in dictation worker');
}
async function dispatch(raw: unknown) {
  const parsed = workerRequestSchema.safeParse(raw);
  if (!parsed.success) {
    const { type } = requestHeadSchema.parse(raw);
    const label = WORKER_REQUEST_TYPES.some(t => t === type) ? 'Malformed' : 'Unknown';
    throw new Error(`${label} dictation worker request: ${type}`);
  }
  const request = parsed.data;
  const reply = (result?: WorkerResult) => send({ type: 'response', requestId: request.requestId, ok: true, ...(result === undefined ? {} : { result }) });
  if (request.type === 'tts.english') return reply(pronounceEnglish(request.text));
  if (request.type === 'tts.synthesize') {
    const { pcm16, sampleRate } = voice(request.modelsDir, request.modelId).synthesize(request.text, { speakerId: request.speakerId });
    return reply({ audio: await speechWav(pcm16, sampleRate, request.speed, request.pitch), format: 'audio/wav' });
  }
  const { sessionId } = request;
  const error = (cause: unknown) => send({ type: 'session.error', sessionId, error: cause instanceof Error ? cause.message : String(cause) });
  const current = sessions.get(sessionId);
  switch (request.type) {
    case 'session.create': {
      close(sessionId);
      const session = new SherpaSegmentTranscriptionSession({ engine: decoder(request), vocabulary: request.vocabulary });
      for (const name of ['committed', 'transcript'] as const) session.on(name, payload => send({ type: `session.${name}`, sessionId, payload }));
      session.on('error', error);
      await session.connect();
      sessions.set(sessionId, session);
      return reply({ requiredSampleRate: session.requiredSampleRate });
    }
    case 'session.append': {
      const audio = audioBuffer(request.audio);
      current?.appendPcm16(audio);
      break;
    }
    case 'session.commit': {
      const pending = current?.takePendingSegment();
      reply();
      if (current && pending) setImmediate(() => {
        try { current.decodeSegment(pending); } catch (cause) { error(cause); }
      });
      return;
    }
    case 'session.clear': current?.clear(); break;
    case 'session.close': close(sessionId); break;
  }
  reply();
}
process.on('message', raw => {
  void dispatch(raw).catch(error => send({ type: 'response', requestId: requestHeadSchema.parse(raw).requestId, ok: false,
    error: error instanceof Error ? error.message : 'Dictation worker request failed' }));
});
process.once('disconnect', () => {
  closing = true;
  for (const id of sessions.keys()) close(id);
  for (const engine of decoders.values()) engine.free();
  for (const engine of voices.values()) engine.free();
  process.exit(0);
});
