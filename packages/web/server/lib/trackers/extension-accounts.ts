import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

import { z } from 'zod';

import { TRACKER_PROVIDER_HEALTH_REASON_MAX } from '@openchamber/sdk';

import { TrackerRouteError } from './route-error.js';
import type { TrackerOAuthTarget } from './extension-oauth.js';


export const trackerAccountsPersistPath = (dataDir: string) => path.join(dataDir, 'tracker-accounts.json');

export const TRACKER_SESSION_RECORDS_MAX = 500;
export const TRACKER_ACCOUNTS_MAX = 32;

const text = (max: number) => z.string().min(1).max(max);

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

const healthEntrySchema = z.object({
  state: z.literal('needs-attention'),
  reason: text(TRACKER_PROVIDER_HEALTH_REASON_MAX),
  checkedAt: z.number().int().nonnegative(),
}).strict();

const clientSchema = z.object({
  id: text(512),
  secret: text(4_096).optional(),
  target: oauthTargetSchema,
}).strict();

const sessionRecordSchema = z.object({
  instance: text(2_048).nullable().optional(),
  identifier: text(128),
  sessionOrigin: text(2_048).nullable(),
  started: z.boolean(),
  completed: z.boolean(),
  failure: z.boolean(),
}).strict();

const trackerSchema = z.object({
  instance: text(2_048).nullable(),
  client: clientSchema.optional(),
  accounts: z.array(accountSchema).max(TRACKER_ACCOUNTS_MAX),
  activeAccountId: text(256).nullable(),
  mapping: z.object({
    defaultProjectPath: text(4_096).nullable(),
    containerProjectPaths: z.record(text(256), text(4_096)),
  }).strict().optional(),
  preferences: z.object({ sessionComments: z.boolean() }).strict().optional(),
  sessions: z.record(text(256), sessionRecordSchema).optional(),
}).strict();

const storeSchema = z.object({
  version: z.literal(1),
  trackers: z.record(z.string().min(1).max(64), trackerSchema),
}).strict();

export const trackerAccountsStoreSchema = storeSchema;

const healthStoreSchema = z.object({
  version: z.literal(1),
  trackers: z.record(z.string().min(1).max(64), z.record(text(256), healthEntrySchema)),
}).strict();

type AccountHealth = z.infer<typeof healthEntrySchema>;
type HealthStore = z.infer<typeof healthStoreSchema>;

export type TrackerCredential = z.infer<typeof credentialSchema>;
export type StoredTrackerAccount = z.infer<typeof accountSchema> & { health?: AccountHealth };
export type StoredTracker = z.infer<typeof trackerSchema>;
type AccountStore = z.infer<typeof storeSchema>;
type StoredClient = z.infer<typeof clientSchema>;
type SessionRecord = z.infer<typeof sessionRecordSchema>;
type PublicAccount = Omit<StoredTrackerAccount, 'credential' | 'revision' | 'name' | 'avatarUrl' | 'invalidReason'> & {
  method: TrackerCredential['kind'];
  name?: string;
  avatarUrl?: string;
  invalidReason?: string;
};
type ConnectAccount = Pick<StoredTrackerAccount, 'id' | 'login' | 'name' | 'avatarUrl'>;
type HealthReport = { state: 'ok' } | { state: 'needs-attention'; reason: string };

const emptyStore = (): AccountStore => ({ version: 1, trackers: {} });
const emptyTracker = (): StoredTracker => ({ instance: null, accounts: [], activeAccountId: null });
const emptyHealthStore = (): HealthStore => ({ version: 1, trackers: {} });

export const trackerAccountsHealthPersistPath = (dataDir: string) => path.join(dataDir, 'tracker-account-health.json');

const corrupt = (persistPath: string, cause: unknown) => Object.assign(new Error(`Tracker accounts could not be read: ${persistPath}`), {
  code: 'INVALID_TRACKER_ACCOUNTS_STORE', cause,
});

const conflict = (code: string, message: string) => new TrackerRouteError(409, code, message);

const publicAccountOf = (account: StoredTrackerAccount) => {
  const view: PublicAccount = {
    id: account.id,
    login: account.login,
    connectedAt: account.connectedAt,
    status: account.status,
    method: account.credential.kind,
  };
  if (account.name) view.name = account.name;
  if (account.avatarUrl) view.avatarUrl = account.avatarUrl;
  if (account.invalidReason) view.invalidReason = account.invalidReason;
  if (account.health) view.health = account.health;
  return view;
};

const publicViewOf = (tracker: StoredTracker | null) => {
  if (!tracker) return { instance: null, accounts: [], activeAccountId: null, hasClient: false };
  return {
    instance: tracker.instance,
    accounts: tracker.accounts.map(publicAccountOf),
    activeAccountId: tracker.activeAccountId,
    hasClient: Boolean(tracker.client),
  };
};

const withHealth = (tracker: StoredTracker | null, health: Record<string, AccountHealth> | undefined): StoredTracker | null => {
  if (!tracker || !health || Object.keys(health).length === 0) return tracker;
  return {
    ...tracker,
    accounts: tracker.accounts.map((account) => (health[account.id] ? { ...account, health: health[account.id] } : account)),
  };
};

const withoutAccountHealth = (health: HealthStore, providerId: string, accountId: string) => {
  const accounts = health.trackers[providerId];
  if (!accounts || !accounts[accountId]) return false;
  delete accounts[accountId];
  if (Object.keys(accounts).length === 0) delete health.trackers[providerId];
  return true;
};

const sameTarget = (a: TrackerOAuthTarget, b: TrackerOAuthTarget) => Boolean(a && b) && a.authorizeUrl === b.authorizeUrl && a.tokenUrl === b.tokenUrl;

const moveServer = (tracker: StoredTracker, instance: string) => {
  if (tracker.instance !== null && tracker.instance !== instance) delete tracker.mapping;
  tracker.instance = instance;
};

const clearIfEmpty = (tracker: StoredTracker) => {
  if (tracker.accounts.length > 0) return;
  tracker.instance = null;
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
  const healthPersistPath = path.join(path.dirname(persistPath), 'tracker-account-health.json');

  const readStore = async () => {
    let raw;
    try {
      raw = await fsImpl.readFile(persistPath, 'utf8');
    } catch (error) {
      if (isMissingFile(error)) return emptyStore();
      throw corrupt(persistPath, error);
    }
    if (raw.trim().length === 0) return emptyStore();
    let parsed;
    try {
      parsed = storeSchema.safeParse(JSON.parse(raw));
    } catch (error) {
      throw corrupt(persistPath, error);
    }
    if (!parsed.success) throw corrupt(persistPath, parsed.error);
    return parsed.data;
  };

  const readHealthStore = async ({ strict = false }: { strict?: boolean } = {}): Promise<HealthStore> => {
    let raw;
    try {
      raw = await fsImpl.readFile(healthPersistPath, 'utf8');
    } catch (error) {
      if (strict && !isMissingFile(error)) throw corrupt(healthPersistPath, error);
      return emptyHealthStore();
    }
    if (raw.trim().length === 0) return emptyHealthStore();
    let parsed;
    try {
      parsed = healthStoreSchema.safeParse(JSON.parse(raw));
    } catch (error) {
      if (strict) throw corrupt(healthPersistPath, error);
      return emptyHealthStore();
    }
    if (!parsed.success) {
      if (strict) throw corrupt(healthPersistPath, parsed.error);
      return emptyHealthStore();
    }
    return parsed.data;
  };

  const writeStore = async (store: AccountStore) => {
    const parsed = storeSchema.safeParse(store);
    if (!parsed.success) throw new Error('Invalid tracker accounts store');
    await fsImpl.mkdir(path.dirname(persistPath), { recursive: true });
    const tmp = `${persistPath}.tmp-${process.pid}-${now()}-${(writeSequence += 1)}`;
    await fsImpl.writeFile(tmp, `${JSON.stringify(parsed.data, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
    await fsImpl.rename(tmp, persistPath);
    await fsImpl.chmod(persistPath, 0o600);
  };

  const writeHealthStore = async (health: HealthStore) => {
    const parsed = healthStoreSchema.safeParse(health);
    if (!parsed.success) throw new Error('Invalid tracker account health store');
    await fsImpl.mkdir(path.dirname(healthPersistPath), { recursive: true });
    const tmp = `${healthPersistPath}.tmp-${process.pid}-${now()}-${(writeSequence += 1)}`;
    await fsImpl.writeFile(tmp, `${JSON.stringify(parsed.data, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
    await fsImpl.rename(tmp, healthPersistPath);
    await fsImpl.chmod(healthPersistPath, 0o600);
  };

  type Outcome<T> = { wrote?: boolean; result: T; afterCommit?: (() => Promise<void>) | undefined };
  const mutate = <T>(change: (store: AccountStore) => Outcome<T> | Promise<Outcome<T>>) => {
    const next = chain.catch(() => undefined).then(async () => {
      const store = await readStore();
      const outcome = await change(store);
      if (outcome?.wrote !== false) await writeStore(store);
      await outcome?.afterCommit?.();
      return outcome?.result;
    });
    chain = next;
    return next;
  };

  const pruneHealth = async (prune: (health: HealthStore) => boolean) => {
    const health = await readHealthStore({ strict: true });
    return { health, afterCommit: prune(health) ? () => writeHealthStore(health) : undefined };
  };

  const trackerIn = (store: AccountStore, providerId: string) => {
    store.trackers[providerId] ??= emptyTracker();
    return store.trackers[providerId];
  };

  const accountAt = (tracker: StoredTracker | undefined, accountId: string, expectedRevision: string | undefined) => {
    const account = tracker?.accounts.find((candidate) => candidate.id === accountId) ?? null;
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

    read: async (providerId: string) => {
      const [store, health] = await Promise.all([readStore(), readHealthStore()]);
      return withHealth(store.trackers[providerId] ?? null, health.trackers[providerId]);
    },
    publicView: async (providerId: string) => {
      const [store, health] = await Promise.all([readStore(), readHealthStore()]);
      return publicViewOf(withHealth(store.trackers[providerId] ?? null, health.trackers[providerId]));
    },
    list: async () => {
      const [store, health] = await Promise.all([readStore(), readHealthStore()]);
      return Object.fromEntries(Object.entries(store.trackers).map(([id, tracker]) => [id, publicViewOf(withHealth(tracker, health.trackers[id]))]));
    },

    connect: (providerId: string, { instance, account, credential, replaces }: { instance: string; account: ConnectAccount; credential: TrackerCredential; replaces?: string }, expectedConnection?: symbol) => mutate(async (store) => {
      if (expectedConnection !== undefined && pendingConnections.get(providerId) !== expectedConnection) return { wrote: false, result: null };
      pendingConnections.delete(providerId);
      const tracker = trackerIn(store, providerId);
      if (tracker.instance && tracker.instance !== instance && tracker.accounts.length > 0) {
        throw conflict('INSTANCE_MISMATCH', `The connected accounts live on ${tracker.instance}; disconnect them before connecting to ${instance}.`);
      }
      if (replaces !== undefined) {
        if (account.id !== replaces) throw conflict('ACCOUNT_MISMATCH', 'The sign-in belongs to a different account than the one being reconnected.');
        if (!tracker.accounts.some((candidate) => candidate.id === replaces)) throw conflict('ACCOUNT_NOT_FOUND', 'The account being reconnected is no longer connected.');
      }
      if (tracker.accounts.length >= TRACKER_ACCOUNTS_MAX && !tracker.accounts.some((candidate) => candidate.id === account.id)) {
        throw conflict('ACCOUNTS_FULL', `At most ${TRACKER_ACCOUNTS_MAX} accounts per tracker.`);
      }
      const stored: StoredTrackerAccount = {
        id: account.id,
        login: account.login ?? null,
        revision: randomUUID(),
        connectedAt: now(),
        status: 'valid',
        credential,
      };
      if (account.name) stored.name = account.name;
      if (account.avatarUrl) stored.avatarUrl = account.avatarUrl;
      moveServer(tracker, instance);
      tracker.accounts = [...tracker.accounts.filter((candidate) => candidate.id !== account.id), stored];
      if (replaces === undefined || tracker.activeAccountId === null) tracker.activeAccountId = account.id;
      const { health, afterCommit } = await pruneHealth((current) => withoutAccountHealth(current, providerId, account.id));
      return { result: publicViewOf(withHealth(tracker, health.trackers[providerId])), afterCommit };
    }),

    setClient: (providerId: string, { instance, clientId, clientSecret, target }: { instance: string; clientId: string; clientSecret?: string; target: TrackerOAuthTarget }) => mutate((store) => {
      const tracker = trackerIn(store, providerId);
      if (tracker.instance && tracker.instance !== instance && tracker.accounts.length > 0) {
        throw conflict('INSTANCE_MISMATCH', `The connected accounts live on ${tracker.instance}; disconnect them before connecting to ${instance}.`);
      }
      const previous = tracker.client;
      const client: StoredClient = { id: clientId, target: { ...target } };
      if (clientSecret) client.secret = clientSecret;
      else if (previous?.secret && previous.id === clientId && sameTarget(previous.target, target)) client.secret = previous.secret;
      moveServer(tracker, instance);
      tracker.client = client;
      return { result: publicViewOf(tracker) };
    }),

    readClient: async (providerId: string, target: TrackerOAuthTarget) => {
      const client = (await readStore()).trackers[providerId]?.client;
      return client && sameTarget(client.target, target) ? { id: client.id, secret: client.secret ?? '' } : null;
    },

    activate: (providerId: string, accountId: string) => mutate(async (store) => {
      const tracker = store.trackers[providerId];
      const account = tracker?.accounts.find((candidate) => candidate.id === accountId && candidate.status === 'valid');
      if (!account || !tracker) return { wrote: false, result: false };
      tracker.activeAccountId = accountId;
      account.revision = randomUUID();
      const { afterCommit } = await pruneHealth((current) => withoutAccountHealth(current, providerId, accountId));
      return { result: true, afterCommit };
    }),

    removeAccount: (providerId: string, accountId: string, { keepServer = false }: { keepServer?: boolean } = {}) => {
      pendingConnections.delete(providerId);
      return mutate(async (store) => {
        const tracker = store.trackers[providerId];
        if (!tracker?.accounts.some((candidate) => candidate.id === accountId)) return { wrote: false, result: false };
        tracker.accounts = tracker.accounts.filter((candidate) => candidate.id !== accountId);
        if (tracker.activeAccountId === accountId) {
          tracker.activeAccountId = tracker.accounts.find((candidate) => candidate.status === 'valid')?.id ?? null;
        }
        if (!keepServer) clearIfEmpty(tracker);
        const { afterCommit } = await pruneHealth((current) => withoutAccountHealth(current, providerId, accountId));
        return { result: true, afterCommit };
      });
    },

    pinServer: (providerId: string, instance: string) => mutate((store) => {
      const tracker = store.trackers[providerId];
      if (tracker?.instance === instance) return { wrote: false, result: { instance, changed: false } };
      if (tracker && tracker.accounts.length > 0) return { wrote: false, result: { instance: tracker.instance, changed: false } };
      const next = trackerIn(store, providerId);
      if (next.instance !== null) delete next.client;
      moveServer(next, instance);
      return { result: { instance, changed: true } };
    }),

    markInvalid: (providerId: string, accountId: string, reason: string, expectedRevision?: string) => mutate((store) => {
      const tracker = store.trackers[providerId];
      const account = accountAt(tracker, accountId, expectedRevision);
      if (!account || !tracker) return { wrote: false, result: false };
      account.status = 'invalid';
      account.invalidReason = reason;
      if (tracker.activeAccountId === accountId) {
        tracker.activeAccountId = tracker.accounts.find((candidate) => candidate.status === 'valid')?.id ?? accountId;
      }
      return { result: true };
    }),

    setHealth: (providerId: string, accountId: string, report: HealthReport, expectedRevision?: string) => {
      const next = chain.catch(() => undefined).then(async () => {
        const store = await readStore();
        if (!accountAt(store.trackers[providerId], accountId, expectedRevision)) {
          return { accepted: false, changed: false, health: null };
        }
        const health = await readHealthStore({ strict: true });
        const accounts = health.trackers[providerId] ?? {};
        const previous = accounts[accountId] ?? null;
        if (report.state === 'ok') {
          if (!previous) return { accepted: true, changed: false, health: null };
          withoutAccountHealth(health, providerId, accountId);
          await writeHealthStore(health);
          return { accepted: true, changed: true, health: null };
        }
        if (previous?.reason === report.reason) return { accepted: true, changed: false, health: previous };
        const entry: AccountHealth = { state: 'needs-attention', reason: report.reason, checkedAt: now() };
        health.trackers[providerId] = { ...accounts, [accountId]: entry };
        await writeHealthStore(health);
        return { accepted: true, changed: true, health: entry };
      });
      chain = next;
      return next;
    },

    updateCredential: (providerId: string, accountId: string, credential: TrackerCredential, expectedRevision?: string) => mutate((store) => {
      const account = accountAt(store.trackers[providerId], accountId, expectedRevision);
      if (!account) return { wrote: false, result: null };
      account.credential = credential;
      account.revision = randomUUID();
      account.status = 'valid';
      delete account.invalidReason;
      return { result: account.revision };
    }),

    mapping: async (providerId: string) => (await readStore()).trackers[providerId]?.mapping ?? { defaultProjectPath: null, containerProjectPaths: {} },
    setMapping: (providerId: string, { defaultProjectPath, containerProjectPaths }: NonNullable<StoredTracker['mapping']>) => mutate((store) => {
      const tracker = store.trackers[providerId];
      if (!tracker) return { wrote: false, result: null };
      tracker.mapping = { defaultProjectPath: defaultProjectPath ?? null, containerProjectPaths: { ...containerProjectPaths } };
      return { result: tracker.mapping };
    }),

    preferences: async (providerId: string) => (await readStore()).trackers[providerId]?.preferences ?? { sessionComments: false },
    setPreferences: (providerId: string, { sessionComments }: NonNullable<StoredTracker['preferences']>) => mutate((store) => {
      const tracker = store.trackers[providerId];
      if (!tracker) return { wrote: false, result: { sessionComments: false } };
      tracker.preferences = { sessionComments: sessionComments === true };
      return { result: tracker.preferences };
    }),

    sessionRecord: async (providerId: string, sessionId: string) => (await readStore()).trackers[providerId]?.sessions?.[sessionId] ?? null,
    writeSessionRecord: (providerId: string, sessionId: string, record: SessionRecord & { instance: string | null }) => mutate<SessionRecord | false>((store) => {
      const tracker = store.trackers[providerId];
      if (!tracker) return { wrote: false, result: false };
      const previous = tracker.sessions?.[sessionId] ?? null;
      if (previous && previous.instance !== record.instance) return { wrote: false, result: false };
      const sessions = { ...(tracker.sessions ?? {}) };
      delete sessions[sessionId];
      sessions[sessionId] = {
        instance: record.instance,
        identifier: record.identifier,
        sessionOrigin: record.sessionOrigin,
        started: previous?.started === true || record.started === true,
        completed: previous?.completed === true || record.completed === true,
        failure: previous?.failure === true || record.failure === true,
      };
      const keys = Object.keys(sessions);
      tracker.sessions = keys.length > TRACKER_SESSION_RECORDS_MAX
        ? Object.fromEntries(Object.entries(sessions).slice(keys.length - TRACKER_SESSION_RECORDS_MAX))
        : sessions;
      return { result: record };
    }),

    remove: (providerId: string) => {
      pendingConnections.delete(providerId);
      return mutate(async (store) => {
        const had = Boolean(store.trackers[providerId]);
        delete store.trackers[providerId];
        const { afterCommit } = await pruneHealth((current) => {
          if (!current.trackers[providerId]) return false;
          delete current.trackers[providerId];
          return true;
        });
        return { wrote: had, result: had, afterCommit };
      });
    },
  });
};
