import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { checkCli } from './check-cli.mjs';
import { join, relative, resolve } from 'node:path';
import { validateRegistry } from '../../extensions/validate.mjs';
import { loader } from './linux-host.mjs';
const { version } = await Bun.file('../../package.json').json();
const work = mkdtempSync('/tmp/opencode/oc-install-');
const root = join(work, 'Moved installation');
const binary = join(root, 'bin/openchamber-server');
const profile = mkdtempSync('/tmp/opencode/oc-profile-');
const env = {
  PATH: '/usr/bin:/bin',
  HOME: join(work, 'empty'),
  OPENCHAMBER_LOCAL_DIRECTORY: join(work, 'project'),
  OPENCHAMBER_LOCAL_PROFILE: profile,
  OPENCHAMBER_LOCAL_DIST: join(root, 'dist'),
  OPENCHAMBER_LOCAL_TOKEN: randomBytes(32).toString('hex'),
  OPENCHAMBER_LOCAL_UI_PASSWORD: randomBytes(32).toString('hex'),
};
const cwd = env.OPENCHAMBER_LOCAL_DIRECTORY;
try {
  for (const dir of [root, cwd, env.HOME]) mkdirSync(dir, { mode: 0o700 });
  execFileSync('tar', ['-xzf', resolve(process.argv[2]), '-C', root], { cwd, env });
  execFileSync('sha256sum', ['--strict', '--quiet', '-c', 'SHA256SUMS'], { cwd: join(root, 'data'), env });
  for (const file of readdirSync(root, { recursive: true })) {
    if (/^dist\/assets\/silero-v5\.1\.2-[\w-]+\.onnx$/.test(file)) {
      const digest = new Bun.CryptoHasher('sha256').update(readFileSync(join(root, file))).digest('hex');
      assert.equal(digest, '2623a2953f6ff3d2c1e61740c6cdb7168133479b267dfef114a4a3cc5bdd788f');
      continue;
    }
    assert.doesNotMatch(file, /\.(?:gguf|onnx|a)$|(?:^|\/)(?:speech-models|speech-inbox|voices\.bin|libocgittransport\.h)$/);
  }
  const { extensions } = await validateRegistry(join(root, 'server/built-in-extensions'), version);
  const listing = execFileSync(loader,
    ['--library-path', join(root, 'lib'), '--list', join(root, 'libexec/server')], { cwd, env, encoding: 'utf8' });
  const libs = readdirSync(join(root, 'lib'), { recursive: true, withFileTypes: true })
    .filter(entry => !entry.isDirectory())
    .map(entry => relative(join(root, 'lib'), join(entry.parentPath, entry.name)));
  assert.ok(libs.length);
  const normalized = listing.replaceAll(`${root}/libexec/../lib/`, `${root}/lib/`);
  const asrBridge = libs.includes('liboc_asr.so');
  const optimized = 'glibc-hwcaps/x86-64-v3/libtranscribe.so';
  if (process.arch === 'x64') assert.ok(asrBridge, 'Missing transcription adapter');
  if (asrBridge) {
    const bridge = join(root, 'lib/liboc_asr.so');
    for (const [mask, name] of [[[], 'libtranscribe.so'], [['--glibc-hwcaps-prepend', 'x86-64-v3'], optimized]]) {
      const asr = execFileSync(loader, ['--glibc-hwcaps-mask', '', ...mask, '--list', bridge], { cwd, env, encoding: 'utf8' });
      assert.ok(asr.includes(`libtranscribe.so => ${join(root, 'lib', name)} (`), name);
    }
  }
  for (const name of libs) {
    if (asrBridge && ['liboc_asr.so', 'libtranscribe.so', optimized].includes(name)) continue;
    assert.ok(normalized.includes(`${name} => ${join(root, 'lib', name)} (`), name);
  }
  const command = [binary, '--port', '0'];
  const bundled = existsSync(join(root, 'libexec/opencode-server/serve.mjs'));
  const voiceEnv = bundled
    ? { ...env, OPENCHAMBER_LOCAL_TOKEN: `oc_client_desktop_${env.OPENCHAMBER_LOCAL_TOKEN}` }
    : { ...env, OPENCHAMBER_LOCAL_DICTATION: 'native' };
  const child = Bun.spawn(bundled ? [join(root, 'bin/desktop'), '--port', '0'] : command,
    { cwd, env: voiceEnv, stderr: 'pipe', stdout: 'ignore' });
  const timeout = setTimeout(() => child.kill('SIGKILL'), 15000);
  try {
    let log = '';
    const reader = child.stderr.getReader();
    while (!log.includes('\n')) {
      const { done, value } = await reader.read();
      assert.ok(!done, 'Exited before ready');
      log += Buffer.from(value).toString();
    }
    const origin = log.match(/Listening on (http:\/\/127\.0\.0\.1:\d+)/)?.[1];
    assert.ok(origin);
    async function get(path) {
      const response = await fetch(origin + path, { redirect: 'error', signal: AbortSignal.timeout(3000) });
      assert.equal(response.status, 200, path);
      return response;
    }
    const health = await (await get('/health')).json();
    assert.equal(health.status, 'ok');
    assert.match(health.runtime, /^(desktop|web)$/);
    if (bundled) assert.equal(health.isOpenCodeReady, true);
    const headers = { authorization: `Bearer ${voiceEnv.OPENCHAMBER_LOCAL_TOKEN}` };
    const status = await fetch(`${origin}/api/dictation/status`, { headers });
    assert.equal(status.status, 200);
    const voice = await status.json();
    assert.equal(voice.activeModel, 'parakeet-ultra-int8');
    assert.equal(voice.available, false);
    assert.equal(voice.reasonCode, 'models_missing');
    assert.ok(voice.models.length && voice.ttsModels.length);
    for (const model of [...voice.models, ...voice.ttsModels]) {
      assert.equal(model.installed, false);
      assert.equal(model.downloading, false);
    }
    const missing = await fetch(`${origin}/api/dictation/tts/speak`, {
      method: 'POST', headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'kokoro-v1_0', text: 'Not installed' }),
    });
    assert.equal(missing.status, 503);
    await missing.body.cancel();
    console.log('Offline voice: default Parakeet Ultra, no installed models, no downloads, synthesis unavailable');
    const guests = await fetch(`${origin}/api/guests`, { headers });
    assert.equal(guests.status, 200);
    assert.deepEqual((await guests.json()).guests.map(({ id, source }) => ({ id, source })),
      extensions.map(({ id }) => ({ id, source: 'bundled' })));
    const index = await (await get('/')).text();
    const asset = index.match(/\/assets\/[\w.-]+-[\w-]{6,}\.js\b/)?.[0];
    assert.ok(asset);
    const bytes = Buffer.from(await (await get(asset)).arrayBuffer());
    assert.ok(bytes.length && bytes.equals(readFileSync(join(root, 'dist', asset))));
    console.log(`Offline: ${asset}, ${bytes.length} bytes, registry v1, ${extensions.length} extensions`);
  } finally {
    child.kill();
    await child.exited;
    clearTimeout(timeout);
  }
  await checkCli(root, version, env);
  // Both CPU variants must be verified, even the one the host won't load.
  for (const name of new Set([libs[0], ...(asrBridge ? ['libtranscribe.so', optimized] : [])])) {
    const file = join(root, 'lib', name);
    renameSync(file, `${file}.missing`);
    const failure = spawnSync(binary, command.slice(1), { cwd, env, timeout: 5000, encoding: 'utf8' });
    assert.ifError(failure.error);
    assert.ok(failure.status > 0 && failure.stderr.includes(`lib/${name}`));
    assert.doesNotMatch(failure.stderr, /Listening on/);
    console.log(`Missing ${name} refused before ready`);
    renameSync(`${file}.missing`, file);
  }
} finally {
  for (const dir of [work, profile]) rmSync(dir, { recursive: true, force: true });
}
