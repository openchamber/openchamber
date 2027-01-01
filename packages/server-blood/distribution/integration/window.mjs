import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import { join } from 'node:path';

assert.deepEqual(Object.keys(networkInterfaces()), ['lo']);
assert.equal(process.cwd(), process.env.OC_TEST_ROOT);
const root = process.cwd();
const profile = join(root, 'Code profile');
const extensions = join(root, 'Code extensions');
const flags = [`--user-data-dir=${profile}`, `--extensions-dir=${extensions}`];

async function until(probe, reason) {
  for (let n = 0; n < 150; n++) {
    const result = await probe();
    if (result) return result;
    await delay(150);
  }
  throw new Error(reason);
}

async function connect(target) {
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await once(ws, 'open');
  const pending = new Map();
  const contexts = new Set();
  let sequence = 0;
  ws.onmessage = event => {
    const message = JSON.parse(event.data);
    if (message.method === 'Runtime.executionContextCreated' && message.params.context.auxData?.isDefault) {
      contexts.add(message.params.context.id);
    }
    if (message.method === 'Runtime.executionContextDestroyed') contexts.delete(message.params.executionContextId);
    if (message.method === 'Runtime.executionContextsCleared') contexts.clear();
    pending.get(message.id)?.(message);
  };
  function call(method, params = {}) {
    const id = ++sequence;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`CDP timeout: ${method}`)), 30000);
      pending.set(id, message => {
        clearTimeout(timer);
        pending.delete(id);
        if (message.error) reject(new Error(message.error.message));
        else resolve(message.result);
      });
      ws.send(JSON.stringify({ id, method, params }));
    });
  }
  await call('Runtime.enable');
  return {
    contexts, call, close: () => ws.close(),
    async evaluate(expression, contextId) {
      const reply = await call('Runtime.evaluate', { expression, contextId, returnByValue: true, awaitPromise: true });
      if (reply.exceptionDetails) throw new Error(reply.exceptionDetails.exception?.description ?? 'Evaluation failed');
      return reply.result.value;
    },
  };
}

async function windowCheck(executable, args, env, check) {
  const browser = spawn(executable, [...args, '--remote-debugging-port=0'], { env, stdio: ['ignore', 'ignore', 'pipe'] });
  const closed = once(browser, 'close');
  let port;
  let log = '';
  browser.stderr.on('data', data => {
    log += data;
    port = log.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/)?.[1];
  });
  const connections = new Map();
  async function targets() {
    if (browser.exitCode !== null || browser.signalCode) throw new Error(`${executable} exited: ${log.slice(-900)}`);
    if (!port) return [];
    return (await fetch(`http://127.0.0.1:${port}/json/list`, { redirect: 'error' })).json();
  }
  async function attach(target) {
    if (!connections.has(target.id)) connections.set(target.id, await connect(target));
    return connections.get(target.id);
  }
  try {
    await check(targets, attach);
  } finally {
    for (const connection of connections.values()) connection.close();
    browser.kill('SIGTERM');
    const timeout = setTimeout(() => browser.kill('SIGKILL'), 7000);
    await closed;
    clearTimeout(timeout);
  }
}

async function desktopStreams(page) {
  const output = await page.evaluate(`(async () => {
    const terminal = window.__OPENCHAMBER_RUNTIME_APIS__.terminal;
    const cwd = '/private/desktop/blood-workspace';
    const {sessionId} = await terminal.createSession({cwd, shell:'sh', mode:'command', command:'echo LAST; exit 37'});
    return new Promise((resolve, reject) => {
      let text = '';
      const stream = terminal.connect(sessionId, {
        onError: reject,
        onEvent(event) {
          text += event.data ?? '';
          if (event.type === 'exit' || event.status === 'exited') {
            stream.close();
            resolve([text.trim(), event.exitCode]);
          }
        },
      }, cwd);
    });
  })()`);
  if (process.platform === 'darwin') {
    assert.equal(output.length, 2);
    assert.match(output[0], /^LAST(?:\r?\nexit)?$/);
    assert.equal(output[1], 37);
  } else assert.deepEqual(output, ['LAST', 37]);
  const speech = existsSync('/private/chamber/speech-models/kokoro-v1_0');
  const voice = await page.evaluate(`(async () => {
    const selected = await window.__OPENCHAMBER_DESKTOP__.invoke('desktop_voice_selection', {sttLocalModel:'parakeet-uk-v3-int8'});
    const base = window.__OPENCHAMBER_API_BASE_URL__;
    const response = await fetch(base + '/auth/url-token', {
      method:'POST', credentials:'include', headers:{authorization:'Bearer ' + window.__OPENCHAMBER_CLIENT_TOKEN__}
    });
    if (!response.ok) throw new Error('URL grant failed: ' + response.status);
    const {token} = await response.json();
    const endpoint = base.replace('http:', 'ws:') + '/api/dictation/ws';
    let pcm;
    if (${speech}) {
      const audio = await fetch(base + '/api/dictation/tts/speak', {
        method:'POST', headers:{authorization:'Bearer ' + window.__OPENCHAMBER_CLIENT_TOKEN__, 'content-type':'application/json'},
        body: JSON.stringify({text:'The quick brown fox jumps over the lazy dog.', model:'kokoro-v1_0'}),
      });
      if (!audio.ok) throw new Error('TTS failed: ' + audio.status);
      const wav = await audio.arrayBuffer();
      const header = new DataView(wav);
      const rate = header.getUint32(24, true);
      if (header.getUint16(22, true) !== 1 || header.getUint16(34, true) !== 16 || rate < 16000 ||
          header.getUint32(36) !== 0x64617461) throw new Error('Expected mono PCM WAV');
      const samples = new Int16Array(wav, 44);
      const converted = new Int16Array(Math.floor(samples.length * 16000 / rate));
      for (let i = 0; i < converted.length; i++) converted[i] = samples[Math.floor(i * rate / 16000)];
      pcm = new Uint8Array(converted.buffer);
    }
    const open = suffix => new Promise((resolve, reject) => {
      const socket = new WebSocket(endpoint + suffix);
      const send = frame => socket.send(JSON.stringify({dictationId:'test', ...frame}));
      socket.onmessage = event => {
        const frame = JSON.parse(event.data);
        if (!pcm || !suffix || frame.type === 'final') {
          resolve(frame.text ?? frame.type);
          socket.close();
        } else if (frame.type === 'ready') {
          send({type:'start', format:'audio/pcm;rate=16000;bits=16',
            options:{provider:'local', language:'en', localModel:'parakeet-uk-v3-int8'}});
        } else if (frame.type === 'ack') {
          const seq = frame.ackSeq + 1;
          const part = pcm.subarray(seq * 16000, (seq + 1) * 16000);
          if (part.length) send({type:'chunk', seq, audio:btoa(String.fromCharCode(...part))});
          else send({type:'finish', finalSeq:frame.ackSeq});
        } else if (frame.type === 'error') reject(new Error(frame.message));
      };
      socket.onerror = () => resolve('denied');
    });
    return [selected?.ok, await open(''), await open('?oc_url_token=' + encodeURIComponent(token))];
  })()`);
  assert.deepEqual(voice.slice(0, 2), [true, 'denied']);
  if (speech) assert.match(voice[2], /quick brown fox.*lazy dog/i);
  else assert.equal(voice[2], 'ready');
  console.log('Dictation:', voice[2]);
}

if (existsSync('/desktop')) {
  assert.ok(existsSync('/desktop/resources/app.asar') || (process.env.OC_UNARCHIVED === '1' && existsSync('/desktop/resources/app/package.json')));
  const data = '/private/chamber';
  writeFileSync(`${data}/settings.json`, '{"desktopKeepServerRunning":false}');
  let running;
  for (const [service, keep] of [['0', false], ['1', true], ['1', false]]) {
    let url;
    await windowCheck('/desktop/openchamber', [], {
      ...process.env, HOME: '/private/home', OPENCHAMBER_DATA_DIR: data,
      OPENCHAMBER_DESKTOP_USER_DATA_DIR: '/private/desktop', OPENCHAMBER_DESKTOP_SERVICE: service,
    }, async (targets, attach) => {
      const target = await until(async () => (await targets()).find(t => t.type === 'page' && t.url.startsWith('openchamber-ui://app')), 'No packaged window');
      const page = await attach(target);
      await until(() => page.evaluate(`typeof require === 'undefined' && !!document.querySelector('#root > *:not(#initial-loading)') &&
        !document.querySelector('#initial-loading')`), 'No rendered desktop UI');
      url = await until(async () => {
        const port = JSON.parse(readFileSync(`${data}/settings.json`)).desktopLocalPort;
        if (!port) return;
        const origin = `http://127.0.0.1:${port}`;
        const health = await fetch(`${origin}/health`).catch(() => null);
        if (!health) return;
        assert.equal((await health.json()).runtime, 'desktop');
        return origin;
      }, 'No live desktop server');
      assert.equal((await fetch(`${url}/api/session-warming`)).status, 401);
      await until(() => page.evaluate(`!!document.querySelector('[contenteditable="true"]')`).catch(() => false), 'No chat composer');
      await desktopStreams(page);
      if (service === '1') {
        const status = await page.evaluate(`window.__OPENCHAMBER_DESKTOP__.invoke('desktop_server_service_status')`);
        assert.ok(status.running && status.startedAt);
        if (running) assert.deepEqual({ url, startedAt: status.startedAt }, running);
        running = { url, startedAt: status.startedAt };
        const result = await page.evaluate(`window.__OPENCHAMBER_DESKTOP__.invoke('desktop_server_set_keep_running', {enabled:${keep}})`);
        assert.equal(result.keepRunning, keep);
      }
    });
    if (keep) assert.equal((await fetch(`${url}/health`)).status, 200);
    else await until(() => fetch(`${url}/health`).then(() => false, () => true), 'Desktop server survived quit');
    console.log('Packaged Electron, terminal LAST exit 37, voice grant required and ready; service:', service, 'kept:', keep);
  }
}

async function editor(restart) {
  await windowCheck('/editor/code', [...flags, '--new-window', '--skip-welcome', '--skip-release-notes',
    '--disable-extension', 'vscode.git', '--disable-extension', 'vscode.git-base',
    '--disable-telemetry', '--disable-updates'], process.env, async (targets, attach) => {
    const workbench = await until(async () => (await targets()).find(t => t.type === 'page' && t.url.includes('workbench')), 'No Code workbench');
    const page = await attach(workbench);
    const button = await until(() => page.evaluate(`(() => {
      const item = [...document.querySelectorAll('.activitybar [aria-label]')].find(x => /^OpenChamber/i.test(x.ariaLabel));
      if (!item) return;
      const {x,y,width,height} = item.getBoundingClientRect();
      return { x: x + width/2, y: y + height/2, active: item.getAttribute('aria-selected') === 'true' };
    })()`), 'No OpenChamber activity bar button');
    if (!button.active) for (const type of ['mousePressed', 'mouseReleased']) {
      await page.call('Input.dispatchMouseEvent', { type, x: button.x, y: button.y, button: 'left', clickCount: 1 });
    }
    const { frame, context } = await until(async () => {
      for (const target of await targets()) {
        if (!['iframe', 'page'].includes(target.type)) continue;
        const frame = await attach(target);
        for (const context of frame.contexts) {
          if (await frame.evaluate(`window.__OPENCHAMBER_RUNTIME_APIS__?.runtime.platform === 'vscode' &&
            document.querySelector('#root')?.childElementCount > 0`, context).catch(() => false)) return { frame, context };
        }
      }
    }, 'No rendered OpenChamber webview');
    const result = await frame.evaluate(`(async () => {
      const {settings} = window.__OPENCHAMBER_RUNTIME_APIS__;
      const before = (await settings.load()).settings.fontSize;
      if (!${restart}) await settings.save({fontSize:123});
      return [before,(await settings.load()).settings.fontSize];
    })()`, context);
    assert.deepEqual(result, [restart ? 123 : 110, 123]);
    console.log('VS Code installed extension, rendered webview, settings bridge', result);
  });
}

if (existsSync('/editor/code')) {
  mkdirSync(`${profile}/User`, { recursive: true });
  writeFileSync(`${profile}/User/settings.json`, JSON.stringify({
    'openchamber.apiUrl': 'http://127.0.0.1:1', 'git.enabled': false,
    'telemetry.telemetryLevel': 'off', 'update.mode': 'none', 'extensions.autoUpdate': false,
    'extensions.autoCheckUpdates': false, 'workbench.startupEditor': 'none',
  }));
  const config = `${process.env.HOME}/.config/openchamber`;
  mkdirSync(config, { recursive: true });
  writeFileSync(`${config}/settings.json`, '{"fontSize":110}');
  const cli = args => execFileSync('/editor/bin/code', [...flags, ...args], { encoding: 'utf8', timeout: 30000 });
  cli(['--install-extension', '/openchamber.vsix']);
  assert.match(cli(['--list-extensions']), /^fedaykindev\.openchamber$/im);
  console.log('VS Code', JSON.parse(readFileSync('/editor/resources/app/package.json')).version);
  await editor(false);
  await editor(true);
}
