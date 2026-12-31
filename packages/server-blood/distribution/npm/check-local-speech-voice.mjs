import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { createReadStream, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { Readable } from 'node:stream';

const [server, stage, modelsDir, input, expected] = process.argv.slice(2);
const load = name => import(resolve(server, `lib/dictation/${name}.js`));
const children = () => readdirSync('/proc/self/task').flatMap(id => readFileSync(`/proc/self/task/${id}/children`, 'utf8').split(' ').filter(Boolean));
async function until(test) {
  for (let i = 0; i < 1200; i++) {
    if (await test()) return;
    await new Promise(done => setTimeout(done, 100));
  }
  assert.fail('Timed out');
}
if (stage === 'unpack') {
  const { platformRequire } = await import(resolve(server, 'platform-require.js'));
  const { path7za } = platformRequire()('7zip-bin');
  assert(statSync(path7za).mode & 0o111);
  const root = await mkdtemp(join(tmpdir(), 'speech-unpack-'));
  try {
    writeFileSync(join(root, 'sample'), 'voice');
    execFileSync('bzip2', [join(root, 'sample')]);
    execFileSync(path7za, ['x', '-tbzip2', '-y', '-bso0', '-bsp0', join(root, 'sample.bz2'), `-o${root}`]);
    assert.equal(readFileSync(join(root, 'sample'), 'utf8'), 'voice');
  } finally { await rm(root, { recursive: true, force: true }); }
  assert.equal(platformRequire()('sherpa-onnx-node').version, createRequire(platformRequire().resolve('sherpa-onnx-node'))('./package.json').version);
  console.log('Installed 7-Zip and Sherpa OK', path7za);
} else {
  const { createDictationService } = await load('service');
  const service = createDictationService({ modelsDir });
  try {
    if (stage === 'install') {
      const { holosAssets } = await load('local/holos-assets');
      const names = new Map(Object.values(holosAssets).flatMap(group => Object.entries(group).map(([name, [url]]) => [url, name])));
      globalThis.fetch = async url => {
        const file = join(input, names.get(url) ?? basename(url));
        return new Response(Readable.toWeb(createReadStream(file)), { headers: { 'content-length': String(statSync(file).size) } });
      };
      assert.deepEqual(await service.requestModelDownload('holos-uk-v1'), { ok: true, installed: false });
      const model = async () => (await service.getStatus()).ttsModels.find(item => item.id === 'holos-uk-v1');
      const seen = new Set();
      await until(async () => {
        const { downloading, downloadProgress, downloadError, installed } = await model();
        assert.equal(downloadError, null);
        if (downloadProgress !== null) seen.add(downloadProgress);
        return installed && !downloading;
      });
      assert(seen.size > 1);
      const { getLocalSttModelDir } = await load('local/model-catalog');
      const files = readdirSync(getLocalSttModelDir(modelsDir, 'holos-uk-v1'));
      assert(files.includes('voices.npz') && files.includes('runtime') && !files.some(name => /\.whl$|\.tar\.gz$/.test(name)));
      assert(!readdirSync(modelsDir).some(name => name.startsWith('.staging')));
      console.log('Holos installed from pinned files, progress updates', seen.size);
    } else if (stage === 'speak') {
      const result = await service.synthesizeSpeech({ text: expected, model: 'holos-uk-v1', speakerId: 0 });
      assert.equal(result.error, undefined);
      assert.equal(result.modelId, 'holos-uk-v1');
      assert.equal(result.audio.readUInt32LE(24), 24000);
      writeFileSync(input, result.audio);
      const other = await service.synthesizeSpeech({ text: expected, model: 'holos-uk-v1', speakerId: 1 });
      assert(!other.audio.equals(result.audio));
      const cancelled = assert.rejects(service.synthesizeSpeech({ text: expected.repeat(20), model: 'holos-uk-v1' }), /stopped before returning audio/);
      await new Promise(done => setTimeout(done, 300));
      assert(children().length);
      service.shutdown();
      await cancelled;
      await until(() => !children().length);
      console.log('Holos spoke', ((result.audio.length - 44) / 48000).toFixed(2), 's, cancellation ended the engine');
    } else {
      let pcm = readFileSync(input);
      if (pcm.toString('ascii', 0, 4) === 'RIFF') {
        const wave = pcm.subarray(44), step = pcm.readUInt32LE(24) / 16000;
        const source = new Int16Array(wave.buffer.slice(wave.byteOffset, wave.byteOffset + wave.length));
        pcm = Buffer.from(Int16Array.from({ length: Math.floor(source.length / step) }, (_, i) => {
          const at = i * step, left = Math.floor(at);
          return source[left] + ((source[left + 1] ?? source[left]) - source[left]) * (at - left);
        }).buffer);
      }
      const { session, error } = await service.createSttSession({ provider: 'local', localModel: 'parakeet-uk-v3-int8', language: 'uk' });
      assert.equal(error, undefined);
      const heard = once(session, 'transcript');
      for (let i = 0; i < pcm.length; i += 3200) session.appendPcm16(pcm.subarray(i, i + 3200));
      session.commit();
      const [{ transcript, isFinal }] = await heard;
      assert.equal(isFinal, true);
      const words = text => text.toLowerCase().match(/[\p{L}\p{N}]+/gu);
      console.log('Heard:', transcript);
      if (expected) assert.deepEqual(words(transcript), words(expected));
      else assert.match(transcript, /\p{L}/u);
      session.close();
      service.shutdown();
      await until(() => !children().length);
    }
  } finally { service.shutdown(); }
}
