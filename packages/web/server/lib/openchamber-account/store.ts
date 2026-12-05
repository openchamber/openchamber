import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

import { writeFileAtomic } from '../opencode/atomic-write.js';
import { accountSchema } from './api-client.js';

const machineSchema = z.object({
  instanceId: z.string().nullable(),
  relayServerId: z.string().nullable(),
  relayClaim: z.enum(['none', 'claimed', 'conflict']),
  lastHeartbeatAt: z.number().nullable(),
  accessEpoch: z.number().nullable(),
  liveDeviceIds: z.array(z.string()),
  pushDevicesVersion: z.string().nullable(),
});

export type MachineState = z.infer<typeof machineSchema>;

export const EMPTY_MACHINE: MachineState = {
  instanceId: null,
  relayServerId: null,
  relayClaim: 'none',
  lastHeartbeatAt: null,
  accessEpoch: null,
  liveDeviceIds: [],
  pushDevicesVersion: null,
};

const signedInAccountSchema = z.object({
  apiUrl: z.string().min(1),
  accountId: z.string().min(1),
  deviceId: z.string().min(1),
  siteUrl: z.string().url(),
  token: z.string().startsWith('oc_app_'),
  profile: accountSchema,
  avatar: z.object({ sourceUrl: z.string(), contentType: z.string() }).nullable(),
  installId: z.string().nullable(),
  signedInAt: z.number(),
  checkedAt: z.number(),
  machine: machineSchema.default(EMPTY_MACHINE),
});

const pendingRevocationSchema = z.object({
  apiUrl: z.string().min(1),
  token: z.string().startsWith('oc_app_'),
  since: z.number(),
});

const fileSchema = z.object({
  version: z.literal(1),
  accounts: z.array(signedInAccountSchema),
  pendingRevocations: z.array(pendingRevocationSchema),
});

export type SignedInAccount = z.infer<typeof signedInAccountSchema>;
export type PendingRevocation = z.infer<typeof pendingRevocationSchema>;
export type AccountFile = z.infer<typeof fileSchema>;

const EMPTY: AccountFile = { version: 1, accounts: [], pendingRevocations: [] };

const AVATAR_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);
export const AVATAR_MAX_BYTES = 2 * 1024 * 1024;

const hasCode = (error: unknown): error is { code: unknown } => typeof error === 'object' && error !== null && 'code' in error;

export const isAvatarContentType = (value: string) => AVATAR_TYPES.has(value);

export const createAccountStore = ({ dataDir, now = Date.now }: { dataDir: string; now?: () => number }) => {
  const filePath = path.join(dataDir, 'openchamber-account.json');
  const avatarDir = path.join(dataDir, 'openchamber-account-avatars');

  const avatarPath = (entry: Pick<SignedInAccount, 'apiUrl' | 'accountId'>) =>
    path.join(avatarDir, crypto.createHash('sha256').update(`${entry.apiUrl}\n${entry.accountId}`).digest('hex').slice(0, 32));

  const readFile = () => {
    let text: string;
    try {
      text = fs.readFileSync(filePath, 'utf8');
    } catch (error) {
      if (hasCode(error) && error.code === 'ENOENT') return { file: EMPTY, unreadable: false };
      throw error;
    }
    try {
      const parsed = fileSchema.safeParse(JSON.parse(text));
      return parsed.success ? { file: parsed.data, unreadable: false } : { file: EMPTY, unreadable: true };
    } catch {
      return { file: EMPTY, unreadable: true };
    }
  };

  const write = (file: AccountFile) => {
    fs.mkdirSync(dataDir, { recursive: true });
    const { unreadable } = readFile();
    if (unreadable) fs.renameSync(filePath, `${filePath}.unreadable-${now()}`);
    try {
      fs.writeFileSync(filePath, '', { mode: 0o600, flag: 'wx' });
    } catch (error) {
      if (!hasCode(error) || error.code !== 'EEXIST') throw error;
    }
    writeFileAtomic(filePath, `${JSON.stringify(file, null, 2)}\n`);
    if (process.platform !== 'win32') fs.chmodSync(filePath, 0o600);
  };

  return {
    filePath,
    read: () => readFile().file,
    update(change: (file: AccountFile) => AccountFile) {
      const next = change(readFile().file);
      write(next);
      return next;
    },
    readAvatar(entry: SignedInAccount): { bytes: Buffer; contentType: string } | null {
      if (!entry.avatar || !isAvatarContentType(entry.avatar.contentType)) return null;
      try {
        return { bytes: fs.readFileSync(avatarPath(entry)), contentType: entry.avatar.contentType };
      } catch {
        return null;
      }
    },
    writeAvatar(entry: Pick<SignedInAccount, 'apiUrl' | 'accountId'>, bytes: Uint8Array) {
      fs.mkdirSync(avatarDir, { recursive: true });
      fs.writeFileSync(avatarPath(entry), bytes, { mode: 0o600 });
    },
    removeAvatar(entry: Pick<SignedInAccount, 'apiUrl' | 'accountId'>) {
      fs.rmSync(avatarPath(entry), { force: true });
    },
  };
};

export type AccountStore = ReturnType<typeof createAccountStore>;
