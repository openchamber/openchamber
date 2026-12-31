// node check-mac.mjs <holos-uk-v1|qwen3-tts-0.6b> <models dir> [expected backend]
// Run from the folder where @openchamber/web is installed. Downloads the model when it is missing.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [id, folder, expected = id === 'holos-uk-v1' ? 'mlx' : 'qwenMlx'] = process.argv.slice(2);
const modelsDir = resolve(folder);
const require = createRequire(join(process.cwd(), 'check.js'));
const load = name => import(pathToFileURL(require.resolve(`@openchamber/web/server/lib/dictation/${name}.js`)));
const { createDictationService } = await load('service');
const { getLocalSttModelSpec } = await load('local/model-catalog');
const { speechDownloadBytes } = await load('local/model-downloader');
const spec = getLocalSttModelSpec(id);
assert.equal(spec.backend ?? spec.bundle, expected);
const service = createDictationService({ modelsDir });
const sleep = ms => new Promise(done => setTimeout(done, ms));
const engines = () => execFileSync('ps', ['-axo', 'pid=,ppid=,command='], { encoding: 'utf8', maxBuffer: 1e8 }).split('\n')
  .map(line => line.match(/^\s*(\d+)\s+(\d+)\s+(.*)$/)).filter(row => row && Number(row[2]) === process.pid && row[3].includes('python3.11'));
const text = id === 'holos-uk-v1' ? 'Добрий день. Сьогодні гарна погода, і ми перевіряємо голос.' : 'Good afternoon. The weather is lovely today, and we are testing the voice.';
const request = extra => ({ text, model: id, speakerId: 0, ...(id === 'holos-uk-v1' ? {} : { languageSample: text }), ...extra });
try {
  console.log(id, expected, Math.round(speechDownloadBytes(id) / 1e6), 'MB');
  await service.requestModelDownload(id);
  for (let shown = -1; ;) {
    const model = (await service.getStatus()).ttsModels.find(item => item.id === id);
    assert.equal(model.downloadError, null);
    if (model.installed && !model.downloading) break;
    if (model.downloadProgress !== shown) console.log('download', shown = model.downloadProgress, '%');
    await sleep(2000);
  }
  const started = Date.now();
  const { audio, error } = await service.synthesizeSpeech(request());
  assert.equal(error, undefined);
  const samples = new Int16Array(audio.buffer.slice(audio.byteOffset + 44, audio.byteOffset + audio.length));
  const rms = Math.sqrt(samples.reduce((sum, value) => sum + value * value, 0) / samples.length);
  assert.equal(audio.readUInt32LE(24), 24000);
  assert(samples.length > 24000 && rms > 200, `silent: ${samples.length} samples, rms ${rms}`);
  writeFileSync(`${id}.wav`, audio);
  console.log('sound', (samples.length / 24000).toFixed(2), 's, rms', Math.round(rms), 'in', Date.now() - started, 'ms ->', `${id}.wav`);
  const [engine] = engines();
  assert(engine, 'no engine process');
  assert(engine[3].startsWith(`${join(modelsDir, spec.extractedDir, spec.files.python)} -I -S -B -c`), engine[3]);
  const stopped = assert.rejects(service.synthesizeSpeech(request({ text: text.repeat(20) })), /stopped before returning audio/);
  await sleep(1500);
  service.shutdown();
  await stopped;
  for (let i = 0; engines().length; i++) { assert(i < 100, 'engine is still running'); await sleep(50); }
  console.log('PASS', id, expected, '- interpreter from the model folder, cancelled, no process left');
} finally { service.shutdown(); }
