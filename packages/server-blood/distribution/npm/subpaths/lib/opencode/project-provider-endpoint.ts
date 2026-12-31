import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { CredentialEntry, CredentialKey } from '@opencode/client';
import { binding } from '../../native.js';
import { writePrivateFileAtomic } from './atomic-write.js';
import { openCodeCredentials } from './auth.js';
import type { projectProviderEndpoint as Endpoint } from '../../../contracts/lib/opencode/project-provider-endpoint.js';

const active = binding<(entries: readonly CredentialEntry[], provider: string) => (CredentialEntry & { value: CredentialKey }) | null>('core.catalogKey');
const digest = (...parts: string[]) => createHash('sha256').update(JSON.stringify(parts)).digest('hex');
export const projectProviderEndpoint: typeof Endpoint = async (directory, provider, url) => {
  const source = openCodeCredentials();
  const entry = source && active(await source.list(), provider);
  if (!entry) return null;
  const data = process.env.OPENCHAMBER_DATA_DIR || path.join(os.homedir(), '.config', 'openchamber');
  const root = path.join(data, 'project-provider-endpoints');
  const file = path.join(root, digest(fs.realpathSync(directory), provider));
  const fingerprint = digest(entry.id, url);
  return {
    key: entry.value.key,
    matches: () => fs.existsSync(file) && fs.readFileSync(file, 'utf8') === fingerprint,
    confirm() {
      fs.mkdirSync(root, { recursive: true, mode: 0o700 });
      writePrivateFileAtomic(file, fingerprint);
    },
  };
};
