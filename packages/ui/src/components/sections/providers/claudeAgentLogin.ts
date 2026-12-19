import { useQuotaReading } from '@/hooks/useQuotaReading';
import { useI18n } from '@/lib/i18n';
import { nodeIdOfLocation } from '@/lib/locations/location';
import { selectProvidersForDirectory, selectSettingsOnlyProvidersForDirectory } from '@/stores/config/selectors';
import { useConfigStore } from '@/stores/useConfigStore';
import type { CredentialConnection } from './providerAuth';

const CLAUDE_AGENT_PROVIDER_ID = 'claude-agent';

export const useClaudeAgentLogin = (credentials: readonly CredentialConnection[], integrationId: string, directory: string | null) => {
  const { t } = useI18n();
  const usesDefaultHome = useConfigStore((state) => ![
    ...selectProvidersForDirectory(state, directory),
    ...selectSettingsOnlyProvidersForDirectory(state, directory),
  ].some((provider) => provider.id === CLAUDE_AGENT_PROVIDER_ID && provider.settings?.configDir !== undefined));
  const enabled = integrationId === CLAUDE_AGENT_PROVIDER_ID && nodeIdOfLocation(directory) === null && usesDefaultHome;
  const signedOut = useQuotaReading('claude', enabled)?.loginExpired === 'claude-code';

  if (!enabled || !signedOut) return credentials;
  return credentials.map((credential): CredentialConnection => credential.method === 'external' && !credential.status
    ? { ...credential, status: { status: 'needs_auth', message: t('settings.usage.page.state.claudeSignedOutTitle') } }
    : credential);
};
