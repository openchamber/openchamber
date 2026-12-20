
import type {
  IntegrationConnection as ConnectionInfo,
  IntegrationExternalMethod,
  Integration as IntegrationInfo,
  IntegrationKeyMethod,
  IntegrationOAuthMethod,
} from '@/lib/opencode/model';
import { z } from 'zod';
import { isVSCodeRuntime } from '@/lib/desktop';
import { isCapacitorApp } from '@/lib/platform';
import type { Provider } from '@/lib/opencode/model';
import type { ProviderWithModelList } from '@/stores/config/types';
import { runtimeFetch } from '@/lib/runtime-fetch';

export type CredentialConnection = Extract<ConnectionInfo, { type: 'credential' }>;

const providerApiKeySetting = z.string();
export const readProviderApiKeySetting = (provider: Pick<Provider, 'settings'> | undefined): string | null =>
  providerApiKeySetting.safeParse(provider?.settings?.apiKey).data ?? null;

// external: https://cloud.google.com/docs/authentication/application-default-credentials Vertex uses server-machine credentials; OpenCode reports a resolved project instead of a stored connection.
const vertexProjectSetting = z.string().min(1);
export const usesMachineCredentials = (provider: Pick<Provider, 'id' | 'package' | 'settings'> | undefined): boolean =>
  provider !== undefined
  && (provider.id === 'google-vertex' || provider.package.startsWith('@opencode/ai/providers/google-vertex'))
  && vertexProjectSetting.safeParse(provider.settings?.project).success;

export const findIntegrationForProvider = (
  integrations: readonly IntegrationInfo[],
  providerId: string,
): IntegrationInfo | undefined => integrations.find((integration) => integration.id === providerId);

const CONSOLE_INTEGRATION_ID = 'opencode';

export const getSignInIntegrationId = (providerId: string): string =>
  providerId === 'opencode-go' ? CONSOLE_INTEGRATION_ID : providerId;

export const borrowsAccountsOnLimit = (integrationId: string): boolean => integrationId === CONSOLE_INTEGRATION_ID;

export const getKeyIntegrationId = (provider: Pick<Provider, 'id' | 'integrationID'>): string => {
  const signInId = getSignInIntegrationId(provider.id);
  return provider.integrationID === signInId ? signInId : provider.id;
};

export const serverMovesStrandedKeys = (): boolean => !isVSCodeRuntime() && !isCapacitorApp();

export const getUnusedAccountIds = (
  connections: readonly ConnectionInfo[],
  used: readonly CredentialConnection[],
  strandedKeysUsable: boolean,
): Set<string> => new Set(
  connections.flatMap((connection) => (
    connection.type === 'credential'
      && !used.some((credential) => credential.id === connection.id)
      && !(strandedKeysUsable && connection.method === 'key')
      ? [connection.id]
      : []
  )),
);

export const getProviderConnections = (
  integrations: readonly IntegrationInfo[],
  providerId: string,
): ConnectionInfo[] | undefined => {
  const own = findIntegrationForProvider(integrations, providerId)?.connections;
  const signInId = getSignInIntegrationId(providerId);
  if (signInId === providerId) return own;
  const signIn = findIntegrationForProvider(integrations, signInId)?.connections;
  if (!own && !signIn) return undefined;
  return [...(own ?? []), ...(signIn ?? [])];
};

export type SignInMethod = IntegrationOAuthMethod | IntegrationExternalMethod;

export const getSignInMethods = (
  integration: IntegrationInfo | undefined,
): SignInMethod[] =>
  (integration?.methods ?? []).filter((method): method is SignInMethod => method.type === 'oauth' || method.type === 'external');

export const getKeyMethod = (
  integration: IntegrationInfo | undefined,
): IntegrationKeyMethod | undefined =>
  (integration?.methods ?? []).find((method): method is IntegrationKeyMethod => method.type === 'key');

export const shouldShowApiKeyAuth = (integration: IntegrationInfo | undefined): boolean =>
  integration === undefined || getKeyMethod(integration) !== undefined;

export const getCredentialConnections = (
  integration: IntegrationInfo | undefined,
): CredentialConnection[] =>
  (integration?.connections ?? []).filter(
    (connection): connection is CredentialConnection => connection.type === 'credential',
  );

export const providerHoldsStoredLogin = (
  integrations: readonly IntegrationInfo[] | null,
  provider: Pick<Provider, 'id' | 'integrationID'>,
): boolean => {
  if (integrations === null) return false;
  const listed = getProviderConnections(integrations, provider.id) ?? [];
  return getCredentialConnections(findIntegrationForProvider(integrations, provider.integrationID ?? provider.id))
    .some((credential) => listed.includes(credential));
};

export const getHiddenSharedSignInProviders = (
  integrations: readonly IntegrationInfo[] | null,
  presentIds: ReadonlySet<string>,
): ProviderWithModelList[] => {
  if (integrations === null) return [];
  const hidden: ProviderWithModelList[] = [];
  for (const integration of integrations) {
    const signInId = getSignInIntegrationId(integration.id);
    if (signInId === integration.id || presentIds.has(integration.id)) continue;
    const ownCredentials = getCredentialConnections(integration);
    const sharedCredentials = getCredentialConnections(findIntegrationForProvider(integrations, signInId));
    if (ownCredentials.length === 0 && sharedCredentials.length < 2) continue;
    hidden.push({
      id: integration.id,
      name: integration.name,
      activation: 'enabled',
      package: '',
      integrationID: signInId,
      models: [],
    });
  }
  return hidden;
};

export const resolveSettingsProviders = (input: {
  chatProviders: ProviderWithModelList[];
  settingsOnlyProviders: ProviderWithModelList[];
  integrations: readonly IntegrationInfo[] | null;
  disabledIds: readonly string[];
}): { providers: ProviderWithModelList[]; settingsOnlyIds: Set<string> } => {
  const manageable = input.settingsOnlyProviders.filter(
    (provider) => provider.models.length > 0 || providerHoldsStoredLogin(input.integrations, provider),
  );
  const presentIds = new Set([
    ...input.chatProviders.map((provider) => provider.id),
    ...manageable.map((provider) => provider.id),
    ...input.disabledIds,
  ]);
  const hiddenShared = getHiddenSharedSignInProviders(input.integrations, presentIds);
  const providers = manageable.length > 0 || hiddenShared.length > 0
    ? [...input.chatProviders, ...manageable, ...hiddenShared]
    : input.chatProviders;
  const settingsOnlyIds = new Set([
    ...input.settingsOnlyProviders.map((provider) => provider.id),
    ...hiddenShared.map((provider) => provider.id),
  ]);
  return { providers, settingsOnlyIds };
};

interface ProviderCredentialInput {
  connections?: readonly ConnectionInfo[];
  optionsApiKey?: string | null;
  machineCredentials?: boolean;
}

export const providerHasCredentials = (input: ProviderCredentialInput): boolean => {
  if ((input.connections?.length ?? 0) > 0 || input.machineCredentials) {
    return true;
  }
  return typeof input.optionsApiKey === 'string' && input.optionsApiKey.trim().length > 0;
};

export const connectionNeedsAuth = (connection: ConnectionInfo): boolean =>
  connection.status?.status === 'needs_auth';

export type ProviderCardStatus =
  | { kind: 'reauthNeeded' }
  | { kind: 'accounts'; count: number }
  | { kind: 'connected' }
  | { kind: 'noModels' }
  | { kind: 'environment' }
  | { kind: 'signInNeeded' };

export const getProviderCardStatus = (input: {
  integrations: readonly IntegrationInfo[] | null;
  providerId: string;
  optionsApiKey?: string | null;
  machineCredentials?: boolean;
  noModels?: boolean;
}): ProviderCardStatus | null => {
  if (input.integrations === null) return null;
  const connections = getProviderConnections(input.integrations, input.providerId);
  if ((connections ?? []).some(connectionNeedsAuth)) return { kind: 'reauthNeeded' };
  if (input.noModels) return { kind: 'noModels' };
  const credentialCount = (connections ?? []).filter((connection) => connection.type === 'credential').length;
  if (credentialCount > 1) return { kind: 'accounts', count: credentialCount };
  if (credentialCount === 1 || (input.optionsApiKey?.trim().length ?? 0) > 0) return { kind: 'connected' };
  if (input.machineCredentials || (connections ?? []).some((connection) => connection.type === 'env')) return { kind: 'environment' };
  return connections === undefined ? null : { kind: 'signInNeeded' };
};

export const getAccountSwitching = (connections: readonly ConnectionInfo[], unusedIds: ReadonlySet<string>) => {
  const credentials = connections.filter((connection) => connection.type === 'credential');
  return {
    canSwitch: credentials.filter((connection) => !unusedIds.has(connection.id)).length > 1,
    showActive: credentials.length > 1,
  };
};

export const shouldShowModelsSection = (input: {
  modelCount: number;
  integrationsLoaded: boolean;
  hasCredentials: boolean;
  isEditableCustomProvider?: boolean;
}): boolean =>
  input.modelCount > 0 &&
  (!input.integrationsLoaded || input.hasCredentials || Boolean(input.isEditableCustomProvider));

export function providerPageSections(input: {
  canBeConfigDefined: boolean;
  isEditableCustomProvider: boolean;
  sources: 'loading' | 'loaded' | 'failed';
  canUploadLogo: boolean;
  locked: boolean;
}) {
  const known = input.sources === 'loaded' || !input.canBeConfigDefined || !input.canUploadLogo;
  return {
    logo: input.canUploadLogo && known && (!input.isEditableCustomProvider || input.locked),
    models: known || input.sources === 'failed',
  };
}

const accountRenewResponseSchema = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('renewed'),
    credentialID: z.string().min(1),
    expires: z.number(),
    methodID: z.string().min(1),
  }),
  z.object({
    status: z.literal('needs_signin'),
    methodID: z.string().min(1),
  }),
  z.object({
    status: z.literal('unsupported'),
    methodID: z.string().min(1),
  }),
  z.object({
    status: z.literal('not_found'),
  }),
  z.object({
    status: z.literal('failed'),
    methodID: z.string().optional(),
  }),
]);

type AccountRenewResult = z.infer<typeof accountRenewResponseSchema>;

export type AccountRenewState =
  | { status: 'renewed'; expires?: number }
  | { status: 'needs_signin'; methodID?: string }
  | { status: 'unsupported'; methodID?: string }
  | { status: 'failed' };

export const renewProviderAccount = async (credentialId: string): Promise<AccountRenewResult> => {
  const response = await runtimeFetch(`/api/provider/accounts/${encodeURIComponent(credentialId)}/renew`, {
    method: 'POST',
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) return { status: 'failed' };
  const raw: unknown = await response.json().catch(() => null);
  const parsed = accountRenewResponseSchema.safeParse(raw);
  return parsed.success ? parsed.data : { status: 'failed' };
};
