import React from 'react';

import { GitHubComAccountSection } from '@/components/sections/openchamber/GitHubComAccountSection';
import { ProviderInstanceAccounts } from '@/components/sections/openchamber/ProviderInstanceAccounts';
import { ProviderOAuthMethods } from '@/components/sections/providers/ProviderOAuthMethods';
import { findIntegrationForProvider, getSignInMethods } from '@/components/sections/providers/providerAuth';
import { trackerSettingsCopy } from '@/components/sections/integrations/trackerSettingsCopy';
import { ClaudeCodeSignIn } from '@/components/sections/usage/ClaudeCodeSignIn';
import { SettingsControlGroup, SETTINGS_HELPER_CLASS } from '@/components/sections/shared/SettingsSection';
import { toast } from '@/components/ui';
import { BusyDots } from '@/components/ui/busy-dots';
import { Button, ButtonFeedback } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { getRegisteredRuntimeAPIs } from '@/contexts/runtimeAPIRegistry';
import { useSignInSuggestions } from '@/hooks/useSignInSuggestions';
import { useSourceControlAccountAdded } from '@/hooks/useSourceControlAccountAdded';
import { useTrackerSignIn } from '@/hooks/useTrackerSignIn';
import type { SignInAction, SignInSuggestion } from '@/lib/account/signIns';
import type { SourceControlIdentity } from '@/lib/api/types';
import { focusDesktopWindow } from '@/lib/desktop';
import { useI18n } from '@/lib/i18n';
import { loadIntegrationCatalog, notifyCredentialChanged } from '@/lib/opencode/integration-catalog';
import type { Integration } from '@/lib/opencode/model';
import { useSourceControlProviderRegistry } from '@/lib/source-control/providers/registry';
import { readTrackerDescriptor } from '@/lib/trackers/registry';
import { useSourceControlAuthStore } from '@/stores/useSourceControlAuthStore';
import { useUIStore } from '@/stores/useUIStore';

const PROVIDER_NAMES = new Map([
  ['github', 'GitHub'], ['gitlab', 'GitLab'], ['gitea', 'Gitea'], ['forgejo', 'Forgejo'], ['linear', 'Linear'],
  ['chatgpt', 'ChatGPT'], ['openai', 'OpenAI'], ['xai', 'xAI'], ['opencode', 'OpenCode'], ['claude-code', 'Claude Code'],
]);
type Active = { login: SignInSuggestion; integration: Integration | undefined };

const hostOf = (instance: string) => instance.replace(/^https?:\/\//, '').replace(/\/+$/, '');
const loginKey = (login: SignInSuggestion) => `${login.provider}\u0000${login.account}`;

const useProviderName = (login: SignInSuggestion): string => {
  const descriptor = useSourceControlProviderRegistry((state) => state.byId.get(login.provider));
  return descriptor?.label ?? PROVIDER_NAMES.get(login.provider) ?? login.provider;
};

const useOwnInstanceHost = (login: SignInSuggestion): string | null => {
  const defaultInstance = useSourceControlProviderRegistry((state) => state.byId.get(login.provider)?.instances.defaultInstance ?? null);
  if (login.action.type !== 'source-control' || !login.instance) return null;
  const host = hostOf(login.instance);
  return defaultInstance && hostOf(defaultInstance) === host ? null : host;
};

const openSettingsFor = (action: SignInAction) => {
  const ui = useUIStore.getState();
  switch (action.type) {
    case 'source-control': return ui.requestSettingsJump('integrations', `integrations.source-control.${action.provider}`);
    case 'linear': return ui.requestSettingsJump('integrations', 'integrations.linear');
    case 'claude-cli': return ui.setSettingsPage('usage');
    case 'opencode':
      ui.setSettingsProvidersOpenRequested(action.integrationId);
      return ui.setSettingsPage('providers');
  }
};

const Unavailable: React.FC<{ onOpenSettings: () => void }> = ({ onOpenSettings }) => {
  const { t } = useI18n();
  return (
    <div className="space-y-3">
      <p className={SETTINGS_HELPER_CLASS}>{t('settings.account.signIns.unavailable')}</p>
      <Button size="sm" variant="outline" onClick={onOpenSettings}>{t('settings.account.signIns.openSettings')}</Button>
    </div>
  );
};

const SourceControlSignIn: React.FC<{ identity: SourceControlIdentity; legacy: boolean; onDone: () => void }> = ({ identity, legacy, onDone }) => {
  const sourceControl = getRegisteredRuntimeAPIs()?.sourceControl;
  const descriptor = useSourceControlProviderRegistry((state) => state.byId.get(identity.provider));
  useSourceControlAccountAdded(identity, onDone);
  if (!sourceControl || !descriptor) return null;
  return legacy
    ? <GitHubComAccountSection />
    : <ProviderInstanceAccounts descriptor={descriptor} identity={identity} sourceControl={sourceControl} />;
};

const SourceControlDialogBody: React.FC<{ action: Extract<SignInAction, { type: 'source-control' }>; onDone: () => void; onOpenSettings: () => void }> = ({ action, onDone, onOpenSettings }) => {
  const { t } = useI18n();
  const sourceControl = getRegisteredRuntimeAPIs()?.sourceControl;
  const descriptor = useSourceControlProviderRegistry((state) => state.byId.get(action.provider));
  const registryStatus = useSourceControlProviderRegistry((state) => state.status);
  const identities = useSourceControlAuthStore((state) => state.identities);

  if (!sourceControl) return <Unavailable onOpenSettings={onOpenSettings} />;
  if (!descriptor) {
    return registryStatus === 'idle' || registryStatus === 'loading'
      ? <p className={SETTINGS_HELPER_CLASS}>{t('common.loading')}</p>
      : <Unavailable onOpenSettings={onOpenSettings} />;
  }
  const instance = action.instance ?? descriptor.instances.defaultInstance;
  if (!instance) return <Unavailable onOpenSettings={onOpenSettings} />;
  const identity = identities.find((known) => known.provider === action.provider && known.instance === instance) ?? { provider: action.provider, instance };
  return <SourceControlSignIn identity={identity} legacy={descriptor.instances.legacyFlow?.instance === instance} onDone={onDone} />;
};

const LinearDialogBody: React.FC<{ onCancel: () => void; onOpenSettings: () => void }> = ({ onCancel, onOpenSettings }) => {
  const { t } = useI18n();
  const copy = trackerSettingsCopy('linear');
  const provider = readTrackerDescriptor('linear').name;
  if (!getRegisteredRuntimeAPIs()?.trackers) return <Unavailable onOpenSettings={onOpenSettings} />;
  return (
    <div className="space-y-3">
      <p className={SETTINGS_HELPER_CLASS}>{t(copy.flowDescription, { provider })}</p>
      <div className="flex flex-wrap items-center gap-2">
        <span className="typography-micro text-muted-foreground">{t(copy.flowWaiting)}<BusyDots /></span>
        <Button size="sm" variant="ghost" onClick={onCancel}>{t('settings.common.actions.cancel')}</Button>
      </div>
    </div>
  );
};

const OpenCodeDialogBody: React.FC<{ integration: Integration | undefined; methodId: string | undefined; onDone: () => void; onOpenSettings: () => void }> = ({ integration, methodId, onDone, onOpenSettings }) => {
  const methods = getSignInMethods(integration);
  const matching = methods.filter((method) => method.id === methodId);
  const offered = matching.length > 0 ? matching : methods;
  if (!integration || offered.length === 0) return <Unavailable onOpenSettings={onOpenSettings} />;
  return (
    <ProviderOAuthMethods
      key={integration.id}
      integrationId={integration.id}
      methods={offered}
      autoStart
      showMethodLabels={offered.length > 1}
      onConnected={() => {
        notifyCredentialChanged();
        onDone();
      }}
    />
  );
};

const SignInDialog: React.FC<{ active: Active; onClose: () => void }> = ({ active, onClose }) => {
  const { t } = useI18n();
  const provider = useProviderName(active.login);
  const { action } = active.login;
  const openSettings = () => {
    onClose();
    openSettingsFor(action);
  };

  let body: React.ReactNode;
  switch (action.type) {
    case 'source-control':
      body = <SourceControlDialogBody action={action} onDone={onClose} onOpenSettings={openSettings} />;
      break;
    case 'linear':
      body = <LinearDialogBody onCancel={onClose} onOpenSettings={openSettings} />;
      break;
    case 'claude-cli':
      body = <ClaudeCodeSignIn onSignedIn={onClose} />;
      break;
    case 'opencode':
      body = <OpenCodeDialogBody integration={active.integration} methodId={action.methodId} onDone={onClose} onOpenSettings={openSettings} />;
      break;
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{t('settings.account.signIns.dialogTitle', { provider })}</DialogTitle>
        </DialogHeader>
        <div className="@container min-w-0">{body}</div>
      </DialogContent>
    </Dialog>
  );
};

const SignInRow: React.FC<{ login: SignInSuggestion; busy: boolean; onSignIn: () => void }> = ({ login, busy, onSignIn }) => {
  const { t } = useI18n();
  const provider = useProviderName(login);
  const host = useOwnInstanceHost(login);
  const title = [provider, login.label, host].filter(Boolean).join(' · ');
  const machines = login.unnamedMachines === 0 && login.machines.length > 0
    ? t('settings.account.signIns.machines', { machines: login.machines.join(', ') })
    : t('settings.account.signIns.machineCount', { count: login.devices.length });
  return (
    <div className="flex min-w-0 items-center justify-between gap-3">
      <div className="min-w-0">
        <div className="typography-ui-label truncate text-foreground" title={title}>{title}</div>
        <div className="typography-meta truncate text-muted-foreground" title={machines}>{machines}</div>
      </div>
      <Button size="sm" variant="outline" className="shrink-0" aria-busy={busy} disabled={busy} onClick={onSignIn}><ButtonFeedback state={busy ? 'pending' : null}>{t('settings.account.signIns.action')}</ButtonFeedback></Button>
    </div>
  );
};

export const SignInsHereToo: React.FC = () => {
  const { t } = useI18n();
  const { logins, refresh } = useSignInSuggestions();
  const [active, setActive] = React.useState<Active | null>(null);
  const [preparing, setPreparing] = React.useState<string | null>(null);
  const run = React.useRef(0);
  const trackerSignIn = useTrackerSignIn();

  const close = () => {
    run.current += 1;
    trackerSignIn.stop();
    setActive(null);
    setPreparing(null);
    refresh();
  };

  const startLinear = () => {
    const trackers = getRegisteredRuntimeAPIs()?.trackers;
    if (!trackers) return;
    const copy = trackerSettingsCopy('linear');
    const provider = readTrackerDescriptor('linear').name;
    trackerSignIn.start(trackers, 'linear', (outcome) => {
      if (outcome === 'connected') {
        toast.success(t(copy.toastConnected, { provider }));
        void focusDesktopWindow();
      } else {
        toast.error(t(outcome === 'expired' ? copy.toastAuthorizationFailed : copy.toastStartConnectFailed, { provider }));
      }
      close();
    });
  };

  const begin = async (login: SignInSuggestion) => {
    trackerSignIn.stop();
    const current = ++run.current;
    const { action } = login;
    setPreparing(action.type === 'opencode' ? loginKey(login) : null);
    if (action.type === 'opencode') {
      const catalog = await loadIntegrationCatalog().catch(() => null);
      if (current !== run.current) return;
      setPreparing(null);
      setActive({ login, integration: catalog ? findIntegrationForProvider(catalog.integrations, action.integrationId) : undefined });
      return;
    }
    if (action.type === 'source-control') {
      const sourceControl = getRegisteredRuntimeAPIs()?.sourceControl;
      if (sourceControl) {
        void useSourceControlProviderRegistry.getState().refresh(sourceControl);
        void useSourceControlAuthStore.getState().refreshInstances(sourceControl);
      }
    }
    setActive({ login, integration: undefined });
    if (action.type === 'linear') startLinear();
  };

  if (logins.length === 0 && !active) return null;
  return (
    <SettingsControlGroup title={t('settings.account.signIns.title')} description={t('settings.account.signIns.description')}>
      <div className="space-y-2">
        {logins.map((login) => (
          <SignInRow key={loginKey(login)} login={login} busy={preparing === loginKey(login)} onSignIn={() => void begin(login)} />
        ))}
      </div>
      {active ? <SignInDialog key={loginKey(active.login)} active={active} onClose={close} /> : null}
    </SettingsControlGroup>
  );
};
