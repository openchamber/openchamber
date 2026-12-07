import type { BearerRequest, ClientInput, ClientStore, CreatedClient, RemoteClient, RemoteClientDependencies, StoredClient, StoredInput } from './contracts.js';
import { hasRelayProvenance } from '../relay/provenance.js';
import { DESKTOP_LOCAL_CLIENT_ID, desktopLocalClient, isDesktopLocalClientRequest, revokeDesktopLocalClient, trustedDesktopLocalClient } from './desktop-local-token.js';
import { markAccountAccessPending } from './client-connections.js';
import { hasChmod, isInputArray, isMissingFile, isStoreInput, isStoredInput, isString } from './inputs.js';
import { HUB_CLIENT_KIND, hubServerIdOf, isClientKindAllowed, isPersonAccountDeviceKind } from './hub-clients.js';

const STORE_VERSION = 1;
const TOKEN_PREFIX = 'oc_client_';
const TOKEN_BYTES = 32;
const MAX_LABEL_LENGTH = 80;
const LAST_USED_WRITE_INTERVAL_MS = 60_000;

const normalizeLabel = (value: string | null | undefined) => {
  if (value == null) return 'Remote client';
  const trimmed = value.trim();
  if (!trimmed) return 'Remote client';
  return trimmed.length > MAX_LABEL_LENGTH ? trimmed.slice(0, MAX_LABEL_LENGTH) : trimmed;
};

const normalizeTimestamp = (value: string | null | undefined) => {
  if (value == null) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const time = Date.parse(trimmed);
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
};

const normalizeOptionalString = (value: string | null | undefined) => {
  if (value == null) return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
};

const normalizeMetadata = (client: ClientInput) => ({
  authMethod: normalizeOptionalString(isString(client.authMethod) ? client.authMethod : null),
  pairingId: normalizeOptionalString(isString(client.pairingId) ? client.pairingId : null),
  deviceName: normalizeOptionalString(isString(client.deviceName) ? client.deviceName : null),
  devicePlatform: normalizeOptionalString(isString(client.devicePlatform) ? client.devicePlatform : null),
  deviceModel: normalizeOptionalString(isString(client.deviceModel) ? client.deviceModel : null),
  appVersion: normalizeOptionalString(isString(client.appVersion) ? client.appVersion : null),
  accountId: normalizeOptionalString(isString(client.accountId) ? client.accountId : null),
  accountDeviceId: normalizeOptionalString(isString(client.accountDeviceId) ? client.accountDeviceId : null),
  accountDeviceKind: normalizeOptionalString(isString(client.accountDeviceKind) ? client.accountDeviceKind : null),
  proofDeviceId: normalizeOptionalString(isString(client.proofDeviceId) ? client.proofDeviceId : null),
});

const safeJsonParse = (raw: string) => {
  try {
    const payload: unknown = JSON.parse(raw);
    return isStoreInput(payload) ? payload : null;
  } catch {
    return null;
  }
};

const constantTimeEqual = (left: string, right: string, crypto: RemoteClientDependencies['crypto']) => {
  const leftBuffer = Buffer.from(left, 'hex');
  const rightBuffer = Buffer.from(right, 'hex');
  if (leftBuffer.length !== rightBuffer.length) return false;
  return crypto.timingSafeEqual(leftBuffer, rightBuffer);
};

export const isActiveClient = (client: Pick<RemoteClient, 'revokedAt' | 'expiresAt'>, now = Date.now()) => {
  if (client.revokedAt) return false;
  const expires = Date.parse(client.expiresAt || '');
  return !Number.isFinite(expires) || expires > now;
};

const isAuthorized = (client: StoredClient, clients: readonly StoredClient[]) => {
  if (!isActiveClient(client)) return false;
  if (!client.issuedBy) return true;
  if (client.issuedBy === DESKTOP_LOCAL_CLIENT_ID) return trustedDesktopLocalClient() !== null;
  const issuer = clients.find((entry) => entry.id === client.issuedBy);
  return issuer !== undefined && isActiveClient(issuer);
};

const isAccountHubClient = (client: Pick<RemoteClient, 'clientKind' | 'authMethod'>) => client.clientKind === HUB_CLIENT_KIND && client.authMethod === 'account-grant';
type AccountAccessIdentity = Pick<RemoteClient, 'clientKind' | 'authMethod' | 'accountId' | 'proofDeviceId'>;
const accountAccessScopeOf = (client: AccountAccessIdentity) => isAccountHubClient(client) ? 'hub' : 'window';
const deniesAccountAccess = (denial: StoredClient, client: AccountAccessIdentity) =>
  denial.denyAccountAccess && client.accountId && client.proofDeviceId
  && denial.accountId === client.accountId && denial.proofDeviceId === client.proofDeviceId
  && (denial.denyAccountAccessScope === undefined || denial.denyAccountAccessScope === accountAccessScopeOf(client));

const accountAccessIdentityOf = (client: AccountAccessIdentity & Pick<RemoteClient, 'issuedBy'>, clients: readonly StoredClient[]): AccountAccessIdentity => {
  if (client.accountId || !client.issuedBy || !isAccountHubClient(client)) return client;
  const issuer = clients.find((entry) => entry.id === client.issuedBy);
  return issuer ? { ...client, accountId: issuer.accountId, proofDeviceId: issuer.proofDeviceId } : client;
};

type AccountMachineIdentity = Pick<RemoteClient, 'clientKind' | 'authMethod' | 'accountDeviceKind' | 'accountId' | 'proofDeviceId'>;
type ClientAuthentication = { ok: boolean; clientId: string; sessionToken: string; client?: RemoteClient; hubServerId?: string | null };

export const isAccountMachineIdentity = (client: AccountMachineIdentity) => client.authMethod === 'account-grant'
  && (isAccountHubClient(client) || !isPersonAccountDeviceKind(client.accountDeviceKind ?? null));

export const createRemoteClientAuthRuntime = ({ fsPromises, path, crypto, storePath, accountAccessHolds = () => true, accountAccessPending = () => false, accountHubsAllowed = () => true, readAccountDeviceKinds, refusesClientKind = () => false }: RemoteClientDependencies & { refusesClientKind?: (kind: string) => boolean }) => {
  const pendingDeviceKinds = new Map<string, Promise<ReadonlyMap<string, string>>>();
  const accountDeviceKindOf = async (client: AccountMachineIdentity) => {
    if (client.accountDeviceKind || !client.accountId || !client.proofDeviceId || !readAccountDeviceKinds) return client.accountDeviceKind ?? null;
    const accountId = client.accountId;
    const request = pendingDeviceKinds.get(accountId) ?? readAccountDeviceKinds(accountId).finally(() => pendingDeviceKinds.delete(accountId));
    pendingDeviceKinds.set(accountId, request);
    return (await request).get(client.proofDeviceId) ?? null;
  };
  const isAccountMachineClient = async (client: AccountMachineIdentity) => {
    if (client.authMethod !== 'account-grant') return false;
    if (isAccountHubClient(client)) return true;
    return !isPersonAccountDeviceKind(await accountDeviceKindOf(client));
  };
  const violatesKindPolicy = (client: StoredClient) => Boolean(client.clientKind && refusesClientKind(client.clientKind));
  const refused = async (client: StoredClient) => violatesKindPolicy(client) || (!accountHubsAllowed() && await isAccountMachineClient(client));
  const hashToken = (token: string) => crypto.createHash('sha256').update(token).digest('hex');
  const nowIso = () => new Date().toISOString();
  const generateId = () => crypto.randomBytes(12).toString('hex');
  const generateToken = () => `${TOKEN_PREFIX}${crypto.randomBytes(TOKEN_BYTES).toString('base64url')}`;
  let storeMutationQueue = Promise.resolve();
  const revokedListeners = new Set<(clientId: string) => void>();

  const withStoreMutation = async <T>(fn: () => Promise<T>): Promise<T> => {
    const previous = storeMutationQueue;
    let release: () => void = () => {};
    storeMutationQueue = new Promise((resolve) => {
      release = resolve;
    });
    await previous;
    try {
      return await fn();
    } finally {
      release();
    }
  };

  const normalizeStore = (payload: ReturnType<typeof safeJsonParse>): ClientStore => ({
    version: STORE_VERSION,
    clients: isInputArray(payload?.clients)
      ? payload.clients
        .filter(isStoredInput)
        .map((client: StoredInput): StoredClient => ({
          id: isString(client.id) ? client.id : generateId(),
          label: normalizeLabel(isString(client.label) ? client.label : null),
          tokenHash: isString(client.tokenHash) ? client.tokenHash : '',
          createdAt: isString(client.createdAt) ? client.createdAt : nowIso(),
          lastUsedAt: isString(client.lastUsedAt) ? client.lastUsedAt : null,
          revokedAt: isString(client.revokedAt) ? client.revokedAt : null,
          expiresAt: normalizeTimestamp(isString(client.expiresAt) ? client.expiresAt : null),
          clientKind: normalizeOptionalString(isString(client.clientKind) ? client.clientKind : null),
          dedupeKey: normalizeOptionalString(isString(client.dedupeKey) ? client.dedupeKey : null),
          issuedBy: normalizeOptionalString(isString(client.issuedBy) ? client.issuedBy : null),
          denyAccountAccess: client.denyAccountAccess === true,
          denyAccountAccessScope: client.denyAccountAccessScope === 'hub' || client.denyAccountAccessScope === 'window' ? client.denyAccountAccessScope : undefined,
          denyHubAccess: client.denyHubAccess === true,
          usesRelay: client.usesRelay === true,
          localOnly: client.localOnly === true,
          lastTransport: client.lastTransport === 'relay' || client.lastTransport === 'direct' ? client.lastTransport : null,
          ...normalizeMetadata(client),
        }))
        .filter((client) => client.tokenHash.length > 0)
      : [],
  });

  const readStore = async () => {
    try {
      const raw = await fsPromises.readFile(storePath, 'utf8');
      return normalizeStore(safeJsonParse(raw));
    } catch (error) {
      if (isMissingFile(error)) return normalizeStore(null);
      throw error;
    }
  };

  const writeStore = async (store: ClientStore) => {
    await fsPromises.mkdir(path.dirname(storePath), { recursive: true, mode: 0o700 });
    await fsPromises.writeFile(storePath, JSON.stringify(normalizeStore(store), null, 2), { mode: 0o600 });
    if (hasChmod(fsPromises)) {
      await fsPromises.chmod(storePath, 0o600).catch(() => {});
    }
  };

  const publicClient = (client: StoredClient): RemoteClient => ({
    id: client.id,
    label: client.label,
    createdAt: client.createdAt,
    lastUsedAt: client.lastUsedAt,
    revokedAt: client.revokedAt,
    expiresAt: client.expiresAt,
    clientKind: client.clientKind,
    authMethod: client.authMethod,
    pairingId: client.pairingId,
    deviceName: client.deviceName,
    devicePlatform: client.devicePlatform,
    deviceModel: client.deviceModel,
    appVersion: client.appVersion,
    usesRelay: client.usesRelay === true,
    localOnly: client.localOnly === true,
    lastTransport: client.lastTransport ?? null,
    accountId: client.accountId,
    accountDeviceId: client.accountDeviceId,
    accountDeviceKind: client.accountDeviceKind ?? null,
    proofDeviceId: client.proofDeviceId,
    issuedBy: client.issuedBy,
  });

  const accountAccessDenied = (client: AccountAccessIdentity, clients: readonly StoredClient[]) =>
    Boolean(client.accountId && client.proofDeviceId && clients.some((entry) => deniesAccountAccess(entry, client)));

  const canUseAccount = (client: StoredClient, clients: readonly StoredClient[]) =>
    !accountAccessDenied(accountAccessIdentityOf(client, clients), clients)
    && (!client.accountId || accountAccessHolds(client.accountId, client.proofDeviceId));

  const listClients = async (includeUsability = false) => {
    return withStoreMutation(async () => {
      const store = await readStore();
      return Promise.all(store.clients.map(async (client) => {
        const result = publicClient(client);
        if (includeUsability) result.usable = isAuthorized(client, store.clients) && canUseAccount(client, store.clients) && !await refused(client);
        return result;
      }));
    });
  };

  const hasActiveRelayClients = async () => {
    return withStoreMutation(async () => {
      const store = await readStore();
      return store.clients.some((client) =>
        (client.usesRelay === true || client.lastTransport === 'relay') && !client.accountId && client.authMethod !== 'account-grant' && isActiveClient(client));
    });
  };

  const createClient = async ({
    label,
    fallbackLabel,
    expiresAt,
    clientKind,
    dedupeKey,
    authMethod,
    pairingId,
    deviceName,
    devicePlatform,
    deviceModel,
    appVersion,
    usesRelay,
    localOnly,
    accountId,
    accountDeviceId,
    accountDeviceKind,
    proofDeviceId,
    issuedBy,
  }: ClientInput = {}): Promise<CreatedClient> => {
    const normalizedKind = normalizeOptionalString(isString(clientKind) ? clientKind : null);
    const requestedDedupeKey = normalizeOptionalString(isString(dedupeKey) ? dedupeKey : null);
    if (!isClientKindAllowed(normalizedKind, requestedDedupeKey, refusesClientKind)) {
      throw Object.assign(new Error('This client kind or dedupe key is not allowed here'), { statusCode: 400 });
    }
    const metadata = normalizeMetadata({ authMethod, pairingId, deviceName, devicePlatform, deviceModel, appVersion, accountId, accountDeviceId, accountDeviceKind, proofDeviceId });
    const accountHub = normalizedKind === HUB_CLIENT_KIND && metadata.authMethod === 'account-grant';
    const issuer = normalizeOptionalString(isString(issuedBy) ? issuedBy : null);
    return withStoreMutation(async () => {
      const store = await readStore();
      const access = accountAccessIdentityOf({ ...metadata, clientKind: normalizedKind, issuedBy: issuer }, store.clients);
      if (accountAccessDenied(access, store.clients)) {
        throw Object.assign(new Error('Account access was revoked on this computer'), { statusCode: 403, code: 'account_access_revoked' });
      }
      const hubDenials = normalizedKind === HUB_CLIENT_KIND
        ? store.clients.filter((entry) => entry.denyHubAccess && entry.dedupeKey === requestedDedupeKey)
        : [];
      if (hubDenials.length > 0 && (metadata.authMethod !== 'pairing' || !metadata.pairingId || issuer)) {
        throw Object.assign(new Error('Hub access was revoked on this computer'), { statusCode: 403, code: 'account_access_revoked' });
      }
      const token = generateToken();
      const replaces = (entry: StoredClient) => entry.dedupeKey === requestedDedupeKey && isAccountHubClient(entry) === accountHub && !entry.denyAccountAccess;
      const existing = requestedDedupeKey ? store.clients.find(replaces) : null;
      if (issuer && existing && isAuthorized(existing, store.clients) && existing.issuedBy !== issuer) {
        throw Object.assign(new Error('Another device holds this credential; only it or this server\'s owner may replace it'), { statusCode: 403 });
      }
      const client: StoredClient = {
        id: generateId(),
        label: normalizeLabel(normalizeOptionalString(isString(label) ? label : null) || existing?.label || (isString(fallbackLabel) ? fallbackLabel : null)),
        tokenHash: hashToken(token),
        createdAt: nowIso(),
        lastUsedAt: null,
        revokedAt: null,
        expiresAt: normalizeTimestamp(isString(expiresAt) ? expiresAt : null),
        clientKind: normalizedKind,
        dedupeKey: requestedDedupeKey,
        issuedBy: issuer,
        ...metadata,
        usesRelay: usesRelay === true,
        localOnly: localOnly === true,
      };
      const previousClients = store.clients;
      for (const denial of hubDenials) denial.denyHubAccess = false;
      if (requestedDedupeKey) {
        store.clients = store.clients.filter((entry) => !replaces(entry));
        if (client.clientKind && client.clientKind !== HUB_CLIENT_KIND) {
          store.clients = store.clients.filter((entry) =>
            !(entry.label === client.label && !entry.clientKind && !entry.dedupeKey));
        }
      }
      const replacedClientIds = previousClients.filter((entry) => !store.clients.includes(entry)).map((entry) => entry.id);
      const orphaned = store.clients.filter((entry) => entry.issuedBy && replacedClientIds.includes(entry.issuedBy) && !entry.revokedAt);
      for (const entry of orphaned) entry.revokedAt = nowIso();
      store.clients.push(client);
      await writeStore(store);
      for (const entry of orphaned) for (const listener of revokedListeners) listener(entry.id);
      return { client: publicClient(client), token, replacedClientIds };
    });
  };

  const revokeClient = async (id: string | null | undefined, denyAccess = false) => {
    if (!isString(id) || id.trim().length === 0) {
      return { revoked: false };
    }
    return withStoreMutation(async () => {
      const store = await readStore();
      const localDesktop = id === DESKTOP_LOCAL_CLIENT_ID ? revokeDesktopLocalClient() : null;
      const client = store.clients.find((entry) => entry.id === id);
      if (localDesktop) {
        const issued = store.clients.filter((entry) => entry.issuedBy === id && !entry.revokedAt);
        for (const entry of issued) entry.revokedAt = localDesktop.revokedAt;
        if (issued.length > 0) await writeStore(store);
        for (const entry of issued) for (const listener of revokedListeners) listener(entry.id);
        for (const listener of revokedListeners) listener(id);
        return { revoked: true, client: localDesktop };
      }
      if (!client) return { revoked: false };
      if (denyAccess && hubServerIdOf(client)) client.denyHubAccess = true;
      if (denyAccess && !client.denyAccountAccess) {
        const access = accountAccessIdentityOf(client, store.clients);
        if (access.accountId && access.proofDeviceId) {
          client.accountId = access.accountId;
          client.proofDeviceId = access.proofDeviceId;
          client.denyAccountAccess = true;
          client.denyAccountAccessScope = accountAccessScopeOf(access);
        }
      }
      const sameAccess = store.clients.filter((entry) => entry.id === client.id || (client.denyAccountAccess
        && deniesAccountAccess(client, accountAccessIdentityOf(entry, store.clients))));
      const ended = [...sameAccess, ...store.clients.filter((entry) => sameAccess.some((issuer) => entry.issuedBy === issuer.id))];
      for (const entry of ended) if (!entry.revokedAt) entry.revokedAt = nowIso();
      await writeStore(store);
      for (const entry of ended) for (const listener of revokedListeners) listener(entry.id);
      return { revoked: true, client: publicClient(client) };
    });
  };

  const purgeRevokedClients = async () => {
    return withStoreMutation(async () => {
      const store = await readStore();
      const before = store.clients.length;
      store.clients = store.clients.filter((entry) => !entry.revokedAt || entry.denyAccountAccess || entry.denyHubAccess);
      const purged = before - store.clients.length;
      if (purged > 0) {
        await writeStore(store);
      }
      return { purged };
    });
  };

  const authenticateBearerToken = async (token: string | null | undefined, req?: BearerRequest): Promise<ClientAuthentication | null> => {
    if (!isString(token) || !token.startsWith(TOKEN_PREFIX)) {
      return null;
    }
    if (isDesktopLocalClientRequest(token, req)) return { ok: true, clientId: DESKTOP_LOCAL_CLIENT_ID, sessionToken: DESKTOP_LOCAL_CLIENT_ID, client: desktopLocalClient() };
    const transport = hasRelayProvenance(req) ? 'relay' : 'direct';
    const tokenHash = hashToken(token);
    const authenticate = (verifiedKind?: string | null) => withStoreMutation(async (): Promise<ClientAuthentication | { legacyClient: AccountMachineIdentity } | null> => {
      const store = await readStore();
      const client = store.clients.find((entry) => !entry.revokedAt && constantTimeEqual(entry.tokenHash, tokenHash, crypto));
      if (!client || !isAuthorized(client, store.clients)) return null;
      if (!canUseAccount(client, store.clients)) {
        if (req && client.accountId && accountAccessPending(client.accountId) && !accountAccessDenied(client, store.clients)) markAccountAccessPending(req);
        return null;
      }
      if (violatesKindPolicy(client)) return null;
      const legacy = client.authMethod === 'account-grant' && !isAccountHubClient(client) && !client.accountDeviceKind;
      if (legacy && verifiedKind === undefined && readAccountDeviceKinds && client.accountId && client.proofDeviceId) {
        return { legacyClient: client };
      }
      const learnedKind = Boolean(legacy && verifiedKind);
      if (legacy && verifiedKind) client.accountDeviceKind = verifiedKind;
      if (!accountHubsAllowed() && isAccountMachineIdentity(client)) {
        if (learnedKind) await writeStore(store);
        return null;
      }
      const now = Date.now();
      const lastUsedAt = Date.parse(client.lastUsedAt || '');
      const healUsesRelay = transport === 'relay' && (client.usesRelay !== true || client.localOnly === true);
      if (healUsesRelay) {
        client.usesRelay = true;
        client.localOnly = false;
      }
      const recordUsage = healUsesRelay || !Number.isFinite(lastUsedAt) || now - lastUsedAt >= LAST_USED_WRITE_INTERVAL_MS || client.lastTransport !== transport;
      if (recordUsage) {
        client.lastUsedAt = new Date(now).toISOString();
        client.lastTransport = transport;
      }
      if (recordUsage || learnedKind) await writeStore(store);
      return { ok: true, clientId: client.id, sessionToken: client.id, client: publicClient(client), hubServerId: hubServerIdOf(client) };
    });
    const result = await authenticate();
    if (!result || !('legacyClient' in result)) return result;
    const resolved = await authenticate(await accountDeviceKindOf(result.legacyClient));
    return resolved && !('legacyClient' in resolved) ? resolved : null;
  };

  const subscribeRevoked = (listener: (clientId: string) => void) => {
    revokedListeners.add(listener);
    return () => {
      revokedListeners.delete(listener);
    };
  };

  const isClientUsable = async (id: string) => {
    if (id === DESKTOP_LOCAL_CLIENT_ID) return trustedDesktopLocalClient() !== null;
    return withStoreMutation(async () => {
      const { clients } = await readStore();
      const client = clients.find((entry) => entry.id === id);
      return client !== undefined && isAuthorized(client, clients) && canUseAccount(client, clients) && !await refused(client);
    });
  };

  return {
    accountHubsAllowed,
    isAccountMachineClient,
    authenticateBearerToken,
    subscribeRevoked,
    isClientUsable,
    createClient,
    listClients,
    hasActiveRelayClients,
    purgeRevokedClients,
    revokeClient,
  };
};
