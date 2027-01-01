import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createServer } from 'node:net';
import path from 'node:path';
import { speechWav } from './speech-controls.js';

const REQUEST_TIMEOUT_MS = 120000;
const IDLE_TIMEOUT_MS = 300000;

function llamaServerBinary() {
  if (process.env.OPENCHAMBER_LLAMA_SERVER) return process.env.OPENCHAMBER_LLAMA_SERVER;
  const homebrew = '/opt/homebrew/bin/llama-server';
  if (process.platform === 'darwin' && existsSync(homebrew)) return homebrew;
  return 'llama-server';
}

async function freePort() {
  const server = createServer();
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (!address) throw new Error('Could not allocate a ZONOS port');
  if (typeof address === 'string') throw new Error('Expected a TCP port');
  const port = address.port;
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return port;
}

function pcm16FromFloat32(bytes: Buffer) {
  const floats = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4);
  const pcm = Buffer.alloc(floats.length * 2);
  for (let index = 0; index < floats.length; index += 1) {
    const sample = Math.max(-1, Math.min(1, floats[index] ?? 0));
    pcm.writeInt16LE(Math.round(sample * 32767), index * 2);
  }
  return pcm;
}

export function createZonosEngine(modelDir: string) {
  const binary = llamaServerBinary();
  const model = path.join(modelDir, 'ZONOS3-Mini-Q8_0.gguf');
  const mmproj = path.join(modelDir, 'mmproj-ZONOS3-Mini-F32.gguf');
  let child: ReturnType<typeof spawn> | undefined;
  let closed = false;
  let port = 0;
  let ready: Promise<void> | undefined;
  let active = 0;
  let idle: NodeJS.Timeout | undefined;

  function close() {
    if (closed) return;
    closed = true;
    if (idle) clearTimeout(idle);
    child?.kill();
  }

  function scheduleIdle() {
    if (closed || active > 0) return;
    if (idle) clearTimeout(idle);
    idle = setTimeout(close, IDLE_TIMEOUT_MS);
  }

  async function start() {
    port = await freePort();
    if (closed) throw new Error('ZONOS engine is closed');
    const args = [
      '-m', model,
      '-mm', mmproj,
      '--host', '127.0.0.1',
      '--port', String(port),
    ];
    child = spawn(binary, args, {
      cwd: modelDir,
      windowsHide: true,
      stdio: 'ignore',
    });
    child.once('error', close);
    child.once('exit', close);
    const deadline = Date.now() + REQUEST_TIMEOUT_MS;
    while (Date.now() < deadline) {
      if (closed) throw new Error('Could not start ZONOS. Install llama-server with ZONOS support.');
      const response = await fetch(`http://127.0.0.1:${port}/health`, {
        signal: AbortSignal.timeout(1000),
        redirect: 'error',
      }).catch(() => undefined);
      if (response?.ok) return;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    throw new Error('ZONOS server did not become ready');
  }

  async function synthesize(text: string, _speaker = 0, speed = 1, pitch = 1, multilingual?: { voice: string; language: string }) {
    if (text.length > 4000) throw new Error('Speech engine accepts up to 4000 characters per request');
    if (closed || active >= 8) throw new Error('Speech engine is unavailable or busy');
    if (idle) clearTimeout(idle);
    active++;
    try {
      ready ??= start().catch((error: unknown) => {
        close();
        throw error;
      });
      await ready;
      if (closed || !child) throw new Error('ZONOS engine is unavailable');
      const voice = multilingual?.voice ?? 'Savannah_en-American_F_1';
      const language = multilingual?.language ?? 'en';
      const body = { input: text, response_format: 'pcm', speed, lang: language, voice };
      const signal = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
      signal.addEventListener('abort', close, { once: true });
      try {
        const response = await fetch(`http://127.0.0.1:${port}/tts`, {
          method: 'POST', redirect: 'error',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
          signal,
        });
        if (!response.ok) throw new Error(`ZONOS speech request failed (${response.status})`);
        const bytes = Buffer.from(await response.arrayBuffer());
        if (!bytes.length || bytes.length % 4) throw new Error('Invalid ZONOS audio');
        return await speechWav(pcm16FromFloat32(bytes), 44100, 1, pitch);
      } finally {
        signal.removeEventListener('abort', close);
      }
    } finally {
      active--;
      scheduleIdle();
    }
  }

  return {
    close,
    get closed() {
      return closed;
    },
    synthesize,
  };
}
