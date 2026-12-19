
import { OpenCode } from '@opencode/client';
import type { CredentialCreateInput, CredentialEntry, CredentialOAuth, CredentialValue, IntegrationInfo, JsonValue, ProviderInfo, UsageLimitsInfo } from '@opencode/client';
import { z } from 'zod';
import { LOCATION_PLUGINS_NOT_READY, waitForLocationPlugins } from './location-plugins.js';

export type LegacyAuthEntry =
  | { type: 'api'; key: string; label?: string; metadata?: { [key: string]: JsonValue } }
  | { type: 'oauth'; access: string | undefined; refresh: string | undefined; expires: number | undefined; label?: string; methodID?: string; accountId?: string; apiEndpoint?: string; enterpriseUrl?: string; server?: string; orgID?: string };
export type LegacyAuthFile = Record<string, LegacyAuthEntry>;

type Metadata = NonNullable<CredentialOAuth['metadata']>;
type OAuthCreateInput = Omit<CredentialCreateInput, 'value'> & {
  value: Omit<Extract<CredentialCreateInput['value'], { type: 'oauth' }>, 'metadata'> & { metadata?: Metadata | undefined };
};
type OAuthEntry = CredentialEntry & { value: CredentialOAuth };
interface CreateCredential {
  (input: OAuthCreateInput): Promise<OAuthEntry>;
  (input: CredentialCreateInput): Promise<CredentialEntry>;
}
export interface CredentialSource {
  list: () => Promise<CredentialEntry[]>;
  create?: CreateCredential;
  remove?: (credentialID: string) => Promise<void>;
  connectionId?: () => string;
  listEnvironmentKeys?: () => Promise<Record<string, string>>;
  launchEnvironment?: () => NodeJS.ProcessEnv | null;
  listProviders?: () => Promise<ProviderInfo[]>;
  readUsageLimits?: () => Promise<UsageLimitsInfo | null>;
}

interface CredentialConnection {
  buildOpenCodeUrl: (path: string, prefix?: string) => string;
  getOpenCodeAuthHeaders: () => Record<string, string>;
  getLaunchEnvironment?: () => NodeJS.ProcessEnv | null;
  getDefaultDirectory?: () => string | null | Promise<string | null>;
}

let source: CredentialSource | null = null;

export function configureOpenCodeCredentials(next: CredentialSource | null) {
  source = next ?? null;
}

export const projectEnvironmentKeys = (integrations: IntegrationInfo[], environment: NodeJS.ProcessEnv) => {
  const result: Record<string, string> = {};
  for (const integration of integrations) {
    for (const connection of integration.connections) {
      if (connection.type !== 'env' || integration.id in result) continue;
      const key = (environment[connection.name] ?? '').trim();
      if (key) result[integration.id] = key;
    }
  }
  return result;
};

export const openCodeCredentialSource = ({
  buildOpenCodeUrl,
  getOpenCodeAuthHeaders,
  getLaunchEnvironment = () => null,
  getDefaultDirectory = () => null,
}: CredentialConnection) => {
  const client = (directory: string | null = null) => {
    const headers = { ...getOpenCodeAuthHeaders() };
    if (directory) headers['x-opencode-directory'] = encodeURIComponent(directory);
    return OpenCode.make({ baseUrl: buildOpenCodeUrl('', '').replace(/\/+$/, ''), headers });
  };
  function create(input: OAuthCreateInput): Promise<OAuthEntry>;
  function create(input: CredentialCreateInput): Promise<CredentialEntry>;
  function create(input: CredentialCreateInput | OAuthCreateInput): Promise<CredentialEntry> {
    const credential = client().credential;
    if (input.value.type !== 'oauth') return credential.create({ ...input, value: input.value });
    const { metadata, ...value } = input.value;
    return credential.create({ ...input, value: metadata === undefined ? value : { ...value, metadata } });
  }
  return {
    list: () => client().credential.list(),
    create,
    remove: (credentialID: string) => client().credential.remove({ credentialID }),
    connectionId: () => buildOpenCodeUrl('', '').replace(/\/+$/, ''),
    launchEnvironment: getLaunchEnvironment,
    listEnvironmentKeys: async () => {
      const environment = getLaunchEnvironment();
      if (!environment) return {};
      const { data } = await client(await getDefaultDirectory()).integration.list();
      return projectEnvironmentKeys(data, environment);
    },
    listProviders: async () => {
      const location = client(await getDefaultDirectory());
      if (!(await waitForLocationPlugins(location))) throw new Error(LOCATION_PLUGINS_NOT_READY);
      return (await location.provider.list()).data;
    },
    readUsageLimits: async () => (await client(await getDefaultDirectory()).experimental.usage.limits()).data,
  };
};

const metadataString = z.string();
const credentialLabel = z.string().trim().min(1);

type ProjectableCredential = CredentialValue & Pick<Partial<CredentialOAuth>, 'access' | 'refresh' | 'expires'>;
const projectCredentialValue = (value: ProjectableCredential): LegacyAuthEntry => {
  if (value.type === 'key') {
    return value.metadata ? { type: 'api', key: value.key, metadata: value.metadata } : { type: 'api', key: value.key };
  }
  const entry: Extract<LegacyAuthEntry, { type: 'oauth' }> = { type: 'oauth', access: value.access, refresh: value.refresh, expires: value.expires };
  if (value.type === 'oauth') entry.methodID = value.methodID;
  const accountId = metadataString.safeParse(value.metadata?.accountID).data;
  const apiEndpoint = metadataString.safeParse(value.metadata?.apiEndpoint).data;
  const enterpriseUrl = metadataString.safeParse(value.metadata?.enterpriseUrl).data;
  const server = metadataString.safeParse(value.metadata?.server).data;
  const orgID = metadataString.safeParse(value.metadata?.orgID).data;
  if (accountId !== undefined) entry.accountId = accountId;
  if (apiEndpoint !== undefined) entry.apiEndpoint = apiEndpoint;
  if (enterpriseUrl !== undefined) entry.enterpriseUrl = enterpriseUrl;
  if (server !== undefined) entry.server = server;
  if (orgID !== undefined) entry.orgID = orgID;
  return entry;
};

export const projectCredentialEntries = (entries: CredentialEntry[]) => {
  const result: LegacyAuthFile = {};
  for (const entry of entries) {
    if (entry.active) {
      const label = credentialLabel.safeParse(entry.label).data;
      const projected = projectCredentialValue(entry.value);
      if (label !== undefined) projected.label = label;
      result[entry.integrationID] = projected;
    }
  }
  return result;
};

const readStored = async (current: CredentialSource) => projectCredentialEntries(await current.list());

const readWithEnvironment = async (current: CredentialSource) => {
  const noEnvironment: Record<string, string> = {};
  const [stored, environmentKeys] = await Promise.all([
    readStored(current),
    current.listEnvironmentKeys ? current.listEnvironmentKeys() : noEnvironment,
  ]);
  const result: LegacyAuthFile = {};
  for (const [integrationID, key] of Object.entries(environmentKeys)) result[integrationID] = { type: 'api', key };
  return { ...result, ...stored };
};

export interface KeyCredential {
  key: string;
  credentialID?: string;
}

const readKeyCredentialsFrom = async (current: CredentialSource) => {
  const noEnvironment: Record<string, string> = {};
  const [entries, environmentKeys] = await Promise.all([
    current.list(),
    current.listEnvironmentKeys ? current.listEnvironmentKeys() : noEnvironment,
  ]);
  const result: Record<string, KeyCredential> = {};
  for (const [integrationID, key] of Object.entries(environmentKeys)) result[integrationID] = { key };
  for (const entry of entries) {
    if (!entry.active) continue;
    if (entry.value.type === 'key') result[entry.integrationID] = { key: entry.value.key, credentialID: entry.id };
    else delete result[entry.integrationID];
  }
  return result;
};

const coalesce = <Result>() => {
  let pending: Promise<Result> | null = null;
  return (read: (current: CredentialSource) => Promise<Result>) => {
    if (!pending) {
      const current = source;
      pending = (current ? read(current) : Promise.reject(new Error('OpenCode is not connected yet')))
        .finally(() => {
          pending = null;
        });
    }
    return pending;
  };
};

const sharedRead = coalesce<LegacyAuthFile>();
const sharedStoredRead = coalesce<LegacyAuthFile>();
const sharedLoginRead = coalesce<Record<string, StoredLogin>>();
const sharedKeyRead = coalesce<Record<string, KeyCredential>>();

export interface StoredLogin {
  methodID: string;
  access: string;
  expires: number;
  metadata: Metadata;
}
export interface StoredCredential {
  id: string;
  integrationID: string;
  label: string;
  active: boolean;
  methodID: string;
  refresh: string;
  expires: number;
  metadata: Metadata;
}
export interface RenewedCredential {
  credentialID: string;
  login: StoredLogin;
}
export interface ExchangedLogin {
  access: string;
  refresh: string;
  expires: number;
  metadata?: Metadata;
}

const projectLogin = ({ methodID, access, expires, metadata }: CredentialOAuth): StoredLogin => ({ methodID, access, expires, metadata: metadata ?? {} });
const projectStoredCredential = (entry: OAuthEntry): StoredCredential => ({
  id: entry.id,
  integrationID: entry.integrationID,
  label: entry.label,
  active: entry.active,
  methodID: entry.value.methodID,
  refresh: entry.value.refresh,
  expires: entry.value.expires,
  metadata: entry.value.metadata ?? {},
});
const readLogins = async (current: CredentialSource) => {
  const result: Record<string, StoredLogin> = {};
  for (const entry of await current.list()) {
    if (entry.active && entry.value.type === 'oauth') result[entry.integrationID] = projectLogin(entry.value);
  }
  return result;
};
const selectedLogin = (entries: CredentialEntry[], integrationID: string) => entries.find(
  (entry): entry is OAuthEntry => entry.integrationID === integrationID && entry.active && entry.value.type === 'oauth',
) ?? null;
const selectedCredential = (entries: CredentialEntry[], credentialID: string) => entries.find(
  (entry): entry is OAuthEntry => entry.id === credentialID && entry.value.type === 'oauth',
) ?? null;

export function readOpenCodeCredentials() {
  return sharedRead(readWithEnvironment);
}

export async function readStoredOpenCodeCredentials() {
  if (!source) throw new Error('OpenCode is not connected yet');
  return source.list();
}

export function readKeyCredentials() {
  return sharedKeyRead(readKeyCredentialsFrom);
}

const SSH_PASSPHRASE_INTEGRATION = 'openchamber-git-ssh';
const keysFor = (entries: CredentialEntry[], integrationID: string) => entries
  .filter((entry) => entry.integrationID === integrationID && entry.value.type === 'key');
const successorId = (id: string) => {
  const match = /^(.*)-sync-(\d+)$/.exec(id);
  return match ? `${match[1]}-sync-${Number(match[2]) + 1}` : `${id}-sync-1`;
};
const storedKeyOf = (entries: CredentialEntry[], integrationID: string) => {
  const [first, second, third] = keysFor(entries, integrationID);
  if (first && second && !third && second.id === successorId(first.id)) return { entry: second, stale: first, ambiguous: false };
  if (first && second && !third && first.id === successorId(second.id)) return { entry: first, stale: second, ambiguous: false };
  return { entry: second ? null : first ?? null, stale: null, ambiguous: Boolean(second) };
};

export async function readStoredApiKeys() {
  const current = source;
  if (!current) throw new Error('OpenCode is not connected yet');
  const entries = await current.list();
  const keys = new Map<string, { key: string }>();
  const ambiguous: string[] = [];
  for (const integrationID of new Set(entries.map((entry) => entry.integrationID))) {
    if (integrationID === SSH_PASSPHRASE_INTEGRATION) continue;
    const { entry, ambiguous: multiple } = storedKeyOf(entries, integrationID);
    if (multiple) {
      ambiguous.push(integrationID);
      continue;
    }
    if (entry?.value.type === 'key') keys.set(integrationID, { key: entry.value.key });
  }
  return { keys, ambiguous };
}

let keyWrites: Promise<void> = Promise.resolve();
export function importStoredApiKey<Result>(integrationID: string, change: (current: { key: string } | null) => {
  result: Result; next?: { key: string } | null;
}) {
  const current = source;
  const connectionId = current?.connectionId?.();
  const write = keyWrites.then(async () => {
    if (!current?.create || !current.remove || current !== source) throw new Error('OpenCode credentials are unavailable');
    const checkConnection = () => {
      if (current !== source || current.connectionId?.() !== connectionId) throw new Error('OpenCode credentials are unavailable');
    };
    if (integrationID === SSH_PASSPHRASE_INTEGRATION) throw new Error('Invalid provider integration');
    checkConnection();
    const entries = await current.list();
    const { entry: before, stale, ambiguous } = storedKeyOf(entries, integrationID);
    if (ambiguous) throw new Error('Integration has multiple stored API keys');
    if (stale) {
      checkConnection();
      await current.remove(stale.id);
    }
    const { result, next } = change(before?.value.type === 'key' ? { key: before.value.key } : null);
    if (next === undefined) return result;
    checkConnection();
    if (next && (before?.value.type !== 'key' || before.value.key !== next.key)) {
      const activeLogin = entries.some((entry) => entry.integrationID === integrationID && entry.active && entry.value.type !== 'key');
      const id = before ? successorId(before.id) : undefined;
      await current.create({ id, integrationID, label: before?.label ?? 'API key', value: { type: 'key', key: next.key }, activate: !activeLogin });
    } else if (next) return result;
    if (before) {
      checkConnection();
      await current.remove(before.id);
    }
    return result;
  });
  keyWrites = write.then(() => undefined, () => undefined);
  return write;
}

export const openCodeCredentials = () => source;

export async function listOpenCodeOAuthAccounts() {
  const current = source;
  if (!current) throw new Error('OpenCode is not connected yet');
  return (await current.list()).flatMap(({ integrationID, value }) => {
    if (!['openai', 'chatgpt', 'xai', 'opencode'].includes(integrationID) || value.type !== 'oauth') return [];
    const metadata = value.metadata ?? {};
    const account = metadataString.safeParse(metadata.accountID).data ?? metadataString.safeParse(metadata.orgID).data ?? integrationID;
    return [{ provider: integrationID, account, label: account, method: value.methodID, instance: null }];
  });
}

export function readLaunchEnvironment() {
  return source?.launchEnvironment?.() ?? null;
}

export async function readOpenCodeProviders() {
  if (!source?.listProviders) throw new Error('OpenCode is not connected yet');
  return source.listProviders();
}

export async function readOpenCodeUsageLimits() {
  if (!source?.readUsageLimits) throw new Error('OpenCode is not connected yet');
  return source.readUsageLimits();
}

export async function getProviderAuth(providerId: string) {
  const credentials = await sharedStoredRead(readStored);
  return credentials[providerId] || null;
}

export async function getStoredLogin(integrationID: string) {
  const logins = await sharedLoginRead(readLogins);
  return logins[integrationID] || null;
}

export async function getStoredCredential(credentialID: string): Promise<StoredCredential | null> {
  const current = source;
  if (!current) throw new Error('OpenCode is not connected yet');
  const entry = selectedCredential(await current.list(), credentialID);
  return entry ? projectStoredCredential(entry) : null;
}

const pendingCredentialRenewals = new Map<string, Promise<RenewedCredential | null>>();

const runCredentialRenewal = (
  current: CredentialSource,
  before: OAuthEntry,
  exchange: (login: { methodID: string; refresh: string; metadata: Metadata }) => Promise<ExchangedLogin>,
  preserveActive: boolean,
): Promise<RenewedCredential | null> => {
  const existing = pendingCredentialRenewals.get(before.id);
  if (existing) return existing;

  const task = (async (): Promise<RenewedCredential | null> => {
    if (!current.create || !current.remove) throw new Error('This OpenCode connection cannot write a login');
    const { methodID, refresh, metadata } = before.value;
    const exchanged = await exchange({ methodID, refresh, metadata: metadata ?? {} });
    const entries = await current.list();
    const meanwhile = preserveActive
      ? selectedCredential(entries, before.id)
      : selectedLogin(entries, before.integrationID);
    if (!meanwhile) return null;
    if (meanwhile.id !== before.id || meanwhile.value.expires !== before.value.expires || meanwhile.value.access !== before.value.access) {
      return { credentialID: meanwhile.id, login: projectLogin(meanwhile.value) };
    }
    const created = await current.create({
      integrationID: before.integrationID,
      label: meanwhile.label,
      value: { type: 'oauth', methodID, access: exchanged.access, refresh: exchanged.refresh, expires: exchanged.expires, metadata: exchanged.metadata },
      activate: preserveActive ? meanwhile.active : true,
    });
    await current.remove(before.id);
    return { credentialID: created.id, login: projectLogin(created.value) };
  })().finally(() => {
    pendingCredentialRenewals.delete(before.id);
  });

  pendingCredentialRenewals.set(before.id, task);
  return task;
};

export async function renewStoredCredential(
  credentialID: string,
  exchange: (login: { methodID: string; refresh: string; metadata: Metadata }) => Promise<ExchangedLogin>,
): Promise<RenewedCredential | null> {
  const current = source;
  if (!current) throw new Error('OpenCode is not connected yet');
  if (!current.create || !current.remove) throw new Error('This OpenCode connection cannot write a login');
  const before = selectedCredential(await current.list(), credentialID);
  if (!before) return null;
  return runCredentialRenewal(current, before, exchange, true);
}

export async function renewStoredLogin(
  integrationID: string,
  exchange: (login: { methodID: string; refresh: string; metadata: Metadata }) => Promise<ExchangedLogin>,
) {
  const current = source;
  if (!current) throw new Error('OpenCode is not connected yet');
  if (!current.create || !current.remove) throw new Error('This OpenCode connection cannot write a login');
  const before = selectedLogin(await current.list(), integrationID);
  if (!before) return null;
  const renewed = await runCredentialRenewal(current, before, exchange, false);
  return renewed ? renewed.login : null;
}
