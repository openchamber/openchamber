import { spawn } from 'node:child_process';
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import { createConnection, createServer } from 'node:net';
import { constants, setPriority } from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';
import { acquireMacFastJob, macCheckDirectory, tryMacLock } from './mac-check-coordination.mjs';

// The socket exists only during admission. A single fresh worker reads ALL
// inputs after admission closes, including Git refs, untracked files, configs
// and installed dependencies. A late request always gets another check.
function requestKey() {
  return createHash('sha256').update(JSON.stringify([
    import.meta.filename, process.cwd(), process.execPath, process.execArgv, process.argv,
    process.umask(), Object.entries(process.env).sort(([a], [b]) => a.localeCompare(b)),
  ])).digest('hex');
}

// Never accept a status from a stray listener or a transcript left on disk.
// Prove a matching launch without sending the environment over the socket.
const proof = (key, nonce) => createHmac('sha256', key).update(nonce).digest('hex');

async function join(file, key) {
  const info = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!info?.isSocket() || info.uid !== process.getuid()) return null;
  const socket = createConnection(file);
  try {
    await once(socket, 'connect');
    const nonce = randomBytes(32);
    socket.write(nonce);
    socket.setTimeout(1500, () => socket.destroy());
    const lines = createInterface({ input: socket });
    let ready = false;
    for await (const line of lines) {
      if (!ready) {
        if (line !== proof(key, nonce)) throw new Error('Unexpected local check listener');
        socket.setTimeout(0);
        ready = true;
        console.error('[fast] Joined the pending check.');
        continue;
      }
      const [channel, value] = JSON.parse(line);
      if (channel === 'exit' && Number.isInteger(value) && value >= 0 && value < 256) return value;
      if (channel !== 'stdout' && channel !== 'stderr') throw new Error('Invalid check stream');
      process[channel].write(Buffer.from(value, 'base64'));
    }
  } catch (error) {
    if (!['ENOENT', 'ECONNRESET', 'ECONNREFUSED'].includes(error.code)) throw error;
  } finally {
    socket.destroy();
  }
  return null;
}

async function lead(file, key, admission, directory) {
  const clients = new Set();
  const stop = new AbortController();
  let cancelled;
  let worker;
  const stopIfAlone = () => {
    if (!cancelled || clients.size || stop.signal.aborted) return;
    stop.abort();
    if (worker?.pid && worker.exitCode === null && !worker.signalCode) {
      try { process.kill(-worker.pid, cancelled); } catch (error) { if (error.code !== 'ESRCH') throw error; }
    }
  };
  const cancel = (signal) => { cancelled = signal; stopIfAlone(); };
  const signals = ['SIGTERM', 'SIGINT', 'SIGHUP'];
  const send = (channel, data) => {
    if (!cancelled) process[channel].write(data);
    if (!clients.size) return;
    const message = JSON.stringify([channel, Buffer.from(data).toString('base64')]) + '\n';
    for (const client of clients) client.write(message);
  };
  const connecting = new Set();
  const server = createServer((socket) => {
    connecting.add(socket);
    socket.on('error', () => socket.destroy());
    socket.once('close', () => { connecting.delete(socket); clients.delete(socket); stopIfAlone(); });
    socket.once('readable', () => {
      const nonce = socket.read(32);
      if (!nonce || nonce.length !== 32 || !connecting.delete(socket)) return socket.destroy();
      socket.write(`${proof(key, nonce)}\n`);
      clients.add(socket);
      socket.resume();
    });
  });
  let gate;
  let status = 1;
  try {
    for (const signal of signals) process.on(signal, cancel);
    const stale = fs.lstatSync(file, { throwIfNoEntry: false });
    if (stale) {
      if (!stale.isSocket() || stale.uid !== process.getuid()) throw new Error('Unsafe check socket');
      fs.unlinkSync(file);
    }
    server.listen(file);
    await once(server, 'listening');
    gate = await acquireMacFastJob((message) => send('stderr', `${message}\n`), { directory, signal: stop.signal });
    server.close();
    for (const client of connecting) client.destroy();
    admission.release();
    if (clients.size) send('stderr', '[fast] Sharing one check with concurrent requests.\n');
    // Keep the kernel lock through a coordinator crash. A cancellation can
    // stop this worker's own group only after the last caller disconnects.
    worker = spawn(process.execPath, [...process.execArgv, import.meta.filename, ...process.argv.slice(2)], {
      detached: true, stdio: ['ignore', 'pipe', 'pipe', gate.fd],
    });
    if (gate.yielding) {
      try { setPriority(worker.pid, 10); } catch { /* it already ended, or never started: `close` or `error` reports it */ }
    }
    worker.stdout.on('data', (data) => send('stdout', data));
    worker.stderr.on('data', (data) => send('stderr', data));
    const [code, signal] = await once(worker, 'close');
    status = code ?? 128 + constants.signals[signal];
  } catch (error) {
    if (!stop.signal.aborted) send('stderr', `[fast] ${error.message}\n`);
  } finally {
    if (server.listening) server.close();
    for (const client of connecting) client.destroy();
    for (const client of clients) client.end(`${JSON.stringify(['exit', status])}\n`);
    for (const signal of signals) process.off(signal, cancel);
    gate?.release();
    admission.release();
  }
  return cancelled ? 128 + constants.signals[cancelled] : status;
}

export async function queueFastCheck() {
  const directory = macCheckDirectory();
  const key = requestKey();
  const file = path.join(directory, `${key.slice(0, 20)}.sock`);
  let interval = 5;
  for (;;) {
    const admission = tryMacLock(directory, 'admission');
    if (admission) return lead(file, key, admission, directory);
    if (interval === 5) console.error('[fast] Waiting for the local check queue.');
    const result = await join(file, key);
    if (result !== null) return result;
    await delay(interval);
    interval = Math.min(interval * 2, 500);
  }
}

if (import.meta.main) {
  const { runChangedChecks } = await import('../check-changed.mjs');
  await runChangedChecks();
}
