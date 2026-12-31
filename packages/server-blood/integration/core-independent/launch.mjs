import { lstatSync } from 'node:fs';
import { writeAccountLaunch } from '../account-switch/write.mjs';

export function resolveAccountLaunch(env) {
  const keys = Object.keys(env);
  const apiUrl = env.OPENCHAMBER_ACCOUNT_API_URL ?? null;
  const relayUrl = env.OPENCHAMBER_ACCOUNT_RELAY_URL ?? null;
  if (keys.length && !(keys.length === 2 && apiUrl === 'http://127.0.0.1:28705' && relayUrl === 'https://relay.test')) {
    throw Error('Unsupported Account image');
  }
  const policy = lstatSync('/etc/openchamber/policy.json', { throwIfNoEntry: false });
  if (policy) throw Error('Managed policy requires a dedicated Account image');
  return Object.freeze({ apiUrl, relayUrl, devSync: false, enterprise: false });
}

export function prepareAccountLaunch(root, env) {
  return writeAccountLaunch(root, resolveAccountLaunch(env));
}

if (import.meta.main) {
  const [root, mode] = process.argv.slice(2);
  if (!['off', 'loopback'].includes(mode)) throw Error('Unsupported Account image');
  prepareAccountLaunch(root, mode === 'off' ? {} : {
    OPENCHAMBER_ACCOUNT_API_URL: 'http://127.0.0.1:28705',
    OPENCHAMBER_ACCOUNT_RELAY_URL: 'https://relay.test',
  });
}
