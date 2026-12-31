// node matrix.mjs <install root with node_modules> <api|token|cli> <managed|external|docker> <none|models> <work>
// Asks every /api/dictation route the same questions, without a sign-in and with one.
import fs from 'node:fs'; import { join } from 'node:path'; import { createRequire } from 'node:module'; import { pathToFileURL } from 'node:url';
import { spawn } from 'node:child_process'; import { randomBytes } from 'node:crypto'; import http from 'node:http';
const [root, launch, core, models, work] = process.argv.slice(2);
const password = 'fake-dictation-check'; const profile = process.env.OPENCHAMBER_DATA_DIR; const mark = join(work, 'python-ran');
const pause = ms => new Promise(r => setTimeout(r, ms));
if (models === 'models') {
  const to = join(profile, 'speech-models'); fs.mkdirSync(to, { recursive: true, mode: 0o700 });
  const uk = 'sherpa-onnx-parakeet-uk-v3-int8-8edc8db7'; fs.cpSync(join(process.env.VOICE_MODELS, uk), join(to, uk), { recursive: true }); fs.chmodSync(join(to, uk), 0o700); for (const f of fs.readdirSync(join(to, uk))) fs.chmodSync(join(to, uk, f), 0o600);
  const h = join(to, 'holos-uk-v1-linux-x64-onnx'); fs.mkdirSync(join(h, 'python/bin'), { recursive: true });
  for (const f of ['encoder.onnx', 'decoder.onnx', 'source.onnx', 'prosody.onnx', 'holos_onnx.json', 'stress.trie', 'ipa_uk.py']) fs.copyFileSync(join(process.env.HOLOS_FILES, f), join(h, f));
  fs.writeFileSync(join(h, 'voices.npz'), Buffer.alloc(3664, 1));
  fs.writeFileSync(join(h, 'python/bin/python3.11'), `#!/bin/sh\necho ran >> ${mark}\n`, { mode: 0o755 });
}
const kids = []; let log = '';
if (core !== 'managed') {
  const oc = spawn('/usr/local/bin/opencode', ['serve', '--hostname', '127.0.0.1', '--port', '4196'], { cwd: process.cwd(), env: { ...process.env, OPENCODE_PASSWORD: 'fake-core' }, stdio: ['ignore', 'pipe', 'pipe'] });
  kids.push(oc); for (const s of [oc.stdout, oc.stderr]) s.on('data', d => { log += d; });
  for (let i = 0; i < 300; i++) { if (await fetch('http://127.0.0.1:4196/').then(() => true, () => false)) break; await pause(200); }
  Object.assign(process.env, { OPENCODE_HOST: 'http://127.0.0.1:4196', OPENCODE_PORT: '4196', OPENCODE_SKIP_START: 'true', OPENCODE_PASSWORD: 'fake-core', OPENCODE_SERVER_PASSWORD: 'fake-core' });
  if (core === 'docker') Object.assign(process.env, { OPENCHAMBER_DOCKER: '1', OPENCHAMBER_LOCAL_OPENCODE_BINARY: '' });
}
const out = {}; let server, site, bearer, exit = 0;
try {
  if (launch === 'cli') {
    const port = 3177; const bin = JSON.parse(fs.readFileSync(join(root, 'node_modules/@openchamber/web/package.json'))).bin.openchamber;
    const file = join(root, 'node_modules/@openchamber/web', bin); const args = ['serve', '--foreground', '--port', String(port), '--ui-password', password];
    const child = file.endsWith('.js') ? spawn(process.execPath, [file, ...args], { stdio: ['ignore', 'pipe', 'pipe'] }) : spawn(file, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    kids.push(child); for (const s of [child.stdout, child.stderr]) s.on('data', d => { log += d; }); child.on('exit', c => { log += `\n[serve exited ${c}]`; });
    site = `http://127.0.0.1:${port}`;
  } else {
    const req = createRequire(join(root, 'x.js')); const load = n => import(pathToFileURL(req.resolve(n)));
    const { startWebUiServer } = await load('@openchamber/web');
    if (launch === 'token') bearer = 'oc_client_desktop_' + randomBytes(32).toString('base64url');
    server = await startWebUiServer({ port: 0, host: '127.0.0.1', uiPassword: password, attachSignals: false, exitOnShutdown: false, ...(bearer && { desktopClientToken: bearer }) });
    site = `http://127.0.0.1:${server.getPort()}`;
  }
  let up; for (let i = 0; i < 600 && !up; i++) { up = await fetch(site + '/health').then(r => r.ok && r.json(), () => null); if (!up) { if (/serve exited/.test(log)) break; await pause(200); } }
  if (!up) throw new Error('did not start: ' + log.slice(-700));
  const login = await fetch(site + '/auth/session', { method: 'POST', headers: { 'content-type': 'application/json', origin: site, 'sec-fetch-site': 'same-origin' }, body: JSON.stringify({ password }) });
  const cookie = login.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
  for (let i = 0; i < 150; i++) { up = await (await fetch(site + '/health')).json(); if (up.isOpenCodeReady) break; await pause(200); }
  out.start = `login ${login.status}, OpenCode ready ${up.isOpenCodeReady}, port ${up.openCodePort === 4196 ? 'external' : up.openCodePort ? 'own' : 'none'}`;
  const brief = (type, b) => { const t = b.toString(); if (b.subarray(0, 4).toString() === 'RIFF') return 'WAV'; try { const j = JSON.parse(t);
    if (j.ttsModels) return `${j.provider} available=${j.available} reason=${j.reasonCode ?? '-'} active=${j.activeModel ?? '-'} stt=${j.models.length} tts=${j.ttsModels.length} installed=${[...j.models, ...j.ttsModels].filter(m => m.installed).map(m => m.id).join('+') || '-'}`; } catch {} return t.replace(/\s+/g, ' ').slice(0, 110); };
  const ask = async (name, who, method, path, body, origin = site) => { const headers = { origin, 'sec-fetch-site': 'same-origin', ...who, ...(body !== undefined && { 'content-type': 'application/json' }) };
    try { const r = await fetch(site + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(90000) }); out[name] = `${r.status} ${brief(r.headers.get('content-type'), Buffer.from(await r.arrayBuffer()))}`; } catch (e) { out[name] = 'ERR ' + e.message; } };
  const socket = (name, who, drive) => new Promise(done => { const got = []; const end = v => { clearTimeout(timer); out[name] = v; done(); };
    const timer = setTimeout(() => end('timeout ' + got.join(' ')), 90000);
    const r = http.get(site + '/api/dictation/ws', { headers: { connection: 'Upgrade', upgrade: 'websocket', 'sec-websocket-version': '13', 'sec-websocket-key': randomBytes(16).toString('base64'), origin: site, ...who } });
    r.on('response', s => { s.resume(); end(`${s.statusCode}`); }); r.on('error', e => end('ERR ' + e.message));
    r.on('upgrade', (_s, sock, head) => { let buf = head; const send = o => { const p = Buffer.from(JSON.stringify(o)), k = randomBytes(4); const h = p.length < 126 ? Buffer.from([0x81, 0x80 | p.length]) : p.length < 65536 ? Buffer.from([0x81, 0xfe, p.length >> 8, p.length & 255]) : Buffer.from([0x81, 0xff, 0, 0, 0, 0, p.length >>> 24, (p.length >> 16) & 255, (p.length >> 8) & 255, p.length & 255]);
        sock.write(Buffer.concat([h, k, p.map((b, i) => b ^ k[i % 4])])); };
      sock.on('error', () => {}); sock.on('close', () => end(`101 ${got.join(' ')} closed`));
      const read = () => { while (buf.length > 1) { let n = buf[1] & 127, at = 2; if (n === 126) { if (buf.length < 4) return; n = buf.readUInt16BE(2); at = 4; } if (buf.length < at + n) return; const text = buf.subarray(at, at + n).toString(), op = buf[0] & 15; buf = buf.subarray(at + n); if (op !== 1) continue;
          const m = JSON.parse(text); if (got.at(-1) !== m.type) got.push(m.type); if (drive(m, send)) { sock.removeAllListeners('close'); sock.destroy(); return end(`101 ${got.join(' ')}${m.text !== undefined ? ' "' + m.text.slice(0, 60) + '"' : ''}${m.error ? ' ' + m.error.slice(0, 70) : ''}`); } } };
      sock.on('data', d => { buf = Buffer.concat([buf, d]); read(); }); read(); }); });
  let fed; const dictate = (m, send) => { const id = "d1"; if (m.type === "ready") { fed = false; send({ type: "start", dictationId: id, format: "audio/pcm;rate=16000;bits=16", options: { provider: "local", localModel: "parakeet-uk-v3-int8", language: "en" } }); }
    else if (m.type === "ack" && !fed) { fed = true; const wav = fs.readFileSync(join(process.env.HOLOS_FILES, "human.wav")); const pcm = wav.subarray(wav.indexOf("data") + 8);
      let seq = 0; for (let i = 0; i < pcm.length; i += 32000, seq++) send({ type: "chunk", dictationId: id, seq, audio: pcm.subarray(i, i + 32000).toString("base64") }); send({ type: "finish", dictationId: id, finalSeq: seq - 1 }); }
    return m.type === "final" || m.type === "error"; };
  const set = async (tag, who) => {
    await ask(tag + 'status', who, 'GET', '/api/dictation/status');
    await ask(tag + 'status compatible', who, 'GET', '/api/dictation/status?provider=openai-compatible');
    await ask(tag + 'status parakeet-uk', who, 'GET', '/api/dictation/status?provider=local&localModel=parakeet-uk-v3-int8');
    await ask(tag + 'speak empty', who, 'POST', '/api/dictation/tts/speak', { text: ' ' });
    await ask(tag + 'speak kokoro', who, 'POST', '/api/dictation/tts/speak', { text: 'Hello', model: 'kokoro-v1_0' });
    await ask(tag + 'speak holos', who, 'POST', '/api/dictation/tts/speak', { text: 'Добрий день', model: 'holos-uk-v1' });
    await ask(tag + 'speak auto', who, 'POST', '/api/dictation/tts/speak', { text: 'Добрий день, як справи', language: 'auto' });
    await ask(tag + 'download unknown', who, 'POST', '/api/dictation/models/nope/download', {});
    await ask(tag + 'delete unknown', who, 'DELETE', '/api/dictation/models/nope');
    await ask(tag + 'delete kokoro', who, 'DELETE', '/api/dictation/models/kokoro-v1_0');
    await ask(tag + 'download kokoro', who, 'POST', '/api/dictation/models/kokoro-v1_0/download', {});
    await socket(tag + 'ws', who, m => m.type === 'ready');
  };
  await set('no sign-in: ', {}); await set('wrong token: ', { authorization: 'Bearer ' + 'x'.repeat(48) });
  await set('', { cookie }); if (models === 'models') await socket('ws dictation', { cookie }, dictate);
  if (bearer) { await ask('desktop token: status', { authorization: `Bearer ${bearer}` }, 'GET', '/api/dictation/status'); await ask('desktop token: speak kokoro', { authorization: `Bearer ${bearer}` }, 'POST', '/api/dictation/tts/speak', { text: 'Hello', model: 'kokoro-v1_0' }); }
  if (models === 'models') await ask('delete parakeet-uk', { cookie }, 'DELETE', '/api/dictation/models/parakeet-uk-v3-int8');
  out['python from the profile ran'] = String(fs.existsSync(mark));
} catch (e) { out.failed = e.message.slice(0, 700); exit = 1; }
await server?.stop?.({ exitProcess: false }); for (const k of kids.reverse()) k.kill('SIGTERM'); await pause(1500);
console.log(JSON.stringify(out, null, 1)); process.exit(exit);
