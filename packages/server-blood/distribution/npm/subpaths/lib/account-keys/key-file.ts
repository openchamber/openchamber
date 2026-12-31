import fs from 'node:fs/promises';
import path from 'node:path';

import {
  ecPrivateJwkSchema,
  jsonValueSchema,
  exportEcPrivateJwk,
  exportRawPublicKey,
  generateEcdhPair,
  generateEcdsaPair,
  softwareDeviceKeysFromJwk,
  toBase64Url,
  type DeviceKeys,
  KeysUnreadableError,
  type AccountKeyState,
  type AccountKeyStore,
} from '@openchamber/account-core';
import { z } from 'zod';


class DamagedKeyFileError extends KeysUnreadableError {
  constructor(cause: Error) {
    super('The key file is damaged', { cause });
    this.name = 'DamagedKeyFileError';
  }
}

export const KEY_FILE_NAME = 'account-keys.json';

const pinSchema = z.object({ seq: z.number().int().min(1), digest: z.string() });
const keyPairSchema = z.object({ privateJwk: ecPrivateJwkSchema, publicKey: z.string() });
const keyspaceSchema = z.object({ incarnation: z.string(), generation: z.number().int().min(1), selfWrap: z.string(), pin: pinSchema });
const pendingSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.enum(['setup', 'restore', 'rotate']),
    keyspace: z.string(),
    incarnation: z.string(),
    generation: z.number().int().min(1),
    head: pinSchema,
    selfWrap: z.string(),
  }),
  z.object({ type: z.literal('enrol'), keyspace: z.string(), enrolmentId: z.string(), codeKey: z.string(), code: z.string(), expiresAt: z.number(), secret: z.string().optional(),
    challenge: z.object({ nonce: z.string(), deviceId: z.string(), approverSignPub: z.string() }).optional(), matchConfirmed: z.boolean().optional() }),
]);
const accountSchema = z.object({
  deviceId: z.string(),
  encKey: keyPairSchema.nullable(),
  signKey: keyPairSchema.nullable(),
  keyspaces: z.record(z.string(), keyspaceSchema),
  pending: pendingSchema.nullable(),
});
const fileSchema = z.object({ version: z.literal(1), accounts: z.record(z.string(), z.union([accountSchema, jsonValueSchema])) });

type KeyFileData = z.infer<typeof fileSchema>;
type AccountEntry = z.infer<typeof accountSchema>;

const hasCode = (error: unknown): error is { code: string } =>
  typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string';

const fsyncPath = async (target: string, flags: string) => {
  const handle = await fs.open(target, flags);
  try {
    await handle.sync();
  } catch (error) {
    if (!(process.platform === 'win32' && hasCode(error) && (error.code === 'EPERM' || error.code === 'EISDIR'))) throw error;
  } finally {
    await handle.close();
  }
};

export const createKeyFile = (dataDir: string, now: () => number = Date.now) => {
  const filePath: string = path.join(dataDir, KEY_FILE_NAME);
  let queue: Promise<unknown> = Promise.resolve();

  const serialize = <T>(task: () => Promise<T>): Promise<T> => {
    const run = queue.then(task, task);
    queue = run.catch(() => undefined);
    return run;
  };

  const readFile = async (): Promise<KeyFileData> => {
    let text: string;
    try {
      text = await fs.readFile(filePath, 'utf8');
    } catch (error) {
      if (hasCode(error) && error.code === 'ENOENT') return { version: 1, accounts: {} };
      throw new KeysUnreadableError(`The key file cannot be read: ${error instanceof Error ? error.message : String(error)}`);
    }
    try {
      return fileSchema.parse(JSON.parse(text));
    } catch (error) {
      throw new DamagedKeyFileError(error instanceof Error ? error : new Error(String(error)));
    }
  };

  const writeFile = async (file: KeyFileData) => {
    await fs.mkdir(dataDir, { recursive: true, mode: 0o700 });
    const temp = `${filePath}.${process.pid}.${now()}.tmp`;
    const handle = await fs.open(temp, 'w', 0o600);
    try {
      await handle.writeFile(`${JSON.stringify(file, null, 2)}\n`);
      await handle.sync();
    } finally {
      await handle.close();
    }
    if (process.platform !== 'win32') await fs.chmod(temp, 0o600);
    await fs.rename(temp, filePath);
    await fsyncPath(dataDir, 'r');
  };

  const update = (change: (file: KeyFileData) => KeyFileData | Promise<KeyFileData>) => serialize(async () => {
    const next = await change(await readFile());
    await writeFile(next);
    return next;
  });

  const removeAccount = (accountId: string, deviceId: string) => serialize(async () => {
    let current: KeyFileData;
    try {
      current = await readFile();
    } catch (error) {
      if (!(error instanceof DamagedKeyFileError)) throw error;
      await fs.rename(filePath, `${filePath}.unreadable-${now()}`).catch((renameError) => {
        if (!(hasCode(renameError) && renameError.code === 'ENOENT')) throw renameError;
      });
      return;
    }
    const stored = accountSchema.safeParse(current.accounts[accountId]);
    if (stored.success && stored.data.deviceId !== deviceId) return;
    const { [accountId]: _removed, ...accounts } = current.accounts;
    await writeFile({ ...current, accounts });
  });

  const forAccount = (accountId: string, deviceId: string): AccountKeyStore => {
    const entryOf = (file: KeyFileData): AccountEntry | null => {
      const raw = file.accounts[accountId];
      if (raw === undefined) return null;
      const entry = accountSchema.safeParse(raw);
      if (!entry.success) throw new KeysUnreadableError('This account\'s keys in the key file are damaged');
      return entry.data.deviceId === deviceId ? entry.data : null;
    };

    const keysFrom = async (entry: AccountEntry): Promise<DeviceKeys | null> => {
      if (!entry.encKey || !entry.signKey) return null;
      try {
        const keys = await softwareDeviceKeysFromJwk(entry.encKey.privateJwk, entry.signKey.privateJwk);
        if (toBase64Url(keys.encPublicKey) !== entry.encKey.publicKey || toBase64Url(keys.signPublicKey) !== entry.signKey.publicKey) {
          throw new Error('Public keys do not match the private keys');
        }
        return keys;
      } catch (error) {
        throw new KeysUnreadableError('The device keys in the key file are damaged', { cause: error });
      }
    };

    return {
      async deviceKeys(create) {
        const existing = entryOf(await serialize(readFile));
        if (existing?.encKey && existing.signKey) return keysFrom(existing);
        if (!create) return null;
        const encryption = await generateEcdhPair(true);
        const signing = await generateEcdsaPair(true);
        const encKey = { privateJwk: await exportEcPrivateJwk(encryption.privateKey), publicKey: toBase64Url(await exportRawPublicKey(encryption.publicKey)) };
        const signKey = { privateJwk: await exportEcPrivateJwk(signing.privateKey), publicKey: toBase64Url(await exportRawPublicKey(signing.publicKey)) };
        const file = await update((current) => {
          const entry = entryOf(current);
          if (entry?.encKey && entry.signKey) return current;
          return {
            ...current,
            accounts: { ...current.accounts, [accountId]: { deviceId, keyspaces: {}, pending: null, ...entry, encKey, signKey } },
          };
        });
        const entry = entryOf(file);
        if (!entry) throw new KeysUnreadableError('The key file lost the new device keys');
        return keysFrom(entry);
      },
      async read(): Promise<AccountKeyState | null> {
        const entry = entryOf(await serialize(readFile));
        return entry ? { deviceId: entry.deviceId, keyspaces: entry.keyspaces, pending: entry.pending } : null;
      },
      async write(state) {
        await update((current) => {
          const entry = entryOf(current);
          return {
            ...current,
            accounts: {
              ...current.accounts,
              [accountId]: { encKey: entry?.encKey ?? null, signKey: entry?.signKey ?? null, deviceId, keyspaces: state.keyspaces, pending: state.pending },
            },
          };
        });
      },
      remove: () => removeAccount(accountId, deviceId),
    };
  };

  return { filePath, forAccount, removeAccount };
};

export type KeyFileStore = ReturnType<typeof createKeyFile>;
