import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openCodeCredentials } from './auth.js';

const digest = (parts: string[]) => createHash('sha256').update(JSON.stringify(parts)).digest('hex');

export async function projectProviderEndpoint(directory: string, providerId: string, url: string) {
  const source = openCodeCredentials();
  if (!source) return null;
  const credentials = (await source.list()).filter((entry) => entry.integrationID === providerId && entry.active);
  const credential = credentials[0];
  if (credentials.length !== 1 || credential?.value.type !== 'key') return null;
  const root = path.join(process.env.OPENCHAMBER_DATA_DIR || path.join(os.homedir(), '.config', 'openchamber'), 'project-provider-endpoints');
  const file = path.join(root, digest([fs.realpathSync(directory), providerId]));
  const endpoint = digest([credential.id, url]);
  return {
    key: credential.value.key,
    matches: () => fs.existsSync(file) && fs.readFileSync(file, 'utf8') === endpoint,
    confirm: () => {
      fs.mkdirSync(root, { recursive: true, mode: 0o700 });
      const temporary = `${file}.${randomUUID()}`;
      try {
        fs.writeFileSync(temporary, endpoint, { flag: 'wx', mode: 0o600 });
        fs.renameSync(temporary, file);
      } finally {
        fs.rmSync(temporary, { force: true });
      }
    },
  };
}
