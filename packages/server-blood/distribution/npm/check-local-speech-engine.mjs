import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { chmod, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const [server, reference] = process.argv.slice(2);
const local = resolve(server, 'lib/dictation/local');
const root = await mkdtemp(join(tmpdir(), 'speech-engine-'));
const hash = data => createHash('sha256').update(data).digest('hex');
const { createSpeechEngine } = await import(`${local}/holos.js`);
const { multilingualProgram } = await import(`${local}/multilingual-tts.js`);
const { resolveEngineThreads } = await import(`${local}/engine-threads.js`);
const programs = {
  holos: '4382cce76c9828e5a207818013616eaa9ac1a983f83f1d3fa670eef92b846eb6',
  multilingual: 'f0f142024264313f476538fb9b9da6a54575bb2b7e6af276ef4a8f5615ed8a5e',
  install: '97b6fb678a8dcbc0c06a0038a499e9520d8a4f4f761a695290c9abd09502ac87',
};
const name = 'python/bin/python3.11';
const interpreter = `#!${process.execPath}
const fs = require('node:fs');
fs.writeFileSync('started.json', JSON.stringify({ args: process.argv.slice(2), cwd: process.cwd(), pid: process.pid }));
if (process.argv[4] === '-B') require('node:readline').createInterface({ input: process.stdin }).on('line', line => {
  const [text] = JSON.parse(line);
  fs.appendFileSync('requests', line + '\\n');
  if (text === 'exit') process.exit(3);
  if (text !== 'wait') console.log(text === 'fail' ? '' : Buffer.alloc(960, 7).toString('base64'));
});
`;
async function model(dir, content = interpreter) {
  await mkdir(join(dir, 'python/bin'), { recursive: true });
  await writeFile(join(dir, name), content);
  await chmod(join(dir, name), 0o755);
  return dir;
}
const started = async dir => JSON.parse(await readFile(join(dir, 'started.json'), 'utf8'));
const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
async function until(test) {
  for (let i = 0; i < 200; i++) {
    if (await test()) return;
    await new Promise(done => setTimeout(done, 25));
  }
  assert.fail('Timed out');
}
const closing = /stopped before returning audio/;
try {
  await writeFile(join(root, 'package.json'), '{"type":"commonjs"}');
  assert.equal(hash(multilingualProgram), programs.multilingual);
  for (const [backend, program, rate] of [['onnx', 'holos', 24000], ['mlx', 'holos', 24000],
    ['supertonic', 'multilingual', 44100], ['qwenOnnx', 'multilingual', 24000], ['qwenMlx', 'multilingual', 24000]]) {
    const dir = await model(join(root, backend));
    const engine = createSpeechEngine(dir, name, backend);
    const audio = await engine.synthesize('text', 2, 1, 1, program === 'holos' ? undefined : { voice: 'F1', language: 'uk' });
    assert.equal(audio.toString('ascii', 0, 4), 'RIFF');
    assert.equal(audio.readUInt32LE(24), rate);
    assert.deepEqual(audio.subarray(44), Buffer.alloc(960, 7));
    const { args, cwd, pid } = await started(dir);
    assert.equal(cwd, dir);
    assert.deepEqual(args.with(4, hash(args[4])), ['-I', '-S', '-B', '-c', programs[program], backend, String(resolveEngineThreads())]);
    if (program === 'holos') await engine.synthesize('next', 9);
    assert.equal(await readFile(join(dir, 'requests'), 'utf8'), program === 'holos' ? '["text",2]\n["next",0]\n' : '["text","F1","uk"]\n');
    await assert.rejects(engine.synthesize('fail'), /could not synthesize/);
    await assert.rejects(engine.synthesize('x'.repeat(4001)), /up to 4000/);
    const waiting = Array.from({ length: 8 }, () => assert.rejects(engine.synthesize('wait'), closing));
    await assert.rejects(engine.synthesize('ninth'), /unavailable or busy/);
    engine.close();
    await Promise.all(waiting);
    assert.equal(engine.closed, true);
    await until(() => !alive(pid));
    await assert.rejects(engine.synthesize('late'), /unavailable or busy/);
  }
  const crash = createSpeechEngine(await model(join(root, 'crash')), name, 'onnx');
  await assert.rejects(crash.synthesize('exit'), closing);
  const missing = createSpeechEngine(join(root, 'crash'), 'python/missing', 'onnx');
  await until(() => missing.closed);

  const catalog = await import(`${local}/model-catalog.js`);
  const install = await import(`${local}/model-downloader.js`);
  const { speechAssets } = await import(`${local}/speech-assets.js`);
  const { holosAssets } = await import(`${local}/holos-assets.js`);
  const { openTtsVectors } = await import(`${local}/holos-voices.js`);
  const host = `${process.platform}-${process.arch}`;
  const asset = (data, sum = hash(data)) => [`data:application/octet-stream;base64,${data.toString('base64')}`, data.length, sum];
  async function archive(dir) {
    execFileSync('tar', ['czf', `${dir}.tar.gz`, '-C', dir, 'python']);
    return readFile(`${dir}.tar.gz`);
  }
  const runtime = await archive(await model(join(root, 'runtime')));
  const marker = join(root, 'ran');
  const marking = await archive(await model(join(root, 'marking'), `#!/bin/sh\n: > '${marker}'\n`));
  for (const key of [host, `${host}-onnx`, 'common', 'onnx']) holosAssets[key] = {};
  speechAssets.supertonic = {};
  const modelsDir = join(root, 'models');
  const add = (id, choice) => { catalog.LOCAL_STT_MODEL_CATALOG[id] = { type: 'holos', files: { python: name }, requiredFiles: [name], extractedDir: id, ...choice }; };
  for (const [id, choice, vectors] of [['one', { backend: 'onnx' }, openTtsVectors], ['two', { bundle: 'supertonic' }, '']]) {
    add(id, choice);
    holosAssets[host] = { 'python.tar.gz': asset(runtime) };
    const dir = await install.ensureLocalSttModel({ modelsDir, modelId: id });
    const { args, cwd } = await started(dir);
    assert.deepEqual(args.with(3, hash(args[3])), ['-I', '-S', '-c', programs.install, vectors]);
    assert.match(cwd, /\.staging-/);
    assert(!existsSync(join(dir, 'python.tar.gz')));
  }
  add('bad', { backend: 'onnx' });
  holosAssets[host] = { 'python.tar.gz': asset(marking, hash('wrong')) };
  await assert.rejects(install.ensureLocalSttModel({ modelsDir, modelId: 'bad' }), /checksum/);
  holosAssets[host] = { 'python.tar.gz': asset(marking), 'numpy.whl': asset(Buffer.from('x'), hash('wrong')) };
  await assert.rejects(install.ensureLocalSttModel({ modelsDir, modelId: 'bad' }), /checksum/);
  assert(!existsSync(marker));

  if (!reference) {
    const outer = join(await model(join(root, 'outer'), `#!/bin/sh\n: > '${marker}'\n`), name);
    const refused = /inside the model directory/;
    const dir = join(root, 'linked');
    await mkdir(join(dir, 'python/bin'), { recursive: true });
    await symlink(outer, join(dir, name));
    for (const path of [name, '../outer/' + name, outer, '', '../absent']) assert.throws(() => createSpeechEngine(dir, path, 'onnx'), refused);
    await symlink(join(root, 'outer/python'), join(dir, 'folder'));
    assert.throws(() => createSpeechEngine(dir, 'folder/bin/python3.11', 'onnx'), refused);
    const linked = await archive(dir);
    add('link', { backend: 'onnx' });
    holosAssets[host] = { 'python.tar.gz': asset(linked) };
    await assert.rejects(install.ensureLocalSttModel({ modelsDir, modelId: 'link' }), refused);
    const bare = createSpeechEngine(dir, 'node', 'onnx');
    await until(() => bare.closed);
    assert(!existsSync(marker));
    const inner = await model(join(root, 'inner'));
    await symlink('python3.11', join(inner, 'python/bin/python3'));
    await symlink(inner, join(root, 'alias'));
    const engine = createSpeechEngine(join(root, 'alias'), 'python/bin/python3', 'onnx');
    assert((await engine.synthesize('text')).length > 44);
    engine.close();
  }
  console.log('Speech engine programs, flags, streams, cancellation and checksums OK');
} finally { await rm(root, { recursive: true, force: true }); }
