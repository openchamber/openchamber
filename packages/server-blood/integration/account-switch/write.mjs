import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export function writeAccountLaunch(root, launch) {
  const { apiUrl, relayUrl, devSync, enterprise } = launch;
  for (const origin of [apiUrl, relayUrl]) {
    if (origin !== null && !/^https?:\/\/[a-zA-Z0-9.:[\]_-]+$/.test(origin)) throw Error('Invalid Account origin');
  }
  if (typeof devSync !== 'boolean' || typeof enterprise !== 'boolean') throw Error('Invalid Account policy');
  const rows = [apiUrl ?? '', relayUrl ?? '', Number(devSync), Number(enterprise)];
  mkdirSync(join(root, 'include'), { recursive: true });
  writeFileSync(join(root, 'include/oc_account.inc'),
    rows.map((value, i) => `[${i + 3}] = "${value}",\n`).join(''), { flag: 'wx', mode: 0o400 });
  return launch;
}
