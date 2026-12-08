import React from 'react';
import type { Integration as IntegrationInfo } from '@/lib/opencode/model';
import { ProviderOAuthMethods } from '@/components/sections/providers/ProviderOAuthMethods';
import { findIntegrationForProvider, getSignInMethods } from '@/components/sections/providers/providerAuth';
import { hasClaudeConnection } from './claudeConnection';
import { loadIntegrationCatalog, peekIntegrationCatalog } from '@/lib/opencode/integration-catalog';
import { useI18n } from '@/lib/i18n';

const CLAUDE_CODE_INTEGRATION_ID = 'claude-code';
const SIGN_IN_COMMAND = 'claude auth login';

type Lookup =
  | { state: 'loading' }
  | { state: 'ready'; integration: IntegrationInfo | undefined; connected: boolean };

const lookupFrom = (integrations: readonly IntegrationInfo[]): Lookup => ({
  state: 'ready',
  integration: findIntegrationForProvider(integrations, CLAUDE_CODE_INTEGRATION_ID),
  connected: hasClaudeConnection(integrations),
});

interface ClaudeCodeSignInProps {
  onSignedIn: () => void | Promise<void>;
  notConnected?: React.ReactNode;
}

export const ClaudeCodeSignIn: React.FC<ClaudeCodeSignInProps> = ({ onSignedIn, notConnected }) => {
  const { t } = useI18n();
  const [lookup, setLookup] = React.useState<Lookup>(() => {
    const cached = peekIntegrationCatalog();
    return cached ? lookupFrom(cached.integrations) : { state: 'loading' };
  });

  React.useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const catalog = await loadIntegrationCatalog();
        if (!cancelled) setLookup(lookupFrom(catalog.integrations));
      } catch (error) {
        console.error('Failed to load the Claude Code sign-in:', error);
        if (!cancelled) setLookup((current) => (current.state === 'loading' ? { state: 'ready', integration: undefined, connected: true } : current));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (lookup.state === 'loading') return null;
  if (notConnected !== undefined && !lookup.connected) return notConnected;

  const methods = getSignInMethods(lookup.integration);
  return (
    <>
      <p className="typography-ui-label font-medium text-[var(--status-warning)]">{t('settings.usage.page.state.claudeSignedOutTitle')}</p>
      {!lookup.integration || methods.length === 0 ? (
        <div className="mt-1 space-y-1.5">
          <p className="typography-meta text-[var(--status-warning)]/80">{t('settings.usage.page.state.claudeSignInCommand')}</p>
          <code className="typography-code block whitespace-pre-wrap break-all rounded bg-muted/50 px-2 py-1.5 text-xs text-foreground">{SIGN_IN_COMMAND}</code>
        </div>
      ) : (
        <ProviderOAuthMethods
          key={lookup.integration.id}
          integrationId={lookup.integration.id}
          methods={methods}
          onConnected={onSignedIn}
          className="mt-3"
        />
      )}
    </>
  );
};
