import fs from 'node:fs/promises';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { binding } from '../../native.js';
import { withSourceControlFileLock } from './file-lock.js';
import { normalizeOriginInstance } from './origin-instance.js';
import { isProviderId } from './provider-id.js';
import type { InstanceAliasSnapshot } from '../../../contracts/lib/source-control/instance-aliases.js';
export type { InstanceAliasSnapshot };
type Api = typeof import('../../../contracts/lib/source-control/instance-aliases.js');
type Providers = InstanceAliasSnapshot['providers'];
export const MAX_INSTANCE_ALIASES = 8;
function origin(raw: string) {
  try { return normalizeOriginInstance(raw, { label: 'Alias' }); } catch { return null; }
}
const normalize = binding<(form: string, value: string, resolve: typeof origin) => string>('forges.alias');
const validate = binding<(state: unknown, validId: typeof isProviderId) => Providers | null>('forges.aliasState');
const update = binding<(providers: Providers, provider: string, instance: string, aliases: string[]) => void>('forges.aliasSet');
export const normalizeInstanceAlias: Api['normalizeInstanceAlias'] = (form, value) => normalize(form, value, origin);
export const instanceHostname = (value: string) => normalize('hostname', value, origin);
const invalid = (cause?: unknown) => Object.assign(new Error('Source control instance aliases storage is invalid', { cause }), {
  code: 'INVALID_SOURCE_CONTROL_INSTANCE_ALIASES',
});
export const createInstanceAliasStore: Api['createInstanceAliasStore'] = ({ filePath, fsImpl = fs, lockWaitMs = 2000 }) => {
  let pending = Promise.resolve();
  async function list(): Promise<Providers> {
    let text: string;
    try { text = await fsImpl.readFile(filePath, 'utf8'); }
    catch (error) {
      if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') return {};
      throw error;
    }
    let raw: unknown;
    try { raw = JSON.parse(text); } catch (error) { throw invalid(error); }
    const providers = validate(raw, isProviderId);
    if (!providers) throw invalid();
    return providers;
  }
  const set: ReturnType<Api['createInstanceAliasStore']>['set'] = (provider, instance, aliases, check) => {
    const next = pending.then(() => withSourceControlFileLock(`${filePath}.lock`, async () => {
      const providers = await list();
      check?.(providers);
      update(providers, provider, instance, aliases);
      await fsImpl.mkdir(dirname(filePath), { recursive: true });
      const tmp = `${filePath}.${randomUUID()}.tmp`;
      try {
        await fsImpl.writeFile(tmp, `${JSON.stringify({ version: 1, providers }, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
        await fsImpl.chmod(tmp, 0o600);
        await fsImpl.rename(tmp, filePath);
      } catch (error) {
        await fsImpl.rm(tmp, { force: true }).catch(() => undefined);
        throw error;
      }
      return [...aliases];
    }, { fsImpl, waitMs: lockWaitMs }));
    pending = next.then(() => undefined, () => undefined);
    return next;
  };
  return Object.freeze({ list, set });
};
