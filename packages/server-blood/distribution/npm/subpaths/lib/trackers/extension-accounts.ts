import fs from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { dirname, join } from 'node:path';
import { TRACKER_PROVIDER_HEALTH_REASON_MAX } from '@openchamber/sdk';
import { z } from 'zod';
import { binding } from '../../native.js';
import { isMissingFileError } from '../shared/file-errors.js';
import { routeError } from './route-error.js';
import type * as API from '../../../contracts/lib/trackers/extension-accounts.js';
export type { StoredTracker, StoredTrackerAccount, TrackerCredential } from '../../../contracts/lib/trackers/extension-accounts.js';

type Accounts = ReturnType<typeof API.createTrackerAccounts>;
type View = Awaited<ReturnType<Accounts['publicView']>>;
type Health = Awaited<ReturnType<Accounts['setHealth']>>;
type SessionRecord = NonNullable<Awaited<ReturnType<Accounts['sessionRecord']>>>;

export const TRACKER_SESSION_RECORDS_MAX = 500;
export const TRACKER_ACCOUNTS_MAX = 32;
const keyMax = 2305;
export const trackerAccountsPersistPath = (dataDir: string) => join(dataDir, 'tracker-accounts.json');
export const trackerAccountsHealthPersistPath = (dataDir: string) => join(dataDir, 'tracker-account-health.json');
export const trackerAccountsSnapshotPath = (persistPath: string) => `${persistPath}.v1.json`;
const joinKey = binding<typeof API.trackerAccountKey>('trackers.key');
export const trackerAccountKey: typeof API.trackerAccountKey = (instance, id) => joinKey(instance, id);
export const trackerAccountKeySite: typeof API.trackerAccountKeySite = key => key.includes('\0') ? key.slice(0, key.indexOf('\0')) : null;

const text = (max: number) => z.string().min(1).max(max);
const login = text(256).nullable();
const time = z.number().int().nonnegative();
const target = z.object({ authorizeUrl: text(2048), tokenUrl: text(2048) }).strict();
const credential = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('token'), token: text(4096), login }).strict(),
  z.object({ kind: z.literal('oauth'), accessToken: text(8192), refreshToken: text(8192).nullable(),
    expiresAt: z.number().int().positive().nullable(), target }).strict(),
]);
const profile = { name: text(256).optional(), avatarUrl: z.string().max(2048).optional() };
const standing = { revision: z.string().uuid(), connectedAt: time, status: z.enum(['valid', 'invalid']),
  invalidReason: text(256).optional(), credential };
const client = z.object({ id: text(512), secret: text(4096).optional(), target }).strict();
const saved = {
  mapping: z.object({ defaultProjectPath: text(4096).nullable(), containerProjectPaths: z.record(text(256), text(4096)) }).strict().optional(),
  preferences: z.object({ sessionComments: z.boolean() }).strict().optional(),
  sessions: z.record(text(256), z.object({ identifier: text(128), instance: text(2048).optional(), sessionOrigin: text(2048).nullable(),
    started: z.boolean(), completed: z.boolean(), failure: z.boolean() }).strict()).optional(),
};
const byTracker = <T extends z.ZodType>(value: T) => z.record(z.string().min(1).max(64), value);
export const trackerAccountsStoreSchema: typeof API.trackerAccountsStoreSchema = z.object({ version: z.literal(2), trackers: byTracker(z.object({
  client: client.extend({ instance: text(2048) }).strict().optional(),
  accounts: z.array(z.object({ key: text(keyMax), providerId: text(256), login, instance: text(2048), ...profile, ...standing }).strict()).max(TRACKER_ACCOUNTS_MAX),
  activeAccountId: text(keyMax).nullable(), pinnedInstance: text(2048).optional(), ...saved,
}).strict()) }).strict();
const legacySchema = z.object({ version: z.literal(1), trackers: byTracker(z.object({
  instance: text(2048).nullable(), client: client.optional(),
  accounts: z.array(z.object({ id: text(256), login, ...profile, ...standing }).strict()).max(TRACKER_ACCOUNTS_MAX),
  activeAccountId: text(256).nullable(), ...saved,
}).strict()) }).strict();
const healthSchema = z.object({ version: z.literal(1), trackers: byTracker(z.record(text(keyMax), z.object({
  state: z.literal('needs-attention'), reason: text(TRACKER_PROVIDER_HEALTH_REASON_MAX), checkedAt: time,
}).strict())) }).strict();

type Store = z.infer<typeof trackerAccountsStoreSchema>;
type Tracker = Store['trackers'][string];
type HealthStore = z.infer<typeof healthSchema>;
type Reports = HealthStore['trackers'][string] | undefined;
type AccountChange = { accountId: string; keepServer?: boolean; reason?: string; revision?: string | undefined; credential?: API.TrackerCredential };
type Change = Parameters<Accounts['connect']>[1] | Parameters<Accounts['setClient']>[1] | Parameters<Accounts['setMapping']>[1]
  | Parameters<Accounts['setPreferences']>[1] | AccountChange | { instance: string } | { sessionId: string; record: SessionRecord };
type Tools = { id: () => string; now: () => number; refuse: typeof routeError; accountsMax: number; sessionsMax: number };
const view = binding<(tracker: Tracker | undefined, health: Reports) => View>('trackers.view');
const withHealth = binding<(tracker: Tracker | undefined, health: Reports) => Tracker | null>('trackers.withHealth');
const upgrade = binding<(legacy: z.infer<typeof legacySchema>) => Store | null>('trackers.upgrade');
const edit = binding<<T>(store: Store, action: string, provider: string, input: Change, tools: Tools) =>
  { wrote: boolean; value: T; settled?: string }>('trackers.edit');
const settle = binding<(health: HealthStore, provider: string, id: string) => boolean>('trackers.settle');
const report = binding<(health: HealthStore, provider: string, id: string, input: Parameters<Accounts['setHealth']>[2], now: () => number) => Health>('trackers.health');
const sameTarget = binding<(a: Parameters<Accounts['readClient']>[1], b: Parameters<Accounts['readClient']>[1]) => boolean>('trackers.sameTarget');
const corrupt = (file: string, cause: unknown) => Object.assign(new Error(`Tracker accounts could not be read: ${file}`),
  { code: 'INVALID_TRACKER_ACCOUNTS_STORE', cause });

export const createTrackerAccounts: typeof API.createTrackerAccounts = ({ persistPath, now = Date.now, fsImpl = fs }) => {
  const healthPath = trackerAccountsHealthPersistPath(dirname(persistPath));
  const snapshotPath = trackerAccountsSnapshotPath(persistPath);
  const connections = new Map<string, symbol>();
  const tools: Tools = { id: randomUUID, now, refuse: routeError, accountsMax: TRACKER_ACCOUNTS_MAX, sessionsMax: TRACKER_SESSION_RECORDS_MAX };
  let queue: Promise<unknown> = Promise.resolve();
  let writes = 0;
  function serialize<T>(task: () => Promise<T>) {
    const next = queue.catch(() => undefined).then(task);
    queue = next;
    return next;
  }
  async function write(file: string, content: string) {
    writes += 1;
    const temporary = `${file}.tmp-${process.pid}-${now()}-${writes}`;
    try {
      await fsImpl.writeFile(temporary, content, { encoding: 'utf8', mode: 0o600 });
      await fsImpl.chmod(temporary, 0o600);
      await fsImpl.rename(temporary, file);
    } catch (error) {
      await fsImpl.rm(temporary, { force: true }).catch(() => {});
      throw error;
    }
    await fsImpl.chmod(file, 0o600);
  }
  async function readStore(): Promise<{ store: Store; legacy: string | null }> {
    let raw;
    let value;
    try {
      raw = await fsImpl.readFile(persistPath, 'utf8');
      if (!raw.trim()) return { store: { version: 2, trackers: {} }, legacy: null };
      value = JSON.parse(raw);
    } catch (error) {
      if (raw === undefined && isMissingFileError(error)) return { store: { version: 2, trackers: {} }, legacy: null };
      throw corrupt(persistPath, error);
    }
    const parsed = trackerAccountsStoreSchema.safeParse(value);
    if (parsed.success) return { store: parsed.data, legacy: null };
    const legacy = legacySchema.safeParse(value);
    const store = legacy.success ? upgrade(legacy.data) : null;
    if (!store) throw corrupt(persistPath, parsed.error);
    return { store, legacy: raw };
  }
  async function readHealth(strict = false): Promise<HealthStore> {
    let raw;
    try {
      raw = await fsImpl.readFile(healthPath, 'utf8');
      if (raw.trim()) return healthSchema.parse(JSON.parse(raw));
    } catch (error) {
      if (strict && !(raw === undefined && isMissingFileError(error))) throw corrupt(healthPath, error);
    }
    return { version: 1, trackers: {} };
  }
  async function writeStore(store: Store, legacy: string | null) {
    const parsed = trackerAccountsStoreSchema.safeParse(store);
    if (!parsed.success) throw new Error('Invalid tracker accounts store');
    await fsImpl.mkdir(dirname(persistPath), { recursive: true });
    if (legacy !== null) await write(snapshotPath, legacy);
    await write(persistPath, `${JSON.stringify(parsed.data, null, 2)}\n`);
  }
  async function writeHealth(health: HealthStore) {
    const parsed = healthSchema.safeParse(health);
    if (!parsed.success) throw new Error('Invalid tracker account health store');
    await fsImpl.mkdir(dirname(healthPath), { recursive: true });
    await write(healthPath, `${JSON.stringify(parsed.data, null, 2)}\n`);
  }
  async function scrubSnapshot(provider: string) {
    let raw;
    try { raw = await fsImpl.readFile(snapshotPath, 'utf8'); }
    catch (error) {
      if (isMissingFileError(error)) return;
      throw error;
    }
    let legacy;
    try { legacy = legacySchema.safeParse(JSON.parse(raw)).data; } catch { legacy = undefined; }
    if (!legacy) return fsImpl.rm(snapshotPath, { force: true });
    if (!Object.hasOwn(legacy.trackers, provider)) return;
    delete legacy.trackers[provider];
    await write(snapshotPath, `${JSON.stringify(legacy, null, 2)}\n`);
  }
  const change = <T>(action: string, provider: string, input: Change, before = () => true) => serialize(async () => {
    const { store, legacy } = await readStore();
    if (!before()) return null;
    const { wrote, value, settled } = edit<T>(store, action, provider, input, tools);
    const health = settled === undefined ? null : await readHealth(true);
    const cleared = health && settled !== undefined && settle(health, provider, settled);
    if (wrote) await writeStore(store, legacy);
    if (health && cleared) await writeHealth(health);
    return { value, reports: health?.trackers[provider] };
  });
  const update = async <T>(action: string, provider: string, input: Change) => {
    const outcome = await change<T>(action, provider, input);
    if (!outcome) throw new Error('Tracker account change was skipped');
    return outcome.value;
  };
  const tracker = async (provider: string) => (await readStore()).store.trackers[provider];
  const both = () => Promise.all([readStore(), readHealth()]);
  return Object.freeze<Accounts>({
    beginConnect(provider) {
      const connection: symbol = Symbol('connect');
      connections.set(provider, connection);
      return connection;
    },
    cancelConnect: (provider, expected) => (expected === undefined || connections.get(provider) === expected) && connections.delete(provider),
    async read(provider) {
      const [{ store }, health] = await both();
      return withHealth(store.trackers[provider], health.trackers[provider]);
    },
    async publicView(provider) {
      const [{ store }, health] = await both();
      return view(store.trackers[provider], health.trackers[provider]);
    },
    async list() {
      const [{ store }, health] = await both();
      return Object.fromEntries(Object.entries(store.trackers).map(([id, item]) => [id, view(item, health.trackers[id])]));
    },
    async connect(provider, input, expected) {
      const outcome = await change<Tracker>('connect', provider, input, () => {
        if (expected !== undefined && connections.get(provider) !== expected) return false;
        connections.delete(provider);
        return true;
      });
      return outcome && view(outcome.value, outcome.reports);
    },
    setClient: async (provider, input) => view(await update<Tracker>('client', provider, input), undefined),
    async readClient(provider, wanted) {
      const found = (await tracker(provider))?.client;
      return found && sameTarget(found.target, wanted) ? { id: found.id, secret: found.secret ?? '' } : null;
    },
    activate: (provider, accountId) => update('activate', provider, { accountId }),
    removeAccount(provider, accountId, { keepServer = false } = {}) {
      connections.delete(provider);
      return update('remove', provider, { accountId, keepServer });
    },
    pinServer: (provider, instance) => update('pin', provider, { instance }),
    markInvalid: (provider, accountId, reason, revision) => update('invalidate', provider, { accountId, reason, revision }),
    setHealth: (provider, accountId, input, revision) => serialize(async () => {
      const { store } = await readStore();
      const account = store.trackers[provider]?.accounts.find(row => row.key === accountId);
      if (!account || (revision !== undefined && account.revision !== revision)) return { accepted: false, changed: false, health: null };
      const health = await readHealth(true);
      const result = report(health, provider, accountId, input, now);
      if (result.changed) await writeHealth(health);
      return result;
    }),
    updateCredential: (provider, accountId, next, revision) => update('credential', provider, { accountId, credential: next, revision }),
    mapping: async provider => (await tracker(provider))?.mapping ?? { defaultProjectPath: null, containerProjectPaths: {} },
    setMapping: (provider, input) => update('mapping', provider, input),
    preferences: async provider => (await tracker(provider))?.preferences ?? { sessionComments: false },
    setPreferences: (provider, input) => update('preferences', provider, input),
    sessionRecord: async (provider, id) => (await tracker(provider))?.sessions?.[id] ?? null,
    writeSessionRecord: (provider, sessionId, record: SessionRecord) => update('session', provider, { sessionId, record }),
    remove(provider) {
      connections.delete(provider);
      return serialize(async () => {
        const { store, legacy } = await readStore();
        const present = !!store.trackers[provider];
        if (present) {
          delete store.trackers[provider];
          await writeStore(store, legacy);
        }
        const health = await readHealth(true);
        if (health.trackers[provider]) {
          delete health.trackers[provider];
          await writeHealth(health);
        }
        await scrubSnapshot(provider);
        return present;
      });
    },
  });
};
