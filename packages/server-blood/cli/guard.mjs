import '../profile-guard.mjs';
import { readFileSync, writeFileSync } from 'node:fs';

const root = process.env.OC_TEST_ROOT;
const { port, pid } = JSON.parse(readFileSync(`${root}/transport.json`, 'utf8'));
const kill = process.kill.bind(process);
process.kill = (target, signal) => {
  const owned = pid || Number(readFileSync(`${root}/daemon-pid`, 'utf8'));
  if (!owned || target !== owned || ![0, 'SIGTERM'].includes(signal)) throw new Error('Unowned signal');
  return kill(target, signal);
};
const network = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  const address = new URL(url);
  if (address.protocol !== 'http:' || address.hostname !== '127.0.0.1' ||
      address.username || address.password || (pid && Number(address.port) !== port)) throw new Error('Unowned target');
  if (pid && address.pathname === '/api/openchamber/control') {
    writeFileSync(`${root}/request.json`, init.body, { mode: 0o600, flag: 'wx' });
  }
  return network(url, { ...init, redirect: 'error' });
};
