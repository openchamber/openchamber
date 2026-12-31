import { binding } from '../../native.js';
import { isActiveClient, isAccountMachineIdentity } from '../../client-status.js';
import { hasRelayProvenance } from '../relay/provenance.js';
import { isMissingFileError } from '../shared/file-errors.js';
import { createKeyedSerializer } from '../shared/keyed-serializer.js';
import {
  DESKTOP_LOCAL_CLIENT_ID, desktopLocalClient, isDesktopLocalClientRequest, revokeDesktopLocalClient, trustedDesktopLocalClient,
} from './desktop-local-token.js';
import { markAccountAccessPending } from './client-connections.js';
import { CLIENT_POLICY_REFUSAL } from './client-policy.js';
import { hubServerIdOf, isClientKindAllowed } from './hub-clients.js';
import { constantTimeEqual, hasChmod, isStoredInput, isString, normalizeTimestamp, safeJsonParse } from './inputs.js';
import type { createRemoteClientAuthRuntime as Factory } from '../../../contracts/lib/client-auth/remote-clients.js';
import type { BearerRequest, ClientInput, RemoteClient, StoredClient, StoredInput } from './contracts.js';

export { isActiveClient, isAccountMachineIdentity };
type Defaults = { id(): string; now(): string };
type Metadata = Omit<StoredClient, 'id' | 'label' | 'tokenHash' | 'createdAt' | 'lastUsedAt' | 'revokedAt' | 'expiresAt' | 'usesRelay' | 'localOnly'>;
type Plan = { token: string; label: string; agentsOff: boolean; retained: StoredClient[]; orphans: StoredClient[]; replaced: string[] };
type Hooks = {
  desktop: string; trusted: typeof trustedDesktopLocalClient; active: typeof isActiveClient; mark: typeof markAccountAccessPending;
  machine: typeof isAccountMachineIdentity; pending(id: string): boolean; holds(id: string, proof: string | null): boolean;
  token(): string; refuses(kind: string): boolean; hubs(): boolean;
};
const record = binding<{
  (input: StoredInput, defaults: Defaults, timestamp: typeof normalizeTimestamp): StoredClient;
  (input: ClientInput): Metadata;
}>('account.clientRecord');
const view = binding<(client: StoredClient, hubId: typeof hubServerIdOf) => RemoteClient>('account.remoteView');
const usable = binding<(client: StoredClient, entries: StoredClient[], hooks: Hooks, request?: BearerRequest) => boolean>('account.remoteAccess');
const plan = binding<(client: Metadata, entries: StoredClient[], hooks: Hooks, input: ClientInput) =>
  Plan | 'account' | 'hub' | 'issuer'>('account.remotePlan');
const revoke = binding<(client: StoredClient, entries: StoredClient[], deny: boolean, hubId: typeof hubServerIdOf) =>
  StoredClient[]>('account.remoteRevoke');
const touch = binding<(client: StoredClient, transport: 'relay' | 'direct', now: number) => boolean>('account.remoteUsage');
const publicClient = (entry: StoredClient) => view(entry, hubServerIdOf);
const denied = (message: string, statusCode: number, code?: string) =>
  Object.assign(new Error(message), { statusCode }, code ? { code } : {});
export const createRemoteClientAuthRuntime: typeof Factory = ({
  fsPromises: fs, path, crypto, storePath: file, accountAccessHolds = () => true, accountAccessPending = () => false,
  accountHubsAllowed = () => true, refusesClientKind = () => false,
}) => {
  const serialize = createKeyedSerializer();
  const revoked = new Set<(id: string) => void>();
  const changed = new Set<() => void>();
  const defaults = { id: () => crypto.randomBytes(12).toString('hex'), now: () => new Date().toISOString() };
  const hash = (value: string) => crypto.createHash('sha256').update(value).digest('hex');
  const hooks: Hooks = {
    desktop: DESKTOP_LOCAL_CLIENT_ID, trusted: trustedDesktopLocalClient, active: isActiveClient, mark: markAccountAccessPending,
    machine: isAccountMachineIdentity, pending: id => accountAccessPending(id), holds: (id, proof) => accountAccessHolds(id, proof),
    token: () => `oc_client_${crypto.randomBytes(32).toString('base64url')}`, refuses: refusesClientKind, hubs: () => accountHubsAllowed(),
  };
  const normalize = (entries: StoredInput[]) => entries.map(input => record(input, defaults, normalizeTimestamp))
    .filter(client => client.tokenHash.length > 0);
  const read = async () => {
    try {
      const data = safeJsonParse(await fs.readFile(file, 'utf8'));
      return data && 'clients' in data && Array.isArray(data.clients) ? normalize(data.clients.filter(isStoredInput)) : [];
    } catch (error) {
      if (isMissingFileError(error)) return [];
      throw error;
    }
  };
  const save = async (entries: StoredClient[]) => {
    await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
    await fs.writeFile(file, JSON.stringify({ version: 1, clients: normalize(entries) }, null, 2), { mode: 0o600 });
    if (hasChmod(fs)) await fs.chmod?.(file, 0o600).catch(() => undefined);
  };
  const transaction = <T>(action: (entries: StoredClient[]) => Promise<T> | T) => serialize(file, async () => action(await read()));
  const notify = (entries: Pick<RemoteClient, 'id'>[]) => {
    for (const entry of entries) for (const listener of revoked) listener(entry.id);
  };
  return {
    accountHubsAllowed,
    async authenticateBearerToken(token, request) {
      if (!isString(token) || !token.startsWith('oc_client_')) return null;
      if (isDesktopLocalClientRequest(token, request)) {
        return { ok: true, clientId: DESKTOP_LOCAL_CLIENT_ID, sessionToken: DESKTOP_LOCAL_CLIENT_ID, client: desktopLocalClient() };
      }
      const transport = hasRelayProvenance(request) ? 'relay' : 'direct';
      const digest = hash(token);
      return transaction(async entries => {
        const client = entries.find(entry => !entry.revokedAt && constantTimeEqual(entry.tokenHash, digest, crypto));
        if (!client || !usable(client, entries, hooks, request)) return null;
        const now = Date.now();
        if (touch(client, transport, now)) {
          client.lastUsedAt = new Date(now).toISOString();
          await save(entries);
        }
        return { ok: true, clientId: client.id, sessionToken: client.id, client: publicClient(client), hubServerId: hubServerIdOf(client) };
      });
    },
    subscribeRevoked(listener) { revoked.add(listener); return () => { revoked.delete(listener); }; },
    async isClientUsable(id) {
      if (id === DESKTOP_LOCAL_CLIENT_ID) return trustedDesktopLocalClient() !== null;
      return transaction(entries => {
        const client = entries.find(entry => entry.id === id);
        return !!client && usable(client, entries, hooks);
      });
    },
    async createClient(input = {}) {
      const metadata = record(input);
      if (metadata.clientKind && refusesClientKind(metadata.clientKind)) {
        throw denied(CLIENT_POLICY_REFUSAL.error, 403, CLIENT_POLICY_REFUSAL.code);
      }
      if (!isClientKindAllowed(metadata.clientKind, metadata.dedupeKey, refusesClientKind)) {
        throw denied('This client kind or dedupe key is not allowed here', 400);
      }
      return transaction(async entries => {
        const result = plan(metadata, entries, hooks, input);
        if (result === 'account') throw denied('Account access was revoked on this computer', 403, 'account_access_revoked');
        if (result === 'hub') throw denied('Hub access was revoked on this computer', 403, 'account_access_revoked');
        if (result === 'issuer') throw denied("Another device holds this credential; only it or this server's owner may replace it", 403);
        const client: StoredClient = {
          id: defaults.id(), label: result.label, tokenHash: hash(result.token), createdAt: defaults.now(), lastUsedAt: null, revokedAt: null,
          expiresAt: normalizeTimestamp(isString(input.expiresAt) ? input.expiresAt : null), ...metadata,
          usesRelay: input.usesRelay === true, localOnly: input.localOnly === true, agentsOff: result.agentsOff,
        };
        for (const entry of result.orphans) entry.revokedAt = defaults.now();
        await save([...result.retained, client]);
        notify(result.orphans);
        return { client: publicClient(client), token: result.token, replacedClientIds: result.replaced };
      });
    },
    listClients: include => transaction(entries => entries.map(entry => {
      const client = publicClient(entry);
      if (include) client.usable = usable(entry, entries, hooks);
      return client;
    })),
    hasActiveRelayClients: () => transaction(entries => entries.some(entry =>
      (entry.usesRelay || entry.lastTransport === 'relay') && !entry.accountId && entry.authMethod !== 'account-grant' && isActiveClient(entry))),
    purgeRevokedClients: () => transaction(async entries => {
      const kept = entries.filter(entry => !entry.revokedAt || entry.denyAccountAccess || entry.denyHubAccess);
      if (kept.length !== entries.length) await save(kept);
      return { purged: entries.length - kept.length };
    }),
    async revokeClient(id, deny = false) {
      if (!isString(id) || !id.trim()) return { revoked: false };
      return transaction(async entries => {
        const desktop = id === DESKTOP_LOCAL_CLIENT_ID && revokeDesktopLocalClient();
        if (desktop) {
          const children = entries.filter(entry => entry.issuedBy === id && !entry.revokedAt);
          for (const child of children) child.revokedAt = desktop.revokedAt;
          if (children.length) await save(entries);
          notify([...children, desktop]);
          return { revoked: true, client: desktop };
        }
        const client = entries.find(entry => entry.id === id);
        if (!client) return { revoked: false };
        const ended = revoke(client, entries, deny, hubServerIdOf);
        for (const entry of ended) entry.revokedAt ||= defaults.now();
        await save(entries);
        notify(ended);
        return { revoked: true, client: publicClient(client) };
      });
    },
    async setAgentsOff(id, off) {
      const client = await transaction(async entries => {
        const hub = entries.find(entry => entry.id === id);
        if (!hub || !hubServerIdOf(hub)) return null;
        for (const entry of entries) if (entry.dedupeKey === hub.dedupeKey) entry.agentsOff = off;
        await save(entries);
        return publicClient(hub);
      });
      if (client) for (const listener of changed) listener();
      return client;
    },
    async hubsWithAgentsOff() {
      const entries = await serialize(file, read);
      return [...new Set(entries.flatMap(entry => entry.agentsOff && isActiveClient(entry) ? hubServerIdOf(entry) ?? [] : []))];
    },
    subscribeAgentsOff(listener) { changed.add(listener); return () => { changed.delete(listener); }; },
  };
};
