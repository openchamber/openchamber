import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { binding } from '../../native.js';
import { writeFileAtomic } from '../opencode/atomic-write.js';
import { accountSchema } from './api-client.js';
import type { AccountFile, MachineState, SignedInAccount } from '../../../contracts/lib/openchamber-account/store.js';

export const EMPTY_MACHINE: MachineState = {
  instanceId: null, relayServerId: null, relayClaim: 'none', lastHeartbeatAt: null, accessEpoch: null,
  liveDeviceIds: [], pushDevicesVersion: null,
};
export const AVATAR_MAX_BYTES = 2097152;
export const isAvatarContentType = binding<(mime: string) => boolean>('core.avatarType');

const machine = z.object({
  instanceId: z.string().nullable(), relayServerId: z.string().nullable(),
  relayClaim: z.enum(['none', 'claimed', 'conflict']), lastHeartbeatAt: z.number().nullable(),
  accessEpoch: z.number().nullable(), liveDeviceIds: z.array(z.string()), pushDevicesVersion: z.string().nullable(),
});
const identity = { apiUrl: z.string().min(1), token: z.string().startsWith('oc_app_') };
const schema = z.object({
  version: z.literal(1),
  accounts: z.array(z.object({
    apiUrl: identity.apiUrl, accountId: z.string().min(1), deviceId: z.string().min(1),
    siteUrl: z.string().url(), token: identity.token, profile: accountSchema,
    avatar: z.object({ sourceUrl: z.string(), contentType: z.string() }).nullable(),
    installId: z.string().nullable(), signedInAt: z.number(), checkedAt: z.number(), machine: machine.default(EMPTY_MACHINE),
  })),
  pendingRevocations: z.array(z.object({ ...identity, since: z.number() })),
});
const empty: AccountFile = { version: 1, accounts: [], pendingRevocations: [] };
type Avatar = Pick<SignedInAccount, 'apiUrl' | 'accountId'>;

export function createAccountStore({ dataDir, now = Date.now }: { dataDir: string; now?: () => number }) {
  const filePath = join(dataDir, 'openchamber-account.json');
  const avatars = join(dataDir, 'openchamber-account-avatars');
  function avatarPath(entry: Avatar) {
    const hash = createHash('sha256').update(`${entry.apiUrl}\n${entry.accountId}`).digest('hex');
    return join(avatars, hash.slice(0, 32));
  }
  function readFile() {
    let source: string;
    try { source = readFileSync(filePath, 'utf8'); }
    catch (error) {
      if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') return empty;
      throw error;
    }
    try { return schema.parse(JSON.parse(source)); }
    catch { return null; }
  }
  const read = () => readFile() ?? empty;
  return {
    filePath, read,
    update(change: (file: AccountFile) => AccountFile) {
      const next = change(read());
      mkdirSync(dataDir, { recursive: true });
      if (!readFile()) renameSync(filePath, `${filePath}.unreadable-${now()}`);
      writeFileAtomic(filePath, JSON.stringify(next, null, 2) + '\n', { privateFile: true });
      return next;
    },
    readAvatar(entry: SignedInAccount) {
      if (!entry.avatar || !isAvatarContentType(entry.avatar.contentType)) return null;
      try { return { bytes: readFileSync(avatarPath(entry)), contentType: entry.avatar.contentType }; }
      catch { return null; }
    },
    writeAvatar(entry: Avatar, bytes: Uint8Array) {
      mkdirSync(avatars, { recursive: true });
      writeFileSync(avatarPath(entry), bytes, { mode: 0o600 });
    },
    removeAvatar(entry: Avatar) { rmSync(avatarPath(entry), { force: true }); },
  };
}
