import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

const STATE_VERSION = 1;
const MAX_SEEN_EVENTS = 1000;
const APPROVAL_RETENTION_MS = 24 * 60 * 60 * 1000;

const isRecord = (value: unknown): value is Record<string, unknown> => (
  Boolean(value) && typeof value === 'object' && !Array.isArray(value)
);

const errorCode = (error: unknown): string => (
  isRecord(error) && typeof error.code === 'string' ? error.code : ''
);

const isTransientWindowsReplaceError = (error: unknown): boolean => {
  if (process.platform !== 'win32') return false;
  const code = errorCode(error);
  return code === 'EPERM' || code === 'EACCES' || code === 'EBUSY';
};

const sleepSync = (ms: number): void => {
  try {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
  } catch {
    // best-effort
  }
};

const replaceFileSync = (tmp: string, target: string): void => {
  const maxAttempts = process.platform === 'win32' ? 6 : 1;
  let lastError: unknown = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      fs.renameSync(tmp, target);
      return;
    } catch (error) {
      lastError = error;
      if (!isTransientWindowsReplaceError(error) || attempt === maxAttempts) break;
      sleepSync(25 * attempt);
    }
  }
  if (!isTransientWindowsReplaceError(lastError)) throw lastError;
  fs.copyFileSync(tmp, target);
  try {
    fs.chmodSync(target, 0o600);
  } catch {
    // best-effort
  }
  fs.rmSync(tmp, { force: true });
};

const asRecord = (value: unknown): Record<string, unknown> => (isRecord(value) ? value : {});
const asList = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

const asStringRecord = (value: unknown): Record<string, string> => {
  const result: Record<string, string> = {};
  for (const [key, entry] of Object.entries(asRecord(value))) {
    if (typeof entry === 'string') result[key] = entry;
  }
  return result;
};

const asNumberRecord = (value: unknown): Record<string, number> => {
  const result: Record<string, number> = {};
  for (const [key, entry] of Object.entries(asRecord(value))) {
    if (typeof entry === 'number' && Number.isFinite(entry)) result[key] = entry;
  }
  return result;
};

export interface DdSnapshotSession {
  index?: number;
  sessionId?: string;
  name?: string;
  workspace?: string;
  updatedAtMs?: number;
  [key: string]: unknown;
}

export interface DdSnapshot {
  updatedAt?: number;
  sessions?: DdSnapshotSession[];
  [key: string]: unknown;
}

export interface DdApprovalRecord {
  approvalId?: string;
  sessionId?: string;
  requestId?: string;
  directory?: string;
  eventDriven?: boolean;
  permission?: string;
  patterns?: string[];
  openId?: string;
  chatId?: string;
  status?: string;
  createdAt?: number;
  expiresAt?: number;
  announcedAt?: number;
  decidedAt?: number;
  resolvedAt?: number;
  [key: string]: unknown;
}

export interface DdActiveRun {
  startedAt?: number;
  [key: string]: unknown;
}

export interface DdState {
  version: number;
  enabled: boolean;
  allowedOpenIds: string[];
  allowedChatIds: string[];
  defaultSessions: Record<string, string>;
  listSnapshots: Record<string, DdSnapshot>;
  agentOverrides: Record<string, string>;
  seenEvents: Record<string, number>;
  activeRuns: Record<string, DdActiveRun>;
  permissions: Record<string, DdApprovalRecord>;
  cardActionsEnabled: boolean;
  autoAcceptPermissions: boolean;
  updatedAt: number;
}

const asSnapshotRecord = (value: unknown): Record<string, DdSnapshot> => {
  const result: Record<string, DdSnapshot> = {};
  for (const [key, entry] of Object.entries(asRecord(value))) {
    if (isRecord(entry)) result[key] = entry;
  }
  return result;
};

const asRunRecord = (value: unknown): Record<string, DdActiveRun> => {
  const result: Record<string, DdActiveRun> = {};
  for (const [key, entry] of Object.entries(asRecord(value))) {
    if (isRecord(entry)) result[key] = entry;
  }
  return result;
};

// Desktop (event-driven) approvals have no poller to expire them, so drop
// records well past their TTL instead of accumulating them forever.
const prunePermissions = (value: unknown): Record<string, DdApprovalRecord> => {
  const now = Date.now();
  const result: Record<string, DdApprovalRecord> = {};
  for (const [key, record] of Object.entries(asRecord(value))) {
    if (!isRecord(record)) continue;
    const expiresAt = Number(record.expiresAt);
    if (!Number.isFinite(expiresAt) || expiresAt > now - APPROVAL_RETENTION_MS) {
      result[key] = record;
    }
  }
  return result;
};

const emptyState = (): DdState => ({
  version: STATE_VERSION,
  enabled: true,
  allowedOpenIds: [],
  allowedChatIds: [],
  defaultSessions: {},
  listSnapshots: {},
  agentOverrides: {},
  seenEvents: {},
  activeRuns: {},
  permissions: {},
  cardActionsEnabled: true,
  autoAcceptPermissions: false,
  updatedAt: 0,
});

const normalizeState = (raw: unknown): DdState => {
  const base = emptyState();
  if (!isRecord(raw)) return base;
  return {
    version: STATE_VERSION,
    enabled: raw.enabled !== false,
    allowedOpenIds: asList(raw.allowedOpenIds)
      .filter((item): item is string => typeof item === 'string' && Boolean(item.trim()))
      .map((item) => item.trim()),
    allowedChatIds: asList(raw.allowedChatIds)
      .filter((item): item is string => typeof item === 'string' && Boolean(item.trim()))
      .map((item) => item.trim()),
    defaultSessions: asStringRecord(raw.defaultSessions),
    listSnapshots: asSnapshotRecord(raw.listSnapshots),
    agentOverrides: asStringRecord(raw.agentOverrides),
    seenEvents: asNumberRecord(raw.seenEvents),
    activeRuns: asRunRecord(raw.activeRuns),
    permissions: prunePermissions(raw.permissions),
    cardActionsEnabled: raw.cardActionsEnabled !== false,
    autoAcceptPermissions: raw.autoAcceptPermissions === true,
    updatedAt: typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt) ? raw.updatedAt : 0,
  };
};

const resolveDefaultPath = (): string => {
  const dataDir = process.env.OPENCHAMBER_DATA_DIR
    ? path.resolve(process.env.OPENCHAMBER_DATA_DIR)
    : path.join(os.homedir(), '.config', 'openchamber');
  return path.join(dataDir, 'dd-bridge.json');
};

const scopeKey = (openId = '', chatId = ''): string => `${openId || 'local'}|${chatId || 'default'}`;
const modelKey = (openId = '', chatId = '', sessionId = ''): string => `${scopeKey(openId, chatId)}|${sessionId}`;

export interface CreateDdStoreOptions {
  filePath?: string;
}

type DdStateMutator = (state: DdState) => DdState;

export const createDdStore = ({ filePath }: CreateDdStoreOptions = {}) => {
  const getPath = (): string => filePath || resolveDefaultPath();

  const read = (): DdState => {
    try {
      const parsed: unknown = JSON.parse(fs.readFileSync(getPath(), 'utf8'));
      return normalizeState(parsed);
    } catch {
      return emptyState();
    }
  };

  const write = (state: DdState): DdState => {
    const target = getPath();
    const normalized = normalizeState({ ...state, updatedAt: Date.now() });
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const tmp = `${target}.tmp-${process.pid}-${Date.now()}`;
    fs.writeFileSync(tmp, `${JSON.stringify(normalized, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
    try {
      fs.chmodSync(tmp, 0o600);
    } catch {
      // best-effort
    }
    replaceFileSync(tmp, target);
    return normalized;
  };

  const update = (mutator: DdStateMutator | Partial<DdState>): DdState => {
    const current = read();
    const next = typeof mutator === 'function' ? mutator(current) : { ...current, ...mutator };
    return write(next);
  };

  const defaults = {
    getDefault(openId: string, chatId: string): string {
      return read().defaultSessions[scopeKey(openId, chatId)] || '';
    },
    setDefault(openId: string, chatId: string, sessionId: string): void {
      update((state) => {
        state.defaultSessions[scopeKey(openId, chatId)] = sessionId;
        return state;
      });
    },
    clearDefault(openId: string, chatId: string): void {
      update((state) => {
        delete state.defaultSessions[scopeKey(openId, chatId)];
        return state;
      });
    },
  };

  const snapshots = {
    get(openId: string, chatId: string): DdSnapshot | null {
      return read().listSnapshots[scopeKey(openId, chatId)] || null;
    },
    set(openId: string, chatId: string, snapshot: DdSnapshot): void {
      update((state) => {
        state.listSnapshots[scopeKey(openId, chatId)] = snapshot;
        return state;
      });
    },
    resolveIndex(openId: string, chatId: string, index: number): DdSnapshotSession | null {
      const snapshot = snapshots.get(openId, chatId);
      const items = Array.isArray(snapshot?.sessions) ? snapshot.sessions : [];
      return items.find((item) => Number(item?.index) === Number(index)) || null;
    },
  };

  const agents = {
    get(openId: string, chatId: string, sessionId: string): string {
      return read().agentOverrides[modelKey(openId, chatId, sessionId)] || '';
    },
    set(openId: string, chatId: string, sessionId: string, agent: string): void {
      update((state) => {
        if (agent) state.agentOverrides[modelKey(openId, chatId, sessionId)] = agent;
        else delete state.agentOverrides[modelKey(openId, chatId, sessionId)];
        return state;
      });
    },
    clear(openId: string, chatId: string, sessionId: string): void {
      update((state) => {
        delete state.agentOverrides[modelKey(openId, chatId, sessionId)];
        return state;
      });
    },
  };

  const isAllowed = (openId: string, chatId: string): { allowed: boolean; hasAllowlist: boolean } => {
    const state = read();
    const openAllowed = state.allowedOpenIds.length === 0 || state.allowedOpenIds.includes(openId);
    const chatAllowed = state.allowedChatIds.length === 0 || state.allowedChatIds.includes(chatId);
    return { allowed: openAllowed && chatAllowed, hasAllowlist: state.allowedOpenIds.length > 0 || state.allowedChatIds.length > 0 };
  };

  // Returns true for a first-seen event id (should be processed), false for a replay.
  const markSeen = (eventId: unknown): boolean => {
    if (typeof eventId !== 'string' || !eventId) return true;
    let firstSeen = false;
    update((state) => {
      if (Object.prototype.hasOwnProperty.call(state.seenEvents, eventId)) {
        return state;
      }
      firstSeen = true;
      state.seenEvents[eventId] = Date.now();
      const entries = Object.entries(state.seenEvents).sort((a, b) => b[1] - a[1]).slice(0, MAX_SEEN_EVENTS);
      state.seenEvents = Object.fromEntries(entries);
      return state;
    });
    return firstSeen;
  };

  const runs = {
    setActiveRun(sessionId: string, info: Record<string, unknown> = {}): void {
      if (!sessionId) return;
      update((state) => {
        state.activeRuns[sessionId] = { startedAt: Date.now(), ...info };
        return state;
      });
    },
    clearActiveRun(sessionId: string): void {
      if (!sessionId) return;
      update((state) => {
        delete state.activeRuns[sessionId];
        return state;
      });
    },
    isActiveRun(sessionId: string): boolean {
      return Boolean(sessionId && read().activeRuns[sessionId]);
    },
  };

  return {
    getPath,
    read,
    write,
    update,
    ...defaults,
    snapshots,
    agents,
    runs,
    isAllowed,
    markSeen,
  };
};

export type DdStore = ReturnType<typeof createDdStore>;

export { scopeKey, modelKey };
