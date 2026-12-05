import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

import { z } from 'zod';

import { TrackerRouteError } from './route-error.js';
import type { TrackerOAuthTarget } from './extension-oauth.js';


export const trackerAccountsPersistPath = (dataDir: string) => path.join(dataDir, 'tracker-accounts.json');
export const trackerAccountsSnapshotPath = (persistPath: string) => `${persistPath}.v1.json`;

export const TRACKER_SESSION_RECORDS_MAX = 500;
export const TRACKER_ACCOUNTS_MAX = 32;
const ACCOUNT_KEY_MAX = 2_305;

const text = (max: number) => z.string().min(1).max(max);

export const trackerAccountKey = (instance: string, providerId: string): string => `${instance}\u0000${providerId}`;

const oauthTargetSchema = z.object({ authorizeUrl: text(2_048), tokenUrl: text(2_048) }).strict();

const credentialSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('token'), token: text(4_096), login: text(256).nullable() }).strict(),
  z.object({
    kind: z.literal('oauth'),
    accessToken: text(8_192),
    refreshToken: text(8_192).nullable(),
    expiresAt: z.number().int().positive().nullable(),
    target: oauthTargetSchema,
  }).strict(),
]);

const accountSchema = z.object({
  key: text(ACCOUNT_KEY_MAX),
  providerId: text(256),
  login: text(256).nullable(),
  instance: text(2_048),
  name: text(256).optional(),
  avatarUrl: z.string().max(2_048).optional(),
  revision: z.string().uuid(),
  connectedAt: z.number().int().nonnegative(),
  status: z.enum(['valid', 'invalid']),
  invalidReason: text(256).optional(),
  credential: credentialSchema,
}).strict();

const legacyAccountSchema = z.object({
  id: text(256),
  login: text(256).nullable(),
  name: text(256).optional(),
  avatarUrl: z.string().max(2_048).optional(),
  revision: z.string().uuid(),
  connectedAt: z.number().int().nonnegative(),
  status: z.enum(['valid', 'invalid']),
  invalidReason: text(256).optional(),
  credential: credentialSchema,
}).strict();

const clientSchema = z.object({
  id: text(512),
  secret: text(4_096).optional(),
  target: oauthTargetSchema,
}).strict();

const oauthClientSchema = clientSchema.extend({ instance: text(2_048) }).strict();

const sessionRecordSchema = z.object({
  identifier: text(128),
  instance: text(2_048).optional(),
  sessionOrigin: text(2_048).nullable(),
  started: z.boolean(),
  completed: z.boolean(),
  failure: z.boolean(),
}).strict();

const mappingSchema = z.object({
  defaultProjectPath: text(4_096).nullable(),
  containerProjectPaths: z.record(text(256), text(4_096)),
}).strict();

const preferencesSchema = z.object({ sessionComments: z.boolean() }).strict();

const sessionsSchema = z.record(text(256), sessionRecordSchema);

const trackerSchema = z.object({
  client: oauthClientSchema.optional(),
  accounts: z.array(accountSchema).max(TRACKER_ACCOUNTS_MAX),
  activeAccountId: text(ACCOUNT_KEY_MAX).nullable(),
  mapping: mappingSchema.optional(),
  preferences: preferencesSchema.optional(),
  sessions: sessionsSchema.optional(),
}).strict();

const storeSchema = z.object({
  version: z.literal(2),
  trackers: z.record(z.string().min(1).max(64), trackerSchema),
}).strict();

const legacyStoreSchema = z.object({
  version: z.literal(1),
  trackers: z.record(z.string().min(1).max(64), z.object({
    instance: text(2_048).nullable(),
    client: clientSchema.optional(),
    accounts: z.array(legacyAccountSchema).max(TRACKER_ACCOUNTS_MAX),
    activeAccountId: text(256).nullable(),
    mapping: mappingSchema.optional(),
    preferences: preferencesSchema.optional(),
    sessions: sessionsSchema.optional(),
  }).strict()),
}).strict();

export type TrackerCredential = z.infer<typeof credentialSchema>;
export type StoredTrackerAccount = z.infer<typeof accountSchema>;
export type StoredTracker = z.infer<typeof trackerSchema>;
type AccountStore = z.infer<typeof storeSchema>;
type StoredClient = z.infer<typeof oauthClientSchema>;
type SessionRecord = z.infer<typeof sessionRecordSchema>;
type PublicAccount = Omit<StoredTrackerAccount, 'key' | 'credential' | 'revision' | 'name' | 'avatarUrl' | 'invalidReason' | 'providerId'> & {
  id: string;
  method: TrackerCredential['kind'];
  name?: string;
  avatarUrl?: string;
  invalidReason?: string;
};
type ConnectAccount = Pick<StoredTrackerAccount, 'providerId' | 'login' | 'name' | 'avatarUrl'>;

const emptyStore = (): AccountStore => ({ version: 2, trackers: {} });
const emptyTracker = (): StoredTracker => ({ accounts: [], activeAccountId: null });

const corrupt = (persistPath: string, cause: unknown) => Object.assign(new Error(`Tracker accounts could not be read: ${persistPath}`), {
  code: 'INVALID_TRACKER_ACCOUNTS_STORE', cause,
});

const conflict = (code: string, message: string) => new TrackerRouteError(409, code, message);

const publicAccountOf = (account: StoredTrackerAccount) => {
  const view: PublicAccount = {
    id: account.key,
    login: account.login,
    instance: account.instance,
    connectedAt: account.connectedAt,
    status: account.status,
    method: account.credential.kind,
  };
  if (account.name) view.name = account.name;
  if (account.avatarUrl) view.avatarUrl = account.avatarUrl;
  if (account.invalidReason) view.invalidReason = account.invalidReason;
  return view;
};

const activeOf = (tracker: StoredTracker | null) => tracker?.accounts.find((account) => account.key === tracker.activeAccountId) ?? tracker?.accounts[0] ?? null;

const clientsOf = (tracker: StoredTracker | null) => (tracker?.client ? [tracker.client.instance] : []);

const instanceOf = (tracker: StoredTracker | null) => {
  const active = activeOf(tracker);
  return active ? active.instance : tracker?.client?.instance ?? null;
};

const publicViewOf = (tracker: StoredTracker | null) => {
  const clients = clientsOf(tracker);
  if (!tracker) return { instance: null, accounts: [], activeAccountId: null, hasClient: false, clients };
  return {
    instance: instanceOf(tracker),
    accounts: tracker.accounts.map(publicAccountOf),
    activeAccountId: tracker.activeAccountId,
    hasClient: Boolean(tracker.client),
    clients,
  };
};

const sameTarget = (a: TrackerOAuthTarget, b: TrackerOAuthTarget) => Boolean(a && b) && a.authorizeUrl === b.authorizeUrl && a.tokenUrl === b.tokenUrl;

const clearIfEmpty = (tracker: StoredTracker) => {
  if (tracker.accounts.length > 0) return;
  tracker.activeAccountId = null;
  delete tracker.client;
  delete tracker.mapping;
};

const isMissingFile = (value: unknown): value is { code: 'ENOENT' } => value !== null
  && typeof value === 'object' && 'code' in value && value.code === 'ENOENT';

export const createTrackerAccounts = ({ persistPath, now = Date.now, fsImpl = fs }: { persistPath: string; now?: () => number; fsImpl?: typeof fs }) => {
  let chain: Promise<unknown> = Promise.resolve();
  let writeSequence = 0;
  const pendingConnections = new Map<string, symbol>();

  const readStore = async (): Promise<{ store: AccountStore; legacy: string | null }> => {
    let raw;
    try {
      raw = await fsImpl.readFile(persistPath, 'utf8');
    } catch (error) {
      if (isMissingFile(error)) return { store: emptyStore(), legacy: null };
      throw corrupt(persistPath, error);
    }
    if (raw.trim().length === 0) return { store: emptyStore(), legacy: null };
    let value;
    try {
      value = JSON.parse(raw);
    } catch (error) {
      throw corrupt(persistPath, error);
    }
    const parsed = storeSchema.safeParse(value);
    if (parsed.success) return { store: parsed.data, legacy: null };
    const legacy = legacyStoreSchema.safeParse(value);
    if (!legacy.success) throw corrupt(persistPath, parsed.error);
    const trackers: Record<string, StoredTracker> = {};
    for (const [providerId, tracker] of Object.entries(legacy.data.trackers)) {
      if (tracker.accounts.length > 0 && !tracker.instance) throw corrupt(persistPath, parsed.error);
      const instance = tracker.instance ?? '';
      const upgraded: StoredTracker = {
        accounts: tracker.accounts.map((account) => {
          const upgraded: StoredTrackerAccount = {
            key: trackerAccountKey(instance, account.id),
            providerId: account.id,
            login: account.login,
            instance,
            revision: account.revision,
            connectedAt: account.connectedAt,
            status: account.status,
            credential: account.credential,
          };
          if (account.name) upgraded.name = account.name;
          if (account.avatarUrl) upgraded.avatarUrl = account.avatarUrl;
          if (account.invalidReason) upgraded.invalidReason = account.invalidReason;
          return upgraded;
        }),
        activeAccountId: tracker.activeAccountId ? trackerAccountKey(instance, tracker.activeAccountId) : null,
      };
      if (tracker.client && instance) upgraded.client = { ...tracker.client, instance };
      if (tracker.mapping) upgraded.mapping = tracker.mapping;
      if (tracker.preferences) upgraded.preferences = tracker.preferences;
      if (tracker.sessions) upgraded.sessions = tracker.sessions;
      trackers[providerId] = upgraded;
    }
    return { store: { version: 2, trackers }, legacy: raw };
  };

  const writeAtomic = async (target: string, content: string) => {
    const tmp = `${target}.tmp-${process.pid}-${now()}-${(writeSequence += 1)}`;
    await fsImpl.writeFile(tmp, content, { encoding: 'utf8', mode: 0o600 });
    await fsImpl.chmod(tmp, 0o600);
    await fsImpl.rename(tmp, target);
    await fsImpl.chmod(target, 0o600);
  };

  const keepLegacySnapshot = async (legacy: string) => {
    await writeAtomic(trackerAccountsSnapshotPath(persistPath), legacy);
  };

  const scrubLegacySnapshot = async (providerId: string) => {
    const snapshot = trackerAccountsSnapshotPath(persistPath);
    let raw;
    try {
      raw = await fsImpl.readFile(snapshot, 'utf8');
    } catch (error) {
      if (isMissingFile(error)) return;
      throw error;
    }
    let value;
    try {
      value = JSON.parse(raw);
    } catch {
      await fsImpl.rm(snapshot, { force: true });
      return;
    }
    const legacy = legacyStoreSchema.safeParse(value);
    if (!legacy.success) {
      await fsImpl.rm(snapshot, { force: true });
      return;
    }
    if (!Object.hasOwn(legacy.data.trackers, providerId)) return;
    const trackers = { ...legacy.data.trackers };
    delete trackers[providerId];
    await writeAtomic(snapshot, `${JSON.stringify({ version: 1, trackers }, null, 2)}\n`);
  };

  const writeStore = async (store: AccountStore, legacy: string | null) => {
    const parsed = storeSchema.safeParse(store);
    if (!parsed.success) throw new Error('Invalid tracker accounts store');
    await fsImpl.mkdir(path.dirname(persistPath), { recursive: true });
    if (legacy !== null) await keepLegacySnapshot(legacy);
    await writeAtomic(persistPath, `${JSON.stringify(parsed.data, null, 2)}\n`);
  };

  const mutate = <T>(change: (store: AccountStore) => { wrote?: boolean; result: T }) => {
    const next = chain.catch(() => undefined).then(async () => {
      const { store, legacy } = await readStore();
      const outcome = change(store);
      if (outcome?.wrote !== false) await writeStore(store, legacy);
      return outcome?.result;
    });
    chain = next;
    return next;
  };

  const trackerIn = (store: AccountStore, providerId: string) => {
    store.trackers[providerId] ??= emptyTracker();
    return store.trackers[providerId];
  };

  const accountAt = (tracker: StoredTracker | undefined, accountId: string, expectedRevision: string | undefined) => {
    const account = tracker?.accounts.find((candidate) => candidate.key === accountId) ?? null;
    if (!account) return null;
    return expectedRevision === undefined || account.revision === expectedRevision ? account : null;
  };

  return Object.freeze({
    beginConnect: (providerId: string) => {
      const connection: symbol = Symbol('connect');
      pendingConnections.set(providerId, connection);
      return connection;
    },
    cancelConnect: (providerId: string, expected?: symbol) => {
      if (expected !== undefined && pendingConnections.get(providerId) !== expected) return false;
      return pendingConnections.delete(providerId);
    },

    read: async (providerId: string) => (await readStore()).store.trackers[providerId] ?? null,
    publicView: async (providerId: string) => publicViewOf((await readStore()).store.trackers[providerId] ?? null),
    list: async () => Object.fromEntries(Object.entries((await readStore()).store.trackers).map(([id, tracker]) => [id, publicViewOf(tracker)])),

    connect: (providerId: string, { instance, account, credential }: { instance: string; account: ConnectAccount; credential: TrackerCredential }, expectedConnection?: symbol) => mutate((store) => {
      if (expectedConnection !== undefined && pendingConnections.get(providerId) !== expectedConnection) return { wrote: false, result: null };
      pendingConnections.delete(providerId);
      const tracker = trackerIn(store, providerId);
      const key = trackerAccountKey(instance, account.providerId);
      if (tracker.accounts.length >= TRACKER_ACCOUNTS_MAX && !tracker.accounts.some((candidate) => candidate.key === key)) {
        throw conflict('ACCOUNTS_FULL', `At most ${TRACKER_ACCOUNTS_MAX} accounts per tracker.`);
      }
      const stored: StoredTrackerAccount = {
        key,
        providerId: account.providerId,
        login: account.login ?? null,
        instance,
        revision: randomUUID(),
        connectedAt: now(),
        status: 'valid',
        credential,
      };
      if (account.name) stored.name = account.name;
      if (account.avatarUrl) stored.avatarUrl = account.avatarUrl;
      tracker.accounts = [...tracker.accounts.filter((candidate) => candidate.key !== key), stored];
      tracker.activeAccountId = key;
      return { result: publicViewOf(tracker) };
    }),

    setClient: (providerId: string, { instance, clientId, clientSecret, target }: { instance: string; clientId: string; clientSecret?: string; target: TrackerOAuthTarget }) => mutate((store) => {
      const tracker = trackerIn(store, providerId);
      const previous = tracker.client;
      const accountSites = [...new Set(tracker.accounts.map((account) => account.instance))];
      if (previous && previous.instance !== instance && tracker.accounts.some((account) => account.credential.kind === 'oauth')) {
        throw conflict('INSTANCE_MISMATCH', `The browser sign-in is set up for ${previous.instance}; disconnect it before saving a client for ${instance}.`);
      }
      if (accountSites.length > 0 && !accountSites.includes(instance)) {
        throw conflict('INSTANCE_MISMATCH', `The connected accounts live on ${accountSites.join(' or ')}; save the browser sign-in on one of those servers.`);
      }
      const client: StoredClient = { instance, id: clientId, target: { ...target } };
      if (clientSecret) client.secret = clientSecret;
      else if (previous?.secret && previous.id === clientId && previous.instance === instance && sameTarget(previous.target, target)) client.secret = previous.secret;
      tracker.client = client;
      return { result: publicViewOf(tracker) };
    }),

    readClient: async (providerId: string, target: TrackerOAuthTarget) => {
      const found = (await readStore()).store.trackers[providerId]?.client;
      return found && sameTarget(found.target, target) ? { id: found.id, secret: found.secret ?? '' } : null;
    },

    activate: (providerId: string, accountId: string) => mutate((store) => {
      const tracker = store.trackers[providerId];
      const account = tracker?.accounts.find((candidate) => candidate.key === accountId && candidate.status === 'valid');
      if (!account || !tracker) return { wrote: false, result: false };
      tracker.activeAccountId = accountId;
      return { result: true };
    }),

    removeAccount: (providerId: string, accountId: string) => {
      pendingConnections.delete(providerId);
      return mutate((store) => {
        const tracker = store.trackers[providerId];
        if (!tracker?.accounts.some((candidate) => candidate.key === accountId)) return { wrote: false, result: false };
        tracker.accounts = tracker.accounts.filter((candidate) => candidate.key !== accountId);
        if (tracker.activeAccountId === accountId) {
          tracker.activeAccountId = tracker.accounts.find((candidate) => candidate.status === 'valid')?.key ?? null;
        }
        clearIfEmpty(tracker);
        return { result: true };
      });
    },

    markInvalid: (providerId: string, accountId: string, reason: string, expectedRevision?: string) => mutate((store) => {
      const tracker = store.trackers[providerId];
      const account = accountAt(tracker, accountId, expectedRevision);
      if (!account || !tracker) return { wrote: false, result: false };
      account.status = 'invalid';
      account.invalidReason = reason;
      if (tracker.activeAccountId === accountId) {
        tracker.activeAccountId = tracker.accounts.find((candidate) => candidate.status === 'valid')?.key ?? accountId;
      }
      return { result: true };
    }),

    updateCredential: (providerId: string, accountId: string, credential: TrackerCredential, expectedRevision?: string) => mutate((store) => {
      const account = accountAt(store.trackers[providerId], accountId, expectedRevision);
      if (!account) return { wrote: false, result: null };
      account.credential = credential;
      account.revision = randomUUID();
      account.status = 'valid';
      delete account.invalidReason;
      return { result: account.revision };
    }),

    mapping: async (providerId: string) => (await readStore()).store.trackers[providerId]?.mapping ?? { defaultProjectPath: null, containerProjectPaths: {} },
    setMapping: (providerId: string, { defaultProjectPath, containerProjectPaths }: NonNullable<StoredTracker['mapping']>) => mutate((store) => {
      const tracker = store.trackers[providerId];
      if (!tracker) return { wrote: false, result: null };
      tracker.mapping = { defaultProjectPath: defaultProjectPath ?? null, containerProjectPaths: { ...containerProjectPaths } };
      return { result: tracker.mapping };
    }),

    preferences: async (providerId: string) => (await readStore()).store.trackers[providerId]?.preferences ?? { sessionComments: false },
    setPreferences: (providerId: string, { sessionComments }: NonNullable<StoredTracker['preferences']>) => mutate((store) => {
      const tracker = store.trackers[providerId];
      if (!tracker) return { wrote: false, result: { sessionComments: false } };
      tracker.preferences = { sessionComments: sessionComments === true };
      return { result: tracker.preferences };
    }),

    sessionRecord: async (providerId: string, sessionId: string) => (await readStore()).store.trackers[providerId]?.sessions?.[sessionId] ?? null,
    writeSessionRecord: (providerId: string, sessionId: string, record: SessionRecord) => mutate<SessionRecord | false>((store) => {
      const tracker = store.trackers[providerId];
      if (!tracker) return { wrote: false, result: false };
      const previous = tracker.sessions?.[sessionId] ?? null;
      const sessions = { ...(tracker.sessions ?? {}) };
      delete sessions[sessionId];
      const instance = record.instance ?? previous?.instance;
      const session: SessionRecord = {
        identifier: record.identifier,
        sessionOrigin: record.sessionOrigin,
        started: previous?.started === true || record.started === true,
        completed: previous?.completed === true || record.completed === true,
        failure: previous?.failure === true || record.failure === true,
      };
      if (instance) session.instance = instance;
      sessions[sessionId] = session;
      const keys = Object.keys(sessions);
      tracker.sessions = keys.length > TRACKER_SESSION_RECORDS_MAX
        ? Object.fromEntries(Object.entries(sessions).slice(keys.length - TRACKER_SESSION_RECORDS_MAX))
        : sessions;
      return { result: record };
    }),

    remove: async (providerId: string) => {
      pendingConnections.delete(providerId);
      const had = await mutate((store) => {
        const present = Boolean(store.trackers[providerId]);
        delete store.trackers[providerId];
        return { wrote: present, result: present };
      });
      if (had) await scrubLegacySnapshot(providerId);
      return had;
    },
  });
};
