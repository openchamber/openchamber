import fs from 'node:fs';
import path from 'node:path';

const RECEIVE_ID_TYPES = new Set(['chat_id', 'open_id']);

export type FeishuReceiveIdType = 'chat_id' | 'open_id';

export interface FeishuReceive {
  openId: string;
  chatId: string;
  receiveId: string;
  receiveIdType: FeishuReceiveIdType;
  chatType: string;
  name: string;
  discoveredAt: number;
}

export interface FeishuConfig {
  appId: string;
  appSecret: string;
  receive: FeishuReceive | null;
  notifyOnCompletion: boolean;
  notifyOnError: boolean;
  updatedAt: number;
}

export type FeishuConfigUpdate = Partial<FeishuConfig> | ((current: FeishuConfig) => FeishuConfig);

export interface FeishuStoreOptions {
  filePath: string;
}

export interface FeishuStore {
  getPath: () => string;
  read: () => FeishuConfig;
  write: (config: Partial<FeishuConfig>) => FeishuConfig;
  update: (mutator: FeishuConfigUpdate) => FeishuConfig;
  clear: () => FeishuConfig;
}

const asRecord = (value: unknown): Record<string, unknown> | null =>
  (value !== null && typeof value === 'object' ? value as Record<string, unknown> : null);

const normalizeString = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

const isTransientWindowsReplaceError = (error: unknown): boolean => {
  if (process.platform !== 'win32' || !error || typeof error !== 'object') {
    return false;
  }
  const code = (error as { code?: unknown }).code;
  return code === 'EPERM' || code === 'EACCES' || code === 'EBUSY';
};

const sleepSync = (ms: number): void => {
  try {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
  } catch {
    // Atomics.wait is unavailable on some runtimes; the retry still proceeds.
  }
};

// Windows rejects rename-over-existing-file transiently. Preserve the atomic
// rename everywhere it works, then fall back to a direct copy replacement so
// saving config / toggling reminders does not get wedged on Windows desktop.
const replaceFileSync = (tmp: string, target: string): void => {
  const maxAttempts = process.platform === 'win32' ? 6 : 1;
  let lastError: unknown = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      fs.renameSync(tmp, target);
      return;
    } catch (error) {
      lastError = error;
      if (!isTransientWindowsReplaceError(error) || attempt === maxAttempts) {
        break;
      }
      sleepSync(25 * attempt);
    }
  }

  if (!isTransientWindowsReplaceError(lastError)) {
    throw lastError;
  }

  fs.copyFileSync(tmp, target);
  try {
    fs.chmodSync(target, 0o600);
  } catch {
    // best-effort
  }
  fs.rmSync(tmp, { force: true });
};

const emptyFeishuConfig = (): FeishuConfig => ({
  appId: '',
  appSecret: '',
  receive: null,
  notifyOnCompletion: true,
  notifyOnError: true,
  updatedAt: 0,
});

const normalizeReceive = (raw: unknown): FeishuReceive | null => {
  const receive = asRecord(raw);
  if (!receive) return null;
  const openId = normalizeString(receive.openId ?? receive.open_id);
  const chatId = normalizeString(receive.chatId ?? receive.chat_id);
  const rawType = receive.receiveIdType ?? receive.receive_id_type;
  const receiveIdType: FeishuReceiveIdType = isFeishuReceiveIdType(rawType)
    ? rawType
    : (chatId ? 'chat_id' : 'open_id');
  const receiveId = receiveIdType === 'chat_id' ? chatId : openId;
  if (!receiveId) return null;
  const chatType = normalizeString(receive.chatType ?? receive.chat_type);
  const name = normalizeString(receive.name);
  const discoveredAt = Number.isFinite(receive.discoveredAt) ? Number(receive.discoveredAt) : 0;
  return {
    openId,
    chatId,
    receiveId,
    receiveIdType,
    chatType,
    name,
    discoveredAt,
  };
};

export const normalizeFeishuConfig = (raw: unknown): FeishuConfig => {
  const base = emptyFeishuConfig();
  const config = asRecord(raw);
  if (!config) return base;
  return {
    appId: normalizeString(config.appId ?? config.app_id),
    appSecret: typeof config.appSecret === 'string'
      ? config.appSecret
      : (typeof config.app_secret === 'string' ? config.app_secret : ''),
    receive: normalizeReceive(config.receive),
    notifyOnCompletion: config.notifyOnCompletion !== false,
    notifyOnError: config.notifyOnError !== false,
    updatedAt: Number.isFinite(config.updatedAt) ? Number(config.updatedAt) : 0,
  };
};

export const createFeishuStore = ({ filePath }: FeishuStoreOptions): FeishuStore => {
  const getPath = () => filePath;

  const read = (): FeishuConfig => {
    const target = getPath();
    try {
      const content = fs.readFileSync(target, 'utf8');
      return normalizeFeishuConfig(JSON.parse(content));
    } catch {
      return emptyFeishuConfig();
    }
  };

  const write = (config: Partial<FeishuConfig>): FeishuConfig => {
    const target = getPath();
    const normalized = normalizeFeishuConfig({ ...config, updatedAt: Date.now() });
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const tmp = `${target}.tmp-${process.pid}-${Date.now()}`;
    fs.writeFileSync(tmp, `${JSON.stringify(normalized, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
    try {
      fs.chmodSync(tmp, 0o600);
    } catch {
      // chmod is best-effort (e.g. on filesystems without POSIX permissions)
    }
    replaceFileSync(tmp, target);
    return normalized;
  };

  const update = (mutator: FeishuConfigUpdate): FeishuConfig => {
    const current = read();
    const next = typeof mutator === 'function' ? mutator(current) : { ...current, ...mutator };
    return write(next);
  };

  const clear = (): FeishuConfig => write(emptyFeishuConfig());

  return { getPath, read, write, update, clear };
};

export const isFeishuReceiveIdType = (value: unknown): value is FeishuReceiveIdType =>
  typeof value === 'string' && RECEIVE_ID_TYPES.has(value);
