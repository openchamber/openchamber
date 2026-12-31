import { chmodSync, mkdirSync, readFileSync, renameSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { binding } from '../../../native.js';
import { openChamberDataDir } from '../../shared/data-dir.js';
import { isMissingFileError } from '../../shared/file-errors.js';
import type { CredentialJson, ManagedCredential } from './contracts.js';

const filename = binding<(provider: string) => string>('quota.filename');
const directory = () => join(openChamberDataDir(), 'quota');
const pathFor = (id: string) => join(directory(), filename(id));

export function readQuotaCredential<T>(id: string, normalize: (value: CredentialJson) => T) {
  try {
    return normalize(JSON.parse(readFileSync(pathFor(id), 'utf8')));
  } catch (error) {
    if (!isMissingFileError(error)) console.warn(`Failed to read ${id} quota credentials`);
    return null;
  }
}

function discardStaging(path: string) {
  try { unlinkSync(path); } catch { return; }
}
export function writeQuotaCredential(id: string, credential: ManagedCredential) {
  const path = pathFor(id);
  const parent = dirname(path);
  if (mkdirSync(parent, { recursive: true, mode: 0o700 })) chmodSync(parent, 0o700);
  const staging = `${path}.${process.pid}.${Date.now()}.tmp`;
  try {
    writeFileSync(staging, `${JSON.stringify(credential, null, 2)}\n`, { mode: 0o600 });
    chmodSync(staging, 0o600);
    renameSync(staging, path);
    chmodSync(path, 0o600);
  } finally {
    discardStaging(staging);
  }
}

function unlink(path: string) {
  try { unlinkSync(path); } catch (error) {
    if (!isMissingFileError(error)) throw error;
  }
}
export const deleteQuotaCredential = (id: string) => unlink(pathFor(id));
export const deleteLegacyOpenCodeGoCredential = () => unlink(join(directory(), 'opencode-go.json'));
export function deleteLegacyOllamaCloudCredential() {
  const folder = directory();
  for (const remove of [
    () => unlink(join(folder, 'ollama-cloud.json')),
    () => rmSync(join(folder, 'ollama-cloud'), { recursive: true, force: true }),
  ]) {
    try { remove(); } catch (error) {
      if (!isMissingFileError(error)) console.warn('Failed to remove obsolete Ollama Cloud credential:', error);
    }
  }
}
