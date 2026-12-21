import { EventEmitter } from 'node:events';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [resourcesDir, modelsDir, expectedArch] = process.argv.slice(2);
if (!resourcesDir || !modelsDir) {
  console.error('Usage: smoke-packaged-speech.mjs <resources-dir> <models-dir> [<expected-arch>]');
  process.exit(2);
}

const TTS_MODEL = 'kokoro-en-v0_19';
const STT_MODEL = 'whisper-tiny-int8';
const SENTENCE = 'The quick brown fox jumps over the lazy dog.';
const EXPECTED_WORDS = ['quick', 'brown', 'fox', 'lazy', 'dog'];

const dictation = path.join(path.resolve(resourcesDir), 'app.asar', 'node_modules', '@openchamber', 'web', 'build', 'server', 'lib', 'dictation');
const load = (relative) => import(pathToFileURL(path.join(dictation, relative)).href);

const readWav = (wav) => {
  let offset = 12;
  let sampleRate = null;
  while (offset + 8 <= wav.length) {
    const id = wav.toString('latin1', offset, offset + 4);
    const size = wav.readUInt32LE(offset + 4);
    if (id === 'fmt ') {
      const channels = wav.readUInt16LE(offset + 10);
      const bits = wav.readUInt16LE(offset + 22);
      if (wav.readUInt16LE(offset + 8) !== 1 || channels !== 1 || bits !== 16) throw new Error('TTS returned audio other than mono PCM16');
      sampleRate = wav.readUInt32LE(offset + 12);
    }
    if (id === 'data') {
      if (!sampleRate) throw new Error('TTS WAV has data before its format');
      return { sampleRate, pcm16: wav.subarray(offset + 8, offset + 8 + size) };
    }
    offset += 8 + size + (size % 2);
  }
  throw new Error('TTS WAV has no data chunk');
};

const transcribe = (client, modelDir, pcm16) => new Promise((resolve, reject) => {
  const session = new EventEmitter();
  const timer = setTimeout(() => reject(new Error('No transcript within 120 s')), 120000);
  session.on('error', (error) => { clearTimeout(timer); reject(error); });
  session.on('transcript', ({ transcript, isFinal }) => {
    if (!isFinal) return;
    clearTimeout(timer);
    resolve(transcript);
  });
  client.createSession({ modelDir, modelId: STT_MODEL, language: 'en' }, session).then(({ sessionId }) => {
    client.appendSessionAudio(sessionId, pcm16);
    client.commitSession(sessionId);
  }, (error) => { clearTimeout(timer); reject(error); });
});

const main = async () => {
  console.log(`[speech-smoke] ${process.platform}-${process.arch}, Electron ${process.versions.electron ?? 'none'}, Node ${process.version}`);
  if (!process.versions.electron) throw new Error('Run this with the packaged app executable and ELECTRON_RUN_AS_NODE=1');
  if (expectedArch && process.arch !== expectedArch) throw new Error(`The app runs as ${process.arch}, expected ${expectedArch}`);

  const { ensureLocalSttModel } = await load('local/model-downloader.js');
  const { DictationWorkerClient } = await load('local/worker-client.js');
  const { Pcm16MonoResampler, pcm16lePeakAbs } = await load('audio.js');

  const modelDirs = {};
  for (const modelId of [TTS_MODEL, STT_MODEL]) {
    const started = Date.now();
    modelDirs[modelId] = await ensureLocalSttModel({ modelsDir, modelId });
    console.log(`[speech-smoke] model ${modelId} ready in ${Date.now() - started} ms`);
  }

  const client = new DictationWorkerClient({ idleTtlMs: 1000 });
  try {
    let started = Date.now();
    const { audio } = await client.synthesizeSpeech({ modelsDir, modelId: TTS_MODEL, text: SENTENCE });
    const { sampleRate, pcm16 } = readWav(audio);
    const seconds = pcm16.length / 2 / sampleRate;
    const peak = pcm16lePeakAbs(pcm16);
    console.log(`[speech-smoke] TTS: ${seconds.toFixed(2)} s at ${sampleRate} Hz, peak ${peak}, in ${Date.now() - started} ms`);
    if (seconds < 1 || peak < 1000) throw new Error('TTS produced no audible speech');

    const pcm16k = new Pcm16MonoResampler({ inputRate: sampleRate, outputRate: 16000 }).processChunk(pcm16);
    started = Date.now();
    const transcript = await transcribe(client, modelDirs[STT_MODEL], pcm16k);
    console.log(`[speech-smoke] dictation: ${JSON.stringify(transcript)} in ${Date.now() - started} ms`);
    const heard = transcript.toLowerCase();
    const missing = EXPECTED_WORDS.filter((word) => !heard.includes(word));
    if (missing.length > 1) throw new Error(`Transcript misses ${missing.join(', ')}`);
  } finally {
    client.shutdown();
  }
  console.log('[speech-smoke] local TTS and dictation work');
};

main().then(() => process.exit(0), (error) => {
  console.error(`[speech-smoke] ${error instanceof Error ? error.stack : error}`);
  process.exit(1);
});
