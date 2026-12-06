import type { DeviceKeys } from '../device-keys.ts';
import { safetyCode } from '../people.ts';
import { AccountCoreError } from '../errors.ts';
import { accountKeyspace } from '../ids.ts';
import { namespaceDataKey, objectIdKey } from '../kdf.ts';
import type { ChannelMessage } from '../protocol.ts';
import { randomBytes, toBase64Url } from '../bytes.ts';
import { enrolmentMatchChoices, ENROLMENT_SECRET_BYTES, generateEnrolmentCode } from '../enrolment.ts';
import { accountLinkText } from './links.ts';
import { firstHeadDigest, approveByMatch, confirmMatchHere, enrolmentMatchFor, pinRequest, type PinnedRequest, approveEnrolment, cancelEnrolment, CeremonyError, ceremonyErrorOf, checkEnrolment, kitCheckMatches, prepareNewKit, prepareSetup, restoreFromKit, rotate, settlePublished, startEnrolment, unlock, type CeremonyContext, type CutoverBuilder, type NewKitMaterial, type Unlocked } from './ceremonies.ts';
import { KeysUnreadableError, type AccountKeyStore, type StorageKeyAccess } from './contracts.ts';
import { createKeysApi, KeysApiError, type AccountDevice, type KeysApiOptions, type KeysServerStatus, type PendingEnrolmentWire } from './keys-api.ts';


export type AccountCredential = { accountId: string; apiUrl: string; token: string; deviceId: string };

export type KeyState =
  | 'checking' | 'offline' | 'needs-setup' | 'needs-enrolment' | 'waiting-approval' | 'ready' | 'rotating'
  | 'keys-unreadable' | 'revoked' | 'fork-detected' | 'incarnation-changed' | 'unsupported-format';

export type PublicAccountKeys = {
  accountId: string;
  keys: KeyState;
  syncs: boolean;
  draft: 'setup' | 'new-kit' | null;
  enrolment: { code: string; expiresAt: number; link: string; match: string | null; matchConfirmed: boolean } | null;
  enrolmentEnded: 'denied' | 'expired' | 'failed' | 'cancelled' | 'gone' | null;
  invitation: { link: string; expiresAt: number } | null;
  joined: { deviceId: string; at: number } | null;
  pendingEnrolments: {
    id: string; deviceId: string; deviceName: string | null; kind: string | null; createdAt: number;
    match: { state: 'waiting' } | { state: 'choose'; choices: string[] } | { state: 'elsewhere' } | { state: 'lost' } | null;
  }[];
  devices: { id: string; name: string | null; kind: string; current: boolean }[];
  generation: number;
  waitingRevocations: number;
  safetyCode: string | null; safetyRoot: string | null;
  error: string | null;
};

export type AccountKeysChangedEvent = { type: 'openchamber:account-keys.changed'; properties: { accounts: PublicAccountKeys[] } };

type Draft = { kind: 'setup'; kit: string; publish: () => Promise<Unlocked>; at: number }
  | { kind: 'new-kit'; kit: string; material: NewKitMaterial; at: number };

type Entry = {
  credential: AccountCredential;
  ctx: CeremonyContext;
  keys: KeyState;
  unlocked: Unlocked | null;
  server: KeysServerStatus | null;
  accountDevices: AccountDevice[];
  draft: Draft | null;
  enrolment: { code: string; expiresAt: number; enrolmentId: string; match: string | null; matchConfirmed: boolean } | null;
  enrolmentEnded: PublicAccountKeys['enrolmentEnded'];
  invitation: { code: string; expiresAt: number; tried: Set<string> } | null;
  challenges: Map<string, PinnedRequest>;
  choices: Map<string, string[]>;
  joined: { deviceId: string; at: number } | null;
  error: string | null;
  queue: Promise<unknown>;
  poll: (() => void) | null;
  dropped: boolean;
};

export type AccountMembers = {
  deviceId: string; keyspace: string; incarnation: string; head: { seq: number; digest: string };
  devices: { id: string; kind: string; encPub: string; signPub: string; revoked: boolean }[];
};
export type PageIdentity = { credential: AccountCredential; deviceId: string; incarnation: string; root: string; keys: DeviceKeys };
export type ChannelListener = (accountId: string, message: ChannelMessage | { t: 'open' }) => void;
export type EngineKeyAccess = StorageKeyAccess & { initialKey(): Uint8Array };
export type KeysListener = (accountId: string, access: EngineKeyAccess | null) => void;

const DRAFT_TTL_MS = 30 * 60_000;
const ENROLMENT_POLL_MS = 3_000;
const INVITATION_TTL_MS = 10 * 60_000;
const STATUS_POLL_MS = 5 * 60_000;
const MAX_CEREMONY_RETRIES = 3;


export class KeysActionError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, status: number, message: string) {
    super(message);
    this.name = 'KeysActionError';
    this.code = code;
    this.status = status;
  }
}

export type RuntimeTimers = { after(callback: () => void, ms: number): () => void; every(callback: () => void, ms: number): () => void };

export const createAccountKeysRuntime = (options: {
  storeFor: (accountId: string, deviceId: string) => AccountKeyStore;
  forgetAccount: (accountId: string, deviceId: string, keyspace: string) => Promise<void>;
  credentials: () => AccountCredential[];
  buildCutovers?: (credential: AccountCredential, token: () => Promise<string>) => CutoverBuilder;
  openChannel: (credential: AccountCredential, onMessage: (message: ChannelMessage | { t: 'open' }) => void) => () => void;
  broadcast: (event: AccountKeysChangedEvent) => void;
  fetchImpl?: typeof fetch;
  userAgent?: string;
  logger?: Pick<Console, 'warn' | 'info'>;
  onUnauthorized?: (accountId: string) => void;
  afterPublish?: CeremonyContext['afterPublish'];
  now?: () => number;
  timers: RuntimeTimers;
  deviceKind?: 'server' | 'mobile' | 'browser';
}) => {
  const logger = options.logger ?? console;
  const now = options.now ?? Date.now;
  const { after: setTimer, every } = options.timers;
  const entries = new Map<string, Entry>();
  const roots = new Map<string, { incarnation: string; root: string; code: string }>();
  const channels = new Map<string, () => void>();
  const channelListeners = new Set<ChannelListener>();
  const keysListeners = new Set<KeysListener>();
  let stopStatusPoll: (() => void) | null = null;
  let stopped = true;
  let lastSyncAccount: string | null = null;

  const tokenOf = async (credential: AccountCredential): Promise<string> => {
    if (stopped || entries.get(credential.accountId)?.credential !== credential) throw new KeysApiError('offline', 0, 'The account left this machine');
    return credential.token;
  };

  const syncAccountId = () => options.credentials()[0]?.accountId ?? null;

  const toPublic = (entry: Entry): PublicAccountKeys => {
    const names = new Map(entry.accountDevices.map((device) => [device.id, device]));
    const server = entry.server;
    return {
      accountId: entry.credential.accountId,
      keys: entry.keys,
      syncs: entry.credential.accountId === syncAccountId(),
      draft: entry.draft?.kind ?? null,
      enrolment: entry.keys === 'waiting-approval' && entry.enrolment ? {
        code: entry.enrolment.code, expiresAt: entry.enrolment.expiresAt, match: entry.enrolment.match, matchConfirmed: entry.enrolment.matchConfirmed,
        link: accountLinkText({ type: 'add-device', accountId: entry.credential.accountId, enrolmentId: entry.enrolment.enrolmentId, code: entry.enrolment.code }),
      } : null,
      invitation: entry.invitation && entry.unlocked ? {
        link: accountLinkText({ type: 'join-account', accountId: entry.credential.accountId, code: entry.invitation.code }), expiresAt: entry.invitation.expiresAt,
      } : null,
      joined: entry.joined,
      enrolmentEnded: entry.enrolmentEnded,
      pendingEnrolments: entry.keys === 'ready' || entry.keys === 'rotating'
        ? (server?.pendingEnrolments ?? []).map((pending) => ({
          id: pending.id, deviceId: pending.deviceId, createdAt: pending.createdAt * 1000, match: matchOf(entry, pending),
          deviceName: names.get(pending.deviceId)?.name ?? null, kind: names.get(pending.deviceId)?.kind ?? null,
        }))
        : [],
      devices: (server?.devices ?? []).map((device) => ({
        id: device.id, name: device.name ?? names.get(device.id)?.name ?? null, kind: names.get(device.id)?.kind ?? device.kind, current: device.id === entry.credential.deviceId,
      })),
      generation: entry.unlocked?.keyring.generation ?? server?.generation ?? 0,
      waitingRevocations: server?.revocations.length ?? 0,
      ...ownSafety(entry),
      error: entry.error,
    };
  };

  const ownSafety = (entry: Entry, own = roots.get(entry.credential.accountId)) =>
    own && own.incarnation === entry.unlocked?.incarnation ? { safetyCode: own.code, safetyRoot: own.root } : { safetyCode: null, safetyRoot: null };
  const snapshot = () => [...entries.values()].map(toPublic);

  const announce = () => {
    if (!stopped) options.broadcast({ type: 'openchamber:account-keys.changed', properties: { accounts: snapshot() } });
  };

  const keyAccess = (entry: Entry): EngineKeyAccess | null => {
    const unlocked = entry.unlocked;
    if (!unlocked || (entry.keys !== 'ready' && entry.keys !== 'rotating')) return null;
    const { keyspace, incarnation } = unlocked;
    const current = () => entry.unlocked ?? unlocked;
    return {
      deviceId: entry.credential.deviceId,
      keyspace,
      incarnation,
      currentGeneration: () => current().keyring.generation,
      async dataKey(namespace, generation) {
        const key = current().keyring.keys.get(generation);
        if (!key) throw new Error(`No key for generation ${generation}`);
        return namespaceDataKey(key, keyspace, incarnation, namespace);
      },
      objectIdKey: (namespace) => objectIdKey(current().keyring.idKey, keyspace, incarnation, namespace),
      initialKey() {
        const key = current().keyring.keys.get(1);
        if (!key) throw new Error('The keyring misses its first key');
        return key;
      },
      async refresh() {
        await refreshEntry(entry);
        if (entry.keys !== 'ready' || entry.unlocked?.incarnation !== incarnation) {
          throw new CeremonyError(entry.keys === 'incarnation-changed' ? 'incarnation-changed' : 'not-enrolled', `Account keys are ${entry.keys}`);
        }
      },
    };
  };

  const identityOf = async (accountId: string): Promise<PageIdentity | null> => {
    const entry = entries.get(accountId);
    const unlocked = entry?.unlocked;
    if (!entry || !unlocked || (entry.keys !== 'ready' && entry.keys !== 'rotating')) return null;
    const keys = await entry.ctx.store.deviceKeys(false);
    let root = roots.get(accountId)?.incarnation === unlocked.incarnation ? roots.get(accountId)?.root ?? null : null;
    if (!root) {
      root = await firstHeadDigest(entry.ctx.api, unlocked.head).catch(() => null);
      if (!root) return null;
      roots.set(accountId, { incarnation: unlocked.incarnation, root, code: await safetyCode(root) });
      announce();
    }
    return keys ? { credential: entry.credential, deviceId: entry.credential.deviceId, incarnation: unlocked.incarnation, root, keys } : null;
  };

  const notifyKeys = (entry: Entry, before: StorageKeyAccess | null | undefined) => {
    const access = keyAccess(entry);
    if (access) void identityOf(entry.credential.accountId).catch(() => null);
    const was = before ?? null;
    if ((was === null) === (access === null) && (!access || access.incarnation === was?.incarnation)) return;
    for (const listener of keysListeners) listener(entry.credential.accountId, access);
  };

  const serialize = <T>(entry: Entry, task: () => Promise<T>): Promise<T> => {
    const guarded = () => (entry.dropped ? Promise.reject(new KeysActionError('unknown_account', 404, 'This account left this machine')) : task());
    const run = entry.queue.then(guarded, guarded);
    entry.queue = run.catch(() => undefined);
    return run;
  };

  const classify = (entry: Entry, error: Error) => {
    if (error instanceof KeysUnreadableError) {
      entry.keys = 'keys-unreadable';
      entry.error = error.message;
      return;
    }
    if (error instanceof KeysApiError && (error.code === 'offline' || error.code === 'rate_limited' || error.status >= 500)) {
      entry.keys = 'offline';
      return;
    }
    if (error instanceof KeysApiError && error.status === 401) {
      entry.keys = 'revoked';
      options.onUnauthorized?.(entry.credential.accountId);
      return;
    }
    if (error instanceof AccountCoreError && error.code === 'unsupported-format') {
      entry.keys = 'unsupported-format';
      entry.error = error.message;
      return;
    }
    const known = ceremonyErrorOf(error);
    if (known?.code === 'revoked') entry.keys = 'revoked';
    else if (known?.code === 'fork-detected') entry.keys = 'fork-detected';
    else if (known?.code === 'keys-unreadable') entry.keys = 'keys-unreadable';
    else if (known?.code === 'incarnation-changed') entry.keys = 'incarnation-changed';
    entry.error = error.message;
  };

  const schedulePoll = (entry: Entry) => {
    if (entry.poll || stopped) return;
    entry.poll = setTimer(() => {
      entry.poll = null;
      if (entries.get(entry.credential.accountId) === entry) void refresh(entry.credential.accountId);
    }, ENROLMENT_POLL_MS);
  };

  const matchOf = (entry: Entry, pending: PendingEnrolmentWire): PublicAccountKeys['pendingEnrolments'][number]['match'] => {
    if (!pending.challenge) return null;
    if (pending.challenge.deviceId !== entry.credential.deviceId) return { state: 'elsewhere' };
    if (!entry.challenges.has(pending.id)) return { state: 'lost' };
    const choices = entry.choices.get(pending.id);
    return choices ? { state: 'choose', choices } : { state: 'waiting' };
  };

  const prepareMatches = async (entry: Entry) => {
    const pending = entry.server?.pendingEnrolments ?? [];
    for (const id of [...entry.challenges.keys()]) {
      if (!pending.some((enrolment) => enrolment.id === id)) {
        entry.challenges.delete(id);
        entry.choices.delete(id);
      }
    }
    let waiting = false;
    for (const enrolment of pending) {
      const pinned = entry.challenges.get(enrolment.id);
      if (!pinned || entry.choices.has(enrolment.id)) continue;
      if (enrolment.encPub !== pinned.encPub || enrolment.signPub !== pinned.signPub || enrolment.commit !== pinned.commit) {
        entry.challenges.delete(enrolment.id);
        continue;
      }
      const code = await enrolmentMatchFor(entry.ctx, pinned, enrolment.reveal);
      if (code === null) {
        waiting = true;
        continue;
      }
      entry.choices.set(enrolment.id, await enrolmentMatchChoices(code, randomBytes(16)));
    }
    if (waiting) schedulePoll(entry);
  };

  const tryInvitation = async (entry: Entry) => {
    const invitation = entry.invitation;
    if (!invitation) return;
    if (invitation.expiresAt <= now()) {
      entry.invitation = null;
      return;
    }
    const unlocked = entry.unlocked;
    const server = entry.server;
    if (!unlocked || !server) return;
    for (const enrolment of server.pendingEnrolments) {
      if (invitation.tried.has(enrolment.id)) continue;
      invitation.tried.add(enrolment.id);
      try {
        const devices = await entry.ctx.api.devices().catch(() => entry.accountDevices);
        const result = await approveEnrolment(entry.ctx, unlocked, enrolment, invitation.code, devices.find((device) => device.id === enrolment.deviceId)?.kind, {
          reportMismatch: false, stillWanted: () => entry.invitation === invitation && invitation.expiresAt > now(),
        });
        if (!result.ok) continue;
        entry.unlocked = result.unlocked;
        entry.invitation = null;
        entry.joined = { deviceId: enrolment.deviceId, at: now() };
        entry.server = await entry.ctx.api.status();
        entry.accountDevices = await entry.ctx.api.devices().catch(() => entry.accountDevices);
        return;
      } catch (error) {
        invitation.tried.delete(enrolment.id);
        logger.warn(`[account-keys] could not add a device through the invitation: ${error instanceof Error ? error.message : error}`);
      }
    }
    schedulePoll(entry);
  };

  const rotateIfWaiting = async (entry: Entry) => {
    const buildCutovers = options.buildCutovers;
    if (!buildCutovers) return;
    for (let attempt = 0; attempt < MAX_CEREMONY_RETRIES; attempt++) {
      const server = entry.server;
      if (!entry.unlocked || !server || server.revocations.length === 0 || !server.enrolled) return;
      entry.keys = 'rotating';
      announce();
      try {
        logger.info(`[account-keys] rotating keys: ${server.revocations.length} removed device(s)`);
        entry.unlocked = await rotate(entry.ctx, entry.unlocked, { revocations: server.revocations, newKit: null }, buildCutovers(entry.credential, () => tokenOf(entry.credential)));
        entry.server = await entry.ctx.api.status();
        entry.keys = 'ready';
        return;
      } catch (error) {
        const retry = (error instanceof KeysApiError && (error.code === 'head_changed' || error.code === 'version_conflict' || error.code === 'invalid_head'));
        if (!retry || attempt === MAX_CEREMONY_RETRIES - 1) throw error;
        entry.server = await entry.ctx.api.status();
        entry.unlocked = await unlock(entry.ctx);
      }
    }
  };

  const refreshOnce = async (entry: Entry) => {
    const before = keyAccess(entry);
    entry.error = null;
    try {
      entry.server = await entry.ctx.api.status();
      const state = await entry.ctx.store.read();
      const pending = state?.pending ?? null;
      if (pending && pending.type !== 'enrol') await settlePublished(entry.ctx, pending);
      const record = (await entry.ctx.store.read())?.keyspaces[entry.ctx.keyspace] ?? null;
      const server = entry.server;
      if (server.state === 'none') {
        entry.unlocked = null;
        entry.keys = record ? 'incarnation-changed' : 'needs-setup';
      } else if (record && record.incarnation !== server.incarnation) {
        entry.unlocked = null;
        entry.keys = 'incarnation-changed';
      } else if (record) {
        if (!entry.unlocked || entry.unlocked.head.digest !== server.head?.digest) entry.unlocked = await unlock(entry.ctx);
        entry.keys = 'ready';
        if (server.revocations.length > 0 || server.pendingEnrolments.length > 0) entry.accountDevices = await entry.ctx.api.devices().catch(() => entry.accountDevices);
        await rotateIfWaiting(entry);
        await tryInvitation(entry);
        await prepareMatches(entry);
      } else if (pending?.type === 'enrol') {
        const progress = await checkEnrolment(entry.ctx, pending);
        if (progress.state === 'waiting') {
          entry.keys = 'waiting-approval';
          entry.enrolment = { code: progress.code, expiresAt: progress.expiresAt, enrolmentId: progress.enrolmentId, match: progress.match, matchConfirmed: progress.matchConfirmed };
          schedulePoll(entry);
        } else if (progress.state === 'done') {
          entry.unlocked = progress.unlocked;
          entry.enrolment = null;
          entry.enrolmentEnded = null;
          entry.server = await entry.ctx.api.status();
          entry.keys = 'ready';
        } else {
          entry.enrolment = null;
          entry.enrolmentEnded = progress.reason;
          entry.keys = 'needs-enrolment';
        }
      } else {
        entry.unlocked = null;
        entry.keys = server.enrolled ? 'keys-unreadable' : 'needs-enrolment';
      }
      if (entry.keys !== 'ready') entry.accountDevices = await entry.ctx.api.devices().catch(() => entry.accountDevices);
    } catch (thrown) {
      const error = thrown instanceof Error ? thrown : new Error(String(thrown));
      const wasReady = entry.keys === 'ready';
      classify(entry, error);
      if (entry.keys === 'checking') entry.keys = 'offline';
      if (entry.keys !== 'offline') {
        entry.unlocked = null;
        if (wasReady && entry.keys === 'ready') entry.keys = 'keys-unreadable';
        logger.warn(`[account-keys] ${entry.keys}: ${error.message}`);
      }
    }
    notifyKeys(entry, before);
    announce();
  };

  const refreshEntry = (entry: Entry) => serialize(entry, () => refreshOnce(entry));

  const refresh = async (accountId?: string) => {
    reconcile();
    const targets = accountId ? [entries.get(accountId)].filter((entry): entry is Entry => entry !== undefined) : [...entries.values()];
    await Promise.all(targets.map(refreshEntry));
    return snapshot();
  };

  const createEntry = (credential: AccountCredential): Entry => {
    const apiOptions: KeysApiOptions = { baseUrl: credential.apiUrl, token: () => tokenOf(credential) };
    if (options.fetchImpl) apiOptions.fetchImpl = options.fetchImpl;
    if (options.userAgent) apiOptions.userAgent = options.userAgent;
    const ctx: CeremonyContext = {
      api: createKeysApi(apiOptions), store: options.storeFor(credential.accountId, credential.deviceId), keyspace: accountKeyspace(credential.accountId),
      deviceId: credential.deviceId, deviceKind: options.deviceKind ?? 'server', now,
    };
    if (options.afterPublish) ctx.afterPublish = options.afterPublish;
    return {
      credential,
      ctx,
      keys: 'checking',
      unlocked: null,
      server: null,
      accountDevices: [],
      draft: null,
      enrolment: null,
      enrolmentEnded: null,
      invitation: null,
      challenges: new Map(),
      choices: new Map(),
      joined: null,
      error: null,
      queue: Promise.resolve(),
      poll: null,
      dropped: false,
    };
  };

  const dropEntry = (accountId: string) => {
    const entry = entries.get(accountId);
    if (!entry) return;
    entry.dropped = true;
    entry.poll?.();
    entries.delete(accountId);
    channels.get(accountId)?.();
    channels.delete(accountId);
    for (const listener of keysListeners) listener(accountId, null);
  };

  const reconcile = (quiet = false) => {
    if (stopped) return;
    const credentials = options.credentials();
    const wanted = new Map(credentials.map((credential) => [credential.accountId, credential]));
    for (const [accountId, entry] of entries) {
      const credential = wanted.get(accountId);
      if (!credential || credential.token !== entry.credential.token || credential.apiUrl !== entry.credential.apiUrl) dropEntry(accountId);
    }
    for (const credential of credentials) {
      if (entries.has(credential.accountId)) continue;
      const entry = createEntry(credential);
      entries.set(credential.accountId, entry);
      channels.set(credential.accountId, options.openChannel(credential, (message) => {
        for (const listener of channelListeners) listener(credential.accountId, message);
        if (message.t === 'keys' || message.t === 'enrolment' || message.t === 'revoked' || message.t === 'open') void refreshEntry(entry);
      }));
      void refreshEntry(entry);
    }
    const syncing = syncAccountId();
    if (syncing !== lastSyncAccount) {
      lastSyncAccount = syncing;
      for (const entry of entries.values()) {
        for (const listener of keysListeners) listener(entry.credential.accountId, keyAccess(entry));
      }
    }
    if (!quiet) announce();
  };

  const entryOf = (accountId: string): Entry => {
    reconcile();
    const entry = entries.get(accountId);
    if (!entry) throw new KeysActionError('unknown_account', 404, 'This account is not signed in here');
    return entry;
  };

  const act = async <T>(entry: Entry, task: () => Promise<T>): Promise<T> => {
    const before = keyAccess(entry);
    try {
      return await serialize(entry, task);
    } catch (thrown) {
      const error = thrown instanceof Error ? thrown : new Error(String(thrown));
      if (error instanceof KeysActionError) throw error;
      const known = ceremonyErrorOf(error);
      if (known) throw new KeysActionError(known.code, 409, known.message);
      if (error instanceof KeysApiError) throw new KeysActionError(error.code === 'offline' ? 'unreachable' : error.code, error.code === 'offline' ? 502 : 409, error.message);
      throw error;
    } finally {
      notifyKeys(entry, before);
      announce();
    }
  };

  const liveDraft = (entry: Entry, kind: Draft['kind']) => {
    const draft = entry.draft;
    if (!draft || draft.kind !== kind) return null;
    if (now() - draft.at > DRAFT_TTL_MS) {
      entry.draft = null;
      return null;
    }
    return draft;
  };

  return {
    start() {
      if (!stopped) return;
      stopped = false;
      reconcile();
      stopStatusPoll = every(() => { void refresh(); }, STATUS_POLL_MS);
    },
    stop() {
      stopped = true;
      stopStatusPoll?.();
      stopStatusPoll = null;
      for (const accountId of [...entries.keys()]) dropEntry(accountId);
    },
    accountsChanged: () => reconcile(),
    async forget(accountId: string, deviceId: string) {
      const entry = entries.get(accountId);
      dropEntry(accountId);
      await entry?.queue;
      await options.forgetAccount(accountId, deviceId, accountKeyspace(accountId));
      announce();
    },
    status: () => {
      reconcile(true);
      return snapshot();
    },
    refresh,
    onChannel(listener: ChannelListener) {
      channelListeners.add(listener);
      return () => channelListeners.delete(listener);
    },
    onKeys(listener: KeysListener) {
      keysListeners.add(listener);
      for (const entry of entries.values()) listener(entry.credential.accountId, keyAccess(entry));
      return () => keysListeners.delete(listener);
    },
    keyAccess(accountId: string) {
      const entry = entries.get(accountId);
      return entry ? keyAccess(entry) : null;
    },
    async members(accountId: string, fresh = false): Promise<AccountMembers | null> {
      const entry = entries.get(accountId);
      if (!entry) return null;
      if (fresh) await refreshEntry(entry);
      const unlocked = entry.unlocked;
      if (!unlocked || (entry.keys !== 'ready' && entry.keys !== 'rotating')) return null;
      return {
        deviceId: entry.credential.deviceId, keyspace: unlocked.keyspace, incarnation: unlocked.incarnation,
        head: { seq: unlocked.head.head.seq, digest: unlocked.head.digest },
        devices: unlocked.head.head.devices.map(({ id, kind, encPub, signPub, revokedSeq }) => ({ id, kind, encPub, signPub, revoked: revokedSeq !== null })),
      };
    },
    async sign(accountId: string, message: Uint8Array): Promise<Uint8Array | null> {
      const entry = entries.get(accountId);
      if (!entry?.unlocked || (entry.keys !== 'ready' && entry.keys !== 'rotating')) return null;
      const keys = await entry.ctx.store.deviceKeys(false);
      return keys ? keys.sign(message) : null;
    },
    pageIdentity: (accountId: string) => identityOf(accountId),
    syncCredential: () => options.credentials()[0] ?? null,

    beginSetup: (accountId: string) => {
      const entry = entryOf(accountId);
      return act(entry, async () => {
        const existing = liveDraft(entry, 'setup');
        if (existing) return { kit: existing.kit };
        const prepared = await prepareSetup(entry.ctx);
        entry.draft = { kind: 'setup', kit: prepared.kit, publish: prepared.publish, at: now() };
        return { kit: prepared.kit };
      });
    },
    beginNewKit: (accountId: string) => {
      const entry = entryOf(accountId);
      return act(entry, async () => {
        if (entry.keys !== 'ready' || !entry.unlocked) throw new KeysActionError('not-ready', 409, 'Keys are not ready on this device');
        const existing = liveDraft(entry, 'new-kit');
        if (existing) return { kit: existing.kit };
        const material = await prepareNewKit();
        entry.draft = { kind: 'new-kit', kit: material.kit, material, at: now() };
        return { kit: material.kit };
      });
    },
    draft(accountId: string) {
      const entry = entryOf(accountId);
      const draft = entry.draft && (liveDraft(entry, entry.draft.kind));
      return draft ? { kind: draft.kind, kit: draft.kit } : null;
    },
    discardDraft(accountId: string) {
      const entry = entryOf(accountId);
      entry.draft = null;
      announce();
    },
    confirmDraft: (accountId: string, check: string) => {
      const entry = entryOf(accountId);
      return act(entry, async () => {
        const draft = entry.draft && liveDraft(entry, entry.draft.kind);
        if (!draft) throw new KeysActionError('no-draft', 410, 'The recovery kit expired; start again');
        if (!kitCheckMatches(draft.kit, check)) throw new KeysActionError('wrong-check', 400, 'Those are not the last four characters of the kit');
        if (draft.kind === 'setup') {
          entry.unlocked = await draft.publish();
        } else {
          if (!entry.unlocked) throw new KeysActionError('not-ready', 409, 'Keys are not ready on this device');
          entry.server = await entry.ctx.api.status();
          entry.unlocked = await unlock(entry.ctx);
          if (!options.buildCutovers) throw new KeysActionError('not-supported', 409, 'A new kit is made on a computer that syncs');
          entry.unlocked = await rotate(entry.ctx, entry.unlocked, { revocations: entry.server.revocations, newKit: draft.material }, options.buildCutovers(entry.credential, () => tokenOf(entry.credential)));
        }
        entry.draft = null;
        entry.server = await entry.ctx.api.status();
        entry.keys = 'ready';
      });
    },
    openInvitation: (accountId: string) => {
      const entry = entryOf(accountId);
      return act(entry, async () => {
        if (entry.keys !== 'ready' || !entry.unlocked) throw new KeysActionError('not-ready', 409, 'This device does not hold the account key');
        entry.invitation = { code: generateEnrolmentCode(), expiresAt: now() + INVITATION_TTL_MS, tried: new Set() };
        entry.joined = null;
        schedulePoll(entry);
      });
    },
    closeInvitation: (accountId: string) => {
      const entry = entryOf(accountId);
      return act(entry, async () => {
        entry.invitation = null;
      });
    },
    confirmMatchHere: (accountId: string) => {
      const entry = entryOf(accountId);
      return act(entry, async () => {
        await confirmMatchHere(entry.ctx);
        if (entry.enrolment) entry.enrolment = { ...entry.enrolment, matchConfirmed: true };
        await refreshOnce(entry);
      });
    },
    startEnrolment: (accountId: string, presetCode?: string) => {
      const entry = entryOf(accountId);
      return act(entry, async () => {
        const earlier = (await entry.ctx.store.read())?.pending;
        if (earlier?.type === 'enrol') {
          const progress = await checkEnrolment(entry.ctx, earlier);
          if (progress.state === 'done') {
            entry.unlocked = progress.unlocked;
            entry.server = await entry.ctx.api.status();
            entry.keys = 'ready';
            return null;
          }
        }
        const started = await startEnrolment(entry.ctx, presetCode);
        entry.enrolment = { ...started, match: null, matchConfirmed: false };
        entry.enrolmentEnded = null;
        entry.keys = 'waiting-approval';
        schedulePoll(entry);
        return started;
      });
    },
    cancelEnrolment: (accountId: string) => {
      const entry = entryOf(accountId);
      return act(entry, async () => {
        const pending = (await entry.ctx.store.read())?.pending;
        const progress = pending?.type === 'enrol' ? await cancelEnrolment(entry.ctx, pending) : null;
        entry.enrolment = null;
        if (progress?.state === 'done') {
          entry.unlocked = progress.unlocked;
          entry.server = await entry.ctx.api.status();
          entry.keys = 'ready';
          return;
        }
        entry.keys = 'needs-enrolment';
      });
    },
    approveEnrolment: (accountId: string, enrolmentId: string, code: string) => {
      const entry = entryOf(accountId);
      return act(entry, async () => {
        for (let attempt = 0; ; attempt++) {
          entry.server = await entry.ctx.api.status();
          if (!entry.unlocked || entry.unlocked.head.digest !== entry.server.head?.digest) entry.unlocked = await unlock(entry.ctx);
          await rotateIfWaiting(entry);
          const enrolment = entry.server.pendingEnrolments.find((pending) => pending.id === enrolmentId);
          if (!enrolment) throw new KeysActionError('enrolment-ended', 410, 'That request is no longer waiting');
          const devices = await entry.ctx.api.devices().catch(() => entry.accountDevices);
          entry.accountDevices = devices;
          try {
            const result = await approveEnrolment(entry.ctx, entry.unlocked, enrolment, code, devices.find((device) => device.id === enrolment.deviceId)?.kind);
            if (!result.ok) return { approved: false as const, attemptsLeft: result.attemptsLeft };
            entry.unlocked = result.unlocked;
            entry.server = await entry.ctx.api.status();
            return { approved: true as const };
          } catch (error) {
            if (!(error instanceof KeysApiError && error.code === 'head_changed') || attempt >= MAX_CEREMONY_RETRIES - 1) throw error;
          }
        }
      });
    },
    startMatch: (accountId: string, enrolmentId: string) => {
      const entry = entryOf(accountId);
      return act(entry, async () => {
        if (entry.keys !== 'ready' && entry.keys !== 'rotating') throw new KeysActionError('not-ready', 409, 'This device does not hold the account key');
        entry.server = await entry.ctx.api.status();
        const request = entry.server.pendingEnrolments.find((pending) => pending.id === enrolmentId);
        if (!request) throw new KeysActionError('enrolment-ended', 410, 'That request is no longer waiting');
        const pinned = pinRequest(request, randomBytes(ENROLMENT_SECRET_BYTES));
        if (!pinned) throw new KeysActionError('match-unsupported', 409, 'That device cannot compare codes; type its code instead');
        const outcome = await entry.ctx.api.challengeEnrolment(enrolmentId, toBase64Url(pinned.nonce));
        if (outcome === 'taken') throw new KeysActionError('match-elsewhere', 409, 'Another device is already confirming this request');
        entry.challenges.set(enrolmentId, pinned);
        entry.choices.delete(enrolmentId);
        entry.server = await entry.ctx.api.status();
        await prepareMatches(entry);
        schedulePoll(entry);
      });
    },
    confirmMatch: (accountId: string, enrolmentId: string, chosen: string) => {
      const entry = entryOf(accountId);
      return act(entry, async () => {
        const pinned = entry.challenges.get(enrolmentId);
        if (!pinned) throw new KeysActionError('match-not-started', 409, 'Start confirming this request first');
        for (let attempt = 0; ; attempt++) {
          entry.server = await entry.ctx.api.status();
          if (!entry.unlocked || entry.unlocked.head.digest !== entry.server.head?.digest) entry.unlocked = await unlock(entry.ctx);
          await rotateIfWaiting(entry);
          const enrolment = entry.server.pendingEnrolments.find((pending) => pending.id === enrolmentId);
          if (!enrolment) throw new KeysActionError('enrolment-ended', 410, 'That request is no longer waiting');
          const devices = await entry.ctx.api.devices().catch(() => entry.accountDevices);
          entry.accountDevices = devices;
          try {
            const result = await approveByMatch(entry.ctx, entry.unlocked, enrolment, pinned, chosen, devices.find((device) => device.id === enrolment.deviceId)?.kind);
            entry.challenges.delete(enrolmentId);
            entry.choices.delete(enrolmentId);
            if (!result.ok) return { approved: false as const, reason: result.reason };
            entry.unlocked = result.unlocked;
            entry.server = await entry.ctx.api.status();
            return { approved: true as const };
          } catch (error) {
            if (!(error instanceof KeysApiError && error.code === 'head_changed') || attempt >= MAX_CEREMONY_RETRIES - 1) throw error;
          }
        }
      });
    },
    denyEnrolment: (accountId: string, enrolmentId: string) => {
      const entry = entryOf(accountId);
      return act(entry, async () => {
        await entry.ctx.api.denyEnrolment(enrolmentId);
        entry.server = await entry.ctx.api.status();
      });
    },
    restore: (accountId: string, kit: string) => {
      const entry = entryOf(accountId);
      return act(entry, async () => {
        entry.unlocked = await restoreFromKit(entry.ctx, kit);
        entry.server = await entry.ctx.api.status();
        entry.keys = 'ready';
        entry.enrolment = null;
        await rotateIfWaiting(entry);
      });
    },
    rejoin: (accountId: string) => {
      const entry = entryOf(accountId);
      return act(entry, async () => {
        const state = await entry.ctx.store.read();
        if (state) {
          const { [entry.ctx.keyspace]: _old, ...keyspaces } = state.keyspaces;
          await entry.ctx.store.write({ ...state, keyspaces, pending: null });
        }
        entry.unlocked = null;
        await refreshOnce(entry);
      });
    },
  };
};

export type AccountKeysRuntime = ReturnType<typeof createAccountKeysRuntime>;
