import { lstat, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseManifestJson } from '@openchamber/sdk/schemas';
import { binding } from '../../native.js';
import { updateExtensionStore, type ExtensionStore } from './persist.js';
import { hasErrorCode } from './input-guards.js';

type Owners = ExtensionStore['installedIds'];
const pin = binding<(owners: NonNullable<Owners>, claims: Map<string, string[]>, previous: Owners) => boolean>('spaces.pinOwners');
export async function isMissingOwner(root: string) {
  try { await lstat(root); return false; }
  catch (error) { return hasErrorCode(error) && error.code === 'ENOENT'; }
}
export const pinLegacyInstallations = (file: string) => updateExtensionStore(file, async store => {
  const installedIds = { ...store.installedIds };
  const claims = new Map<string, string[]>();
  for (const root of store.paths) {
    if (installedIds[root]) continue;
    const registered = store.portableSources?.[root]?.id;
    if (registered) {
      installedIds[root] = registered;
      continue;
    }
    const manifest = await readFile(join(root, 'package.json'), 'utf8').catch(() => null);
    if (!manifest) continue;
    const result = parseManifestJson(manifest);
    if (!result.ok) continue;
    const id = result.manifest.contributes.panel.id;
    const roots = claims.get(id) ?? [];
    roots.push(root);
    claims.set(id, roots);
  }
  return pin(installedIds, claims, store.installedIds) ? { ...store, installedIds } : null;
});
