import { useQuotaReading } from '@/hooks/useQuotaReading';
import { resolveEffectiveDirectory } from '@/hooks/useEffectiveDirectory';
import { useFolderCredentials } from '@/hooks/useFolderCredentials';
import { useI18n } from '@/lib/i18n';
import { locationOf, nodeIdOfLocation } from '@/lib/locations/location';
import { getIntegrationClient } from '@/lib/opencode/integration-catalog';
import { opencodeClient } from '@/lib/opencode/client';
import { selectProvidersForDirectory, selectSettingsOnlyProvidersForDirectory } from '@/stores/config/selectors';
import { useConfigStore } from '@/stores/useConfigStore';
import { useQuotaStore } from '@/stores/useQuotaStore';
import { connectionNeedsAuth, getCredentialConnections, type CredentialConnection } from './providerAuth';

const CLAUDE_AGENT_PROVIDER_ID = 'claude-agent';

// external: https://github.com/anomalyco/opencode/blob/v2.6.4/packages/core/src/plugin/provider/claude-agent/claude/probe.ts OpenCode names the Claude home of a missing login only inside the command of its message.
const LOGIN_COMMAND = /`(?:(?:\$env:)?CLAUDE_CONFIG_DIR ?= ?"([^"`]+)";? )?claude auth login`/;

export interface ClaudeTerminalSignIn {
  account: CredentialConnection;
  home: string | null;
  directory: string;
  reportedByOpenCode: boolean;
}

const localChatDirectory = (): string | null => {
  const directory = resolveEffectiveDirectory() ?? opencodeClient.getDirectory();
  return directory && locationOf(directory).kind === 'local' ? directory : null;
};

interface ClaudeAgentLogin {
  credentials: readonly CredentialConnection[];
  terminalSignIn: ClaudeTerminalSignIn | null;
}

export const useClaudeAgentLogin = (
  stored: readonly CredentialConnection[],
  integrationId: string,
  directory: string | null,
): ClaudeAgentLogin => {
  const { t } = useI18n();
  const usesDefaultHome = useConfigStore((state) => ![
    ...selectProvidersForDirectory(state, directory),
    ...selectSettingsOnlyProvidersForDirectory(state, directory),
  ].some((provider) => provider.id === CLAUDE_AGENT_PROVIDER_ID && provider.settings?.configDir !== undefined));
  const enabled = integrationId === CLAUDE_AGENT_PROVIDER_ID && nodeIdOfLocation(directory) === null;
  const signedOut = useQuotaReading('claude', enabled && usesDefaultHome)?.loginExpired === 'claude-code' && usesDefaultHome;
  const chatDirectory = enabled ? localChatDirectory() : null;
  const chatCredentials = useFolderCredentials(CLAUDE_AGENT_PROVIDER_ID, enabled && stored.length > 0 ? chatDirectory : null);
  if (!enabled) return { credentials: stored, terminalSignIn: null };

  const reported = stored.map((credential): CredentialConnection => credential.status
    ? credential
    : { ...credential, status: chatCredentials.find(({ id }) => id === credential.id)?.status });
  const credentials = reported.map((credential): CredentialConnection => signedOut && credential.method === 'external' && !credential.status
    ? { ...credential, status: { status: 'needs_auth', message: t('settings.providers.accounts.claudeSignedOut') } }
    : credential);

  const account = credentials.find((credential) => credential.method === 'external' && connectionNeedsAuth(credential) && !credential.status?.url);
  if (!account || !chatDirectory) return { credentials, terminalSignIn: null };
  const reportedByOpenCode = reported.some((credential) => credential.id === account.id && connectionNeedsAuth(credential));
  const command = reportedByOpenCode ? LOGIN_COMMAND.exec(account.status?.message ?? '') : null;
  if (reportedByOpenCode && !command) return { credentials, terminalSignIn: null };
  return { credentials, terminalSignIn: { account, home: command?.[1] ?? null, directory: chatDirectory, reportedByOpenCode } };
};

export const recheckClaudeLogin = async ({ account, reportedByOpenCode }: ClaudeTerminalSignIn) => {
  void useQuotaStore.getState().fetchProviderQuota('claude', true);
  if (!reportedByOpenCode) return;
  const client = getIntegrationClient(null);
  const { data } = await client.integration.get({ integrationID: CLAUDE_AGENT_PROVIDER_ID });
  const accounts = getCredentialConnections(data);
  const current = accounts.find(({ id }) => id === account.id);
  if (!current) return;
  await client.integration.connect.external({ integrationID: CLAUDE_AGENT_PROVIDER_ID, methodID: 'claude-login', label: current.label });
  const [active] = accounts;
  if (active && active.id !== current.id) await client.credential.activate({ credentialID: active.id });
  await client.credential.remove({ credentialID: current.id });
};
