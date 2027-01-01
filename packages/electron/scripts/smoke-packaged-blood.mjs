import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { copyFileSync, createReadStream, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { desktopBloodRoot, startDesktopBlood } from '../server-service/blood.mjs';

const [resources, models, arch, serviceCheck] = process.argv.slice(2);
assert.ok(process.versions.electron && models && resources);
assert.equal(process.arch, arch);
const resourcesPath = realpathSync(resources);
const bloodRoot = desktopBloodRoot({ packaged: true, resourcesPath });
assert.ok(bloodRoot);
const appVersion = JSON.parse(readFileSync(new URL('../package.json', import.meta.url))).version;
const desktopClientToken = `oc_client_desktop_${randomBytes(32).toString('base64url')}`;
const authorization = `Bearer ${desktopClientToken}`;
const home = mkdtempSync(path.join(homedir(), '.desktop-smoke-'));
const profile = path.join(home, 'profile');
const cwd = path.join(home, 'project');
const windows = process.platform === 'win32';
const speaker = 'kokoro-v1_0';
const recognition = 'parakeet-uk-v3-int8';
const ggufDir = process.env.OC_SMOKE_GGUF_DIR;
const gguf = new Map([
  ['parakeet-tdt-0.6b-v3-Q8_0', '5859f77944efcd8eafa23a6350731960b2b55b2203df51f319665c807d802cc7'],
  ['whisper-large-v3-turbo-Q8_0', 'd5e65f2b0828802ae2c231673d31982cebe3a778c95d9494a9f3efee6bd17448'],
]);

async function checkModel(file, sha) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  assert.equal(hash.digest('hex'), sha, file);
}

async function prepareModels() {
  if (ggufDir) {
    for (const [id, sha] of gguf) {
      const file = path.join(profile, 'speech-models', `${id}.gguf`);
      copyFileSync(path.join(ggufDir, `${id}.gguf`), file);
      await checkModel(file, sha);
    }
  }
  const inbox = path.join(profile, 'speech-inbox');
  const pins = readFileSync(new URL('./smoke-models.sha256', import.meta.url), 'utf8');
  for (const line of pins.trim().split(/\r?\n/)) {
    const [sha, relative] = line.split('  ');
    const [dir, name] = relative.split('/');
    const file = path.join(inbox, dir, name);
    mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    if (models === '--download') {
      const source = dir !== speaker
        ? 'https://huggingface.co/byte24/parakeet-tdt-0.6b-v3-uk-int8-sherpa/resolve/8edc8db756eda3cdb15093b86241d6eb6e1bf690/'
        : name.endsWith('.csv') || name === 'COPYING'
          ? 'https://raw.githubusercontent.com/taku910/mecab/61b90ba6e669dc2d7d533d4a80d206f3b31d52b1/mecab-ipadic/'
          : 'https://huggingface.co/csukuangfj/kokoro-multi-lang-v1_0/resolve/f7b96bb6bef5c5da4d3aa4f4e0498fbbf62dc78b/';
      execFileSync('curl', ['-q', '-fsSL', '--proto', '=https', '--retry', '3', '--output', file, source + name],
        { windowsHide: true, stdio: 'inherit' });
    } else {
      copyFileSync(path.join(models, relative), file);
    }
    await checkModel(file, sha);
  }
}

async function exchange(base, route, onFrame) {
  const headers = { origin: route === 'dictation' ? 'openchamber-ui://app' : base, authorization };
  const socket = new WebSocket(`${base.replace('http:', 'ws:')}/api/${route}/ws`, { headers });
  socket.binaryType = 'arraybuffer';
  try {
    await new Promise((resolve, reject) => {
      const signal = AbortSignal.timeout(route === 'terminal' ? 15000 : 120000);
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      socket.onerror = () => reject(new Error(`${route} socket failed`));
      socket.onclose = () => reject(new Error(`${route} closed before completion`));
      socket.onmessage = ({ data }) => {
        try {
          const binary = route === 'terminal';
          if (binary) assert.equal(new Uint8Array(data)[0], 1);
          const frame = JSON.parse(binary ? Buffer.from(data).subarray(1).toString() : data);
          if (frame.t === 'error' || frame.type === 'error') throw new Error(frame.message || frame.error);
          const send = msg => socket.send(binary ? Buffer.from(`\x01${JSON.stringify(msg)}`) : JSON.stringify(msg));
          if (onFrame(frame, send)) resolve();
        } catch (error) {
          reject(error);
        }
      };
    });
  } finally {
    socket.close();
  }
}

async function post(base, route, body, origin = 'openchamber-ui://app') {
  const response = await fetch(`${base}/api/${route}`, {
    method: 'POST', headers: { authorization, origin, 'content-type': 'application/json' },
    body: JSON.stringify(body), signal: AbortSignal.timeout(120000), redirect: 'error',
  });
  assert.equal(response.status, 200, `${route}: ${response.status}`);
  return response;
}

async function terminal(base) {
  const result = await post(base, 'terminal/create', {
    cwd, mode: 'command', shell: windows ? 'cmd' : 'sh',
    command: windows ? 'echo LAST&exit /b 37' : 'echo LAST; exit 37',
  }, base);
  const { sessionId } = await result.json();
  assert.ok(sessionId);
  let output = '';
  await exchange(base, 'terminal', (frame, send) => {
    if (frame.t === 'hello') send({ v: 3, t: 'attach', s: sessionId });
    if (frame.t === 'snapshot') output = frame.history;
    if (frame.t === 'output') output += frame.d;
    if (frame.t === 'exit' || frame.status === 'exited') {
      assert.equal(frame.exitCode, 37);
      const text = output.replace(/\x1b\[[\d;?]*[a-zA-Z]/g, '').trim();
      // Interactive /bin/sh on macOS may print exit before the PTY closes.
      if (process.platform === 'darwin') assert.match(text, /^LAST(?:\r?\nexit)?$/);
      else assert.equal(text, 'LAST');
      return true;
    }
  });
  console.log(`Terminal ${process.platform}-${arch}: LAST, exit 37`);
  if (!windows) return;
  const child = await post(base, 'terminal/create', {
    cwd, mode: 'command', shell: 'powershell',
    command: 'Write-Output "READY:$PID."; Start-Sleep -Seconds 2',
  }, base);
  const id = (await child.json()).sessionId;
  let text = '';
  await exchange(base, 'terminal', (frame, send) => {
    if (frame.t === 'hello') send({ v: 3, t: 'attach', s: id });
    text += frame.history ?? frame.d ?? '';
    const pid = Number(text.match(/READY:(\d+)\./)?.[1]);
    if (!pid) return;
    process.kill(pid, 0);
    const deadline = Date.now() + 10000;
    const sleeping = new Int32Array(new SharedArrayBuffer(4));
    while (Date.now() < deadline) {
      Atomics.wait(sleeping, 0, 0, 50);
      try { process.kill(pid, 0); } catch (error) {
        assert.equal(error.code, 'ESRCH');
        return true;
      }
    }
    throw new Error('ConPTY did not release its child during a blocked read');
  });
}

function resample(wav) {
  assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
  assert.equal(wav.toString('ascii', 8, 12), 'WAVE');
  let rate;
  for (let i = 12; i + 8 <= wav.length;) {
    const type = wav.toString('ascii', i, i + 4);
    const length = wav.readUInt32LE(i + 4);
    i += 8;
    assert.ok(i + length <= wav.length);
    if (type === 'fmt ') {
      assert.equal(wav.readUInt16LE(i), 1);
      assert.equal(wav.readUInt16LE(i + 2), 1);
      assert.equal(wav.readUInt16LE(i + 14), 16);
      rate = wav.readUInt32LE(i + 4);
    }
    if (type === 'data') {
      assert.ok(rate >= 16000 && length >= rate * 2);
      const samples = Math.floor(length / 2 * 16000 / rate);
      const pcm = Buffer.alloc(samples * 2);
      let peak = 0;
      for (let n = 0; n < samples; n++) {
        const value = wav.readInt16LE(i + 2 * Math.floor(n * rate / 16000));
        peak = Math.max(peak, Math.abs(value));
        pcm.writeInt16LE(value, 2 * n);
      }
      assert.ok(peak >= 1000);
      return pcm;
    }
    i += length + (length & 1);
  }
  throw new Error('Missing PCM data');
}

async function speech(base) {
  for (const id of [speaker, recognition]) {
    const response = await post(base, `dictation/models/${id}/download`);
    assert.equal((await response.json()).installed, true);
  }
  const audio = await post(base, 'dictation/tts/speak', {
    text: 'The quick brown fox jumps over the lazy dog.', model: speaker,
  });
  const pcm = resample(Buffer.from(await audio.arrayBuffer()));
  for (const model of ggufDir ? [recognition, ...gguf.keys()] : [recognition]) {
    const status = await fetch(`${base}/api/dictation/status?localModel=${model}`, { headers: { authorization } });
    assert.ok(status.ok, `Dictation status: ${status.status}`);
    const catalog = await status.json();
    assert.equal(catalog.activeModel, model);
    assert.equal(catalog.available, true, `${model} not available in packaged server`);
    await dictate(base, pcm, model);
  }
}

async function dictate(base, pcm, model) {
  const started = performance.now();
  await exchange(base, 'dictation', (frame, send) => {
    const dictationId = 'smoke';
    if (frame.type === 'ready') {
      send({ type: 'start', dictationId, format: 'audio/pcm;rate=16000;bits=16',
        options: { provider: 'local', language: 'en', localModel: model } });
    }
    if (frame.type === 'ack') {
      const seq = frame.ackSeq + 1;
      const chunk = pcm.subarray(seq * 16000, (seq + 1) * 16000);
      if (chunk.length) send({ type: 'chunk', dictationId, seq, audio: chunk.toString('base64') });
      else send({ type: 'finish', dictationId, finalSeq: frame.ackSeq });
    }
    if (frame.type === 'final') {
      console.log(`Dictation (${model}): ${frame.text} [${Math.round(performance.now() - started)} ms]`);
      const missing = ['quick', 'brown', 'fox', 'lazy', 'dog'].filter(word => !frame.text.toLowerCase().includes(word));
      assert.ok(missing.length <= 1, `Missing ${missing.join(', ')}`);
      return true;
    }
  });
}

try {
  process.env.HOME = home;
  if (windows) {
    process.env.USERPROFILE = home;
    process.env.APPDATA = path.join(home, 'Roaming');
    process.env.LOCALAPPDATA = path.join(home, 'Local');
  }
  for (const name of ['CONFIG', 'DATA', 'STATE', 'CACHE']) process.env[`XDG_${name}_HOME`] = path.join(home, name);
  for (const dir of [profile, cwd, path.join(profile, 'speech-models')]) mkdirSync(dir, { mode: 0o700 });
  if (models !== '--channel-only') await prepareModels();
  const server = await startDesktopBlood({
    packaged: true, bloodRoot, resourcesPath, appVersion, userDataDir: home,
    settingsPath: path.join(profile, 'settings.json'), opencodeCwd: cwd,
  }, { host: '127.0.0.1', port: 0, desktopClientToken });
  try {
    const base = `http://127.0.0.1:${server.getPort()}`;
    if (models !== '--channel-only') await speech(base);
    await terminal(base);
  } finally {
    await server.stop();
  }
  execFileSync(process.execPath, [
    serviceCheck || fileURLToPath(new URL('../server-service/blood-check.mjs', import.meta.url)),
    '--installed', resourcesPath,
  ], { windowsHide: true, stdio: 'inherit', timeout: 180000 });
} finally {
  rmSync(home, { recursive: true, force: true, maxRetries: 3 });
}
