import { SettingsSection } from '@/components/sections/shared/SettingsSection';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';
import type { Integration } from '@/lib/opencode/model';
import type { IntegrationKeyRequest } from './ProviderApiKeyForm';
import { ProviderAuthMethodCards } from './ProviderAuthMethodCards';
import {
  findIntegrationForProvider,
  getCredentialConnections,
  getKeyMethod,
  getSignInIntegrationId,
  getSignInMethods,
  shouldShowApiKeyAuth,
} from './providerAuth';

interface ProviderConnectAuthProps {
  providerId: string;
  directory: string | null;
  integrations: readonly Integration[];
  connectedProviderIds: ReadonlySet<string>;
  loading: boolean;
  connectKey: (request: IntegrationKeyRequest) => Promise<void>;
  onKeySaved: () => void;
  onSignedIn: () => void | Promise<void>;
  onOpenProvider: (providerId: string) => void;
}

export const ProviderConnectAuth = ({
  providerId,
  directory,
  integrations,
  connectedProviderIds,
  loading,
  connectKey,
  onKeySaved,
  onSignedIn,
  onOpenProvider,
}: ProviderConnectAuthProps) => {
  const { t } = useI18n();
  const integration = findIntegrationForProvider(integrations, providerId);
  const signInProviderId = getSignInIntegrationId(providerId);
  const signInIntegration = findIntegrationForProvider(integrations, signInProviderId);
  const storedAccounts = getCredentialConnections(signInIntegration);
  const showOpenCodeAccounts = providerId === 'opencode-go'
    && connectedProviderIds.has(signInProviderId)
    && storedAccounts.length > 1
    && storedAccounts.some((connection) => connection.method === 'oauth');

  return (
    <SettingsSection
      title={t('settings.providers.page.auth.title')}
      settingsItem="providers.auth"
      contentClassName="space-y-4"
    >
      {loading ? (
        <p className="typography-meta text-muted-foreground">{t('settings.providers.page.auth.loadingMethods')}</p>
      ) : (
        <>
          {showOpenCodeAccounts ? (
            <Button type="button" variant="outline" onClick={() => onOpenProvider(signInProviderId)}>
              {t('settings.providers.accounts.manageOpenCode')}
            </Button>
          ) : null}
          <ProviderAuthMethodCards
            key={providerId}
            integrationId={providerId}
            showApiKey={shouldShowApiKeyAuth(integration)}
            keyMethod={getKeyMethod(integration)}
            signInIntegrationId={signInProviderId}
            signInMethods={getSignInMethods(signInIntegration)}
            credentials={[]}
            canAdd
            directory={directory}
            connectKey={connectKey}
            onKeySaved={onKeySaved}
            onSignedIn={onSignedIn}
          />
        </>
      )}
    </SettingsSection>
  );
};
