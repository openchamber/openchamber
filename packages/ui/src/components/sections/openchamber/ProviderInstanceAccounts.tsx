import React from 'react';
import { Button, ButtonFeedback } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { openExternalUrl } from '@/lib/url';
import { useI18n } from '@/lib/i18n';
import { getManagedCredentialSourceLabelKey, isTransientSourceControlAuthStatus } from '@/lib/source-control/identity';
import type { SourceControlProviderDescriptor } from '@/lib/source-control/providers/descriptor';
import type {
  SourceControlCapabilities,
  SourceControlAPI,
  SourceControlDeviceFlowStart,
  SourceControlIdentity,
} from '@/lib/api/types';
import { SourceControlInstanceAliasError, SourceControlInstanceOtherProviderError } from '@/lib/api/types';
import { useSourceControlProvider } from '@/lib/source-control/providers/registry';
import {
  SETTINGS_CONTROL_CLUSTER_CLASS,
  SETTINGS_FIELDS_STACK_CLASS,
  SettingsChipGroup,
  SettingsFieldRow,
} from '@/components/sections/shared/SettingsSection';
import { useSourceControlAuthEntry, useSourceControlAuthStore } from '@/stores/useSourceControlAuthStore';
import { getRuntimeKey, subscribeRuntimeEndpointWillChange } from '@/lib/runtime-switch';
import { SourceControlAccountList } from './SourceControlAccountList';
import { DeviceFlowCode } from './DeviceFlowCode';
import { useConfirmDialog } from '@/components/ui/confirm-dialog';
import { asksForUsername, providerSettingsCopy, tokenCreationUrl } from './sourceControlProviderSettings';

type ConnectMethod = 'device' | 'pat';

const aliasesText = (aliases: readonly string[] | undefined): string => (aliases ?? [])
  .map((alias) => alias.replace(/^https:\/\//, ''))
  .join(', ');

const parseAliasesText = (text: string): string[] => text.split(/[\s,]+/).filter(Boolean);

interface ProviderInstanceAccountsProps {
  descriptor: SourceControlProviderDescriptor;
  identity: SourceControlIdentity;
  sourceControl: SourceControlAPI;
  onSaved?: () => void;
}

export const ProviderInstanceAccounts: React.FC<ProviderInstanceAccountsProps> = ({ descriptor, identity, sourceControl, onSaved }) => {
  const { t } = useI18n();
  const sshUrlConfirm = useConfirmDialog();
  const copy = providerSettingsCopy(descriptor);
  const provider = descriptor.label;
  const serviceLogin = descriptor.auth.login;
  const serviceOnly = Boolean(serviceLogin && !descriptor.auth.methods.includes('pat'));
  const cliName = descriptor.auth.cliName ?? descriptor.label;
  const refreshInstances = useSourceControlAuthStore((state) => state.refreshInstances);
  const refreshStatus = useSourceControlAuthStore((state) => state.refreshStatus);
  const setStatus = useSourceControlAuthStore((state) => state.setStatus);
  const authEntry = useSourceControlAuthEntry(identity);
  const [capabilities, setCapabilities] = React.useState<SourceControlCapabilities | null>(null);
  const [capabilitiesFailed, setCapabilitiesFailed] = React.useState(false);
  const [capabilitiesAttempt, setCapabilitiesAttempt] = React.useState(0);
  const [flow, setFlow] = React.useState<SourceControlDeviceFlowStart | null>(null);
  const [pollDelayMs, setPollDelayMs] = React.useState(0);
  const [pollAttempt, setPollAttempt] = React.useState(0);
  const [token, setToken] = React.useState('');
  const [username, setUsername] = React.useState('');
  const [sshUrl, setSshUrl] = React.useState(identity.instanceSshUrl ?? '');
  const [sshUrlFailed, setSshUrlFailed] = React.useState(false);
  const [sshUrlInvalid, setSshUrlInvalid] = React.useState(false);
  const takesSshUrl = descriptor.settings.fields.some((field) => field.id === 'sshUrl');
  const [aliases, setAliases] = React.useState(aliasesText(identity.instanceAliases));
  const [aliasError, setAliasError] = React.useState<{ reason: 'invalid' | 'taken'; alias: string } | 'failed' | null>(null);
  const defaultInstances = descriptor.instances.defaultInstances
    ?? (descriptor.instances.defaultInstance ? [descriptor.instances.defaultInstance] : []);
  const takesAliases = useSourceControlAuthStore((state) => !defaultInstances.includes(identity.instance)
    && state.identities.some((known) => known.provider === identity.provider && known.instance === identity.instance));
  const needsUsername = asksForUsername(descriptor);
  const [isAddingAccount, setIsAddingAccount] = React.useState(false);
  const [chosenMethod, setChosenMethod] = React.useState<ConnectMethod | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [pressed, setPressed] = React.useState<{ key: string } | null>(null);
  const [operationFailed, setOperationFailed] = React.useState(false);
  const [tokenRejected, setTokenRejected] = React.useState(false);
  const [ownerProviderId, setOwnerProviderId] = React.useState<string | null>(null);
  const ownerProvider = useSourceControlProvider(ownerProviderId);
  const flowRuntimeKeyRef = React.useRef('');
  const runtimeGenerationRef = React.useRef(0);
  const captureRuntime = React.useCallback(() => {
    const runtimeKey = getRuntimeKey();
    const generation = runtimeGenerationRef.current;
    return () => generation === runtimeGenerationRef.current && runtimeKey === getRuntimeKey();
  }, []);
  const status = authEntry?.status ?? null;
  const statusReadFailed = isTransientSourceControlAuthStatus(status);
  const accounts = status?.accounts ?? [];
  const cli = status && 'cli' in status ? status.cli : undefined;

  const stopFlow = React.useCallback(() => {
    flowRuntimeKeyRef.current = '';
    setFlow(null);
    setPollDelayMs(0);
  }, []);

  React.useEffect(() => {
    const unsubscribe = subscribeRuntimeEndpointWillChange(() => {
      runtimeGenerationRef.current += 1;
      setBusy(false);
      setPressed(null);
      stopFlow();
    });
    return () => {
      runtimeGenerationRef.current += 1;
      unsubscribe();
    };
  }, [stopFlow]);
  React.useEffect(() => stopFlow(), [identity.instance, identity.provider, stopFlow]);
  React.useEffect(() => {
    setSshUrl(identity.instanceSshUrl ?? '');
    setSshUrlFailed(false);
    setSshUrlInvalid(false);
  }, [identity.instance, identity.provider, identity.instanceSshUrl]);
  const storedAliasesText = aliasesText(identity.instanceAliases);
  React.useEffect(() => {
    setAliases(storedAliasesText);
    setAliasError(null);
  }, [identity.instance, identity.provider, storedAliasesText]);

  React.useEffect(() => {
    let cancelled = false;
    const isCurrentRuntime = captureRuntime();
    setCapabilitiesFailed(false);
    void Promise.all([
      sourceControl.capabilities(identity),
      refreshStatus(sourceControl, identity, serviceLogin ? { force: true } : undefined),
    ]).then(([nextCapabilities]) => {
      if (!cancelled && isCurrentRuntime()) setCapabilities(nextCapabilities);
    }).catch(() => {
      if (!cancelled && isCurrentRuntime()) setCapabilitiesFailed(true);
    });
    return () => { cancelled = true; };
  }, [capabilitiesAttempt, captureRuntime, identity, refreshStatus, serviceLogin, sourceControl]);

  React.useEffect(() => {
    if (!flow || pollDelayMs <= 0) return;

    const poll = async () => {
      const isCurrentRuntime = captureRuntime();
      if (flowRuntimeKeyRef.current !== getRuntimeKey()) {
        stopFlow();
        return;
      }

      try {
        const result = await sourceControl.authComplete(identity, flow.flowId);
        if (!isCurrentRuntime() || flowRuntimeKeyRef.current !== getRuntimeKey()) return;
        if (result.status === 'connected') {
          stopFlow();
          setIsAddingAccount(false);
          await refreshStatus(sourceControl, identity, { force: true });
          if (!isCurrentRuntime()) return;
          await refreshInstances(sourceControl, { force: true });
          if (!isCurrentRuntime()) return;
          onSaved?.();
          setOperationFailed(false);
          return;
        }
        if (result.status === 'pending') {
          setPollDelayMs((result.slowDown ? pollDelayMs + 5_000 : pollDelayMs) || 5_000);
          setPollAttempt((attempt) => attempt + 1);
          return;
        }
        stopFlow();
        setOperationFailed(true);
      } catch {
        if (isCurrentRuntime() && flowRuntimeKeyRef.current === getRuntimeKey()) setPollAttempt((attempt) => attempt + 1);
      }
    };

    const timer = window.setTimeout(() => {
      void poll();
    }, pollDelayMs);
    return () => window.clearTimeout(timer);
  }, [captureRuntime, flow, identity, onSaved, pollAttempt, pollDelayMs, refreshInstances, refreshStatus, sourceControl, stopFlow]);

  const startDeviceFlow = async () => {
    const isCurrentRuntime = captureRuntime();
    setBusy(true);
    setOperationFailed(false);
    setTokenRejected(false);
    setOwnerProviderId(null);
    try {
      const nextFlow = await sourceControl.authStart(identity);
      if (!isCurrentRuntime()) return;
      flowRuntimeKeyRef.current = getRuntimeKey();
      setFlow(nextFlow);
      setPollAttempt(0);
      setPollDelayMs(Math.max(1, nextFlow.interval) * 1_000);
      await openExternalUrl(nextFlow.verificationUriComplete || nextFlow.verificationUri);
    } catch {
      if (isCurrentRuntime()) setOperationFailed(true);
    } finally {
      if (isCurrentRuntime()) setBusy(false);
    }
  };

  const saveToken = async () => {
    if (!token.trim() || (needsUsername && !username.trim())) return;
    const isCurrentRuntime = captureRuntime();
    setBusy(true);
    setOperationFailed(false);
    setTokenRejected(false);
    setOwnerProviderId(null);
    try {
      const nextStatus = needsUsername
        ? await sourceControl.authSetToken(identity, token.trim(), { username: username.trim() })
        : await sourceControl.authSetToken(identity, token.trim());
      if (!isCurrentRuntime()) return;
      setStatus(identity, nextStatus);
      setToken('');
      setUsername('');
      setIsAddingAccount(false);
      await refreshStatus(sourceControl, identity, { force: true });
      if (!isCurrentRuntime()) return;
      await refreshInstances(sourceControl, { force: true });
      if (!isCurrentRuntime()) return;
      onSaved?.();
    } catch (error) {
      if (!isCurrentRuntime()) return;
      if (error instanceof Error && 'code' in error && error.code === 'INVALID_TOKEN') setTokenRejected(true);
      else if (error instanceof SourceControlInstanceOtherProviderError) setOwnerProviderId(error.provider);
      else setOperationFailed(true);
    } finally {
      if (isCurrentRuntime()) setBusy(false);
    }
  };

  const saveSshUrl = async () => {
    if (!sshUrl.trim() && identity.instanceSshUrl) {
      const confirmed = await sshUrlConfirm.confirm({
        title: t('settings.sourceControl.field.sshUrl.clearTitle'),
        message: t('settings.sourceControl.field.sshUrl.clearMessage'),
        action: t('settings.sourceControl.field.sshUrl.clearAction'),
        destructive: true,
      });
      if (!confirmed) return;
    }
    const isCurrentRuntime = captureRuntime();
    setBusy(true);
    setSshUrlFailed(false);
    setSshUrlInvalid(false);
    try {
      await sourceControl.authSetSshUrl(identity, sshUrl.trim() || null);
      if (!isCurrentRuntime()) return;
      await refreshInstances(sourceControl, { force: true });
      if (!isCurrentRuntime()) return;
      onSaved?.();
    } catch (error) {
      if (!isCurrentRuntime()) return;
      if (error instanceof Error && 'code' in error && error.code === 'INVALID_SSH_URL') setSshUrlInvalid(true);
      else setSshUrlFailed(true);
    } finally {
      if (isCurrentRuntime()) setBusy(false);
    }
  };

  const saveAliases = async () => {
    const isCurrentRuntime = captureRuntime();
    setBusy(true);
    setAliasError(null);
    try {
      await sourceControl.setInstanceAliases(identity, parseAliasesText(aliases));
      if (!isCurrentRuntime()) return;
      await refreshInstances(sourceControl, { force: true });
      if (!isCurrentRuntime()) return;
      if (useSourceControlAuthStore.getState().identitiesError) {
        setAliasError('failed');
        return;
      }
      onSaved?.();
    } catch (error) {
      if (!isCurrentRuntime()) return;
      setAliasError(error instanceof SourceControlInstanceAliasError ? { reason: error.reason, alias: error.alias } : 'failed');
    } finally {
      if (isCurrentRuntime()) setBusy(false);
    }
  };

  const removeAccount = async (accountId: string) => {
    const isCurrentRuntime = captureRuntime();
    setBusy(true);
    setOperationFailed(false);
    setTokenRejected(false);
    setOwnerProviderId(null);
    try {
      await sourceControl.authDisconnect(identity, accountId);
      if (!isCurrentRuntime()) return;
      await refreshStatus(sourceControl, identity, { force: true });
      if (!isCurrentRuntime()) return;
      await refreshInstances(sourceControl, { force: true });
    } catch {
      if (isCurrentRuntime()) setOperationFailed(true);
    } finally {
      if (isCurrentRuntime()) setBusy(false);
    }
  };

  const switchToAccount = async (accountId: string) => {
    const isCurrentRuntime = captureRuntime();
    setBusy(true);
    setOperationFailed(false);
    setTokenRejected(false);
    setOwnerProviderId(null);
    try {
      const nextStatus = await sourceControl.authActivate(identity, accountId);
      if (!isCurrentRuntime()) return;
      setStatus(identity, nextStatus, accountId);
      const instances = await refreshInstances(sourceControl, { force: true });
      if (!isCurrentRuntime()) return;
      if (instances.some((item) => item.provider === identity.provider && item.instance === identity.instance)) {
        onSaved?.();
      }
    } catch {
      if (isCurrentRuntime()) setOperationFailed(true);
    } finally {
      if (isCurrentRuntime()) setBusy(false);
    }
  };

  const toggleCli = async () => {
    if (!cli) return;
    const isCurrentRuntime = captureRuntime();
    setBusy(true);
    setOperationFailed(false);
    setTokenRejected(false);
    setOwnerProviderId(null);
    try {
      await sourceControl.authSetCliDisabled(identity, !cli.disabled);
      if (!isCurrentRuntime()) return;
      await refreshStatus(sourceControl, identity, { force: true });
    } catch {
      if (isCurrentRuntime()) setOperationFailed(true);
    } finally {
      if (isCurrentRuntime()) setBusy(false);
    }
  };

  const pendingFor = (key: string) => (busy && pressed?.key === key ? 'pending' as const : null);
  const press = async (key: string, action: () => Promise<void>) => {
    const entry = { key };
    setPressed(entry);
    try {
      await action();
    } finally {
      setPressed((current) => (current === entry ? null : current));
    }
  };

  const cancelAddAccount = () => {
    setIsAddingAccount(false);
    setFlow(null);
    setPollDelayMs(0);
    setPollAttempt(0);
    setToken('');
    setUsername('');
    setOperationFailed(false);
    setTokenRejected(false);
    setOwnerProviderId(null);
  };

  const methods = new Set(descriptor.auth.methods.filter((method) => capabilities?.authenticationMethods[method].available));
  const connectMethods = descriptor.auth.methods.filter((method): method is ConnectMethod => (
    (method === 'device' || method === 'pat') && methods.has(method)
  ));
  const accountMethod: ConnectMethod | null = accounts.some((account) => account.source === 'pat')
    ? 'pat'
    : accounts.some((account) => account.source === 'oauth') ? 'device' : null;
  const defaultMethod = accountMethod && connectMethods.includes(accountMethod) ? accountMethod : connectMethods[0] ?? null;
  const method = chosenMethod && connectMethods.includes(chosenMethod) ? chosenMethod : defaultMethod;
  const scopes = descriptor.auth.token?.scopes.join(', ') ?? '';
  const createTokenUrl = tokenCreationUrl(descriptor, identity.instance);
  const connected = accounts.length > 0;
  const showConnectionMethods = !connected || isAddingAccount;
  let statusMessage: string | null;
  if (authEntry?.isLoading) {
    statusMessage = t('settings.sourceControl.status.checking');
  } else if (tokenRejected) {
    statusMessage = t(copy.tokenRejected, { provider });
  } else if (ownerProviderId) {
    statusMessage = t('settings.sourceControl.instance.otherProvider', { provider: ownerProvider.label });
  } else if (operationFailed || capabilitiesFailed || statusReadFailed) {
    statusMessage = t(copy.operationFailed);
  } else if (accounts.length > 0) {
    statusMessage = null;
  } else {
    statusMessage = serviceLogin?.hint ?? t(copy.notConnected);
  }

  return (
    <div className="space-y-3 py-4 first:pt-0 last:pb-0">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="typography-ui-label truncate font-medium text-foreground" title={identity.instance}>
            {identity.instance.replace(/^https?:\/\//, '')}
          </div>
          {statusMessage ? (
            <div className="typography-meta mt-0.5 text-muted-foreground">
              {statusMessage}
            </div>
          ) : null}
        </div>
        {capabilitiesFailed || statusReadFailed ? (
          <Button size="sm" variant="outline" disabled={busy || authEntry?.isLoading} onClick={() => setCapabilitiesAttempt((attempt) => attempt + 1)}>
            {t('sessionAuth.error.retry')}
          </Button>
        ) : null}
      </div>

      {takesSshUrl ? (
        <SettingsFieldRow
          label={t('settings.sourceControl.field.sshUrl.label')}
          info={t('settings.sourceControl.field.sshUrl.info')}
          description={sshUrlInvalid
            ? t('settings.sourceControl.field.sshUrl.invalid')
            : sshUrlFailed ? t(copy.operationFailed) : undefined}
        >
          <div className={`${SETTINGS_CONTROL_CLUSTER_CLASS} flex flex-col gap-2 @xl:flex-row @xl:items-center`}>
            <Input
              className="w-full min-w-0"
              value={sshUrl}
              onChange={(event) => setSshUrl(event.target.value)}
              placeholder={t('settings.sourceControl.field.sshUrl.placeholder')}
              aria-label={t('settings.sourceControl.field.sshUrl.label')}
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
            />
            <Button
              className="w-full @xl:w-auto"
              aria-busy={pendingFor('ssh-url') === 'pending'}
              onClick={() => void press('ssh-url', saveSshUrl)}
              disabled={busy || sshUrl.trim() === (identity.instanceSshUrl ?? '')}
            >
              <ButtonFeedback state={pendingFor('ssh-url')}>{t('settings.common.actions.saveChanges')}</ButtonFeedback>
            </Button>
          </div>
        </SettingsFieldRow>
      ) : null}

      {takesAliases ? (
        <SettingsFieldRow
          label={t('settings.sourceControl.field.aliases.label')}
          info={t('settings.sourceControl.field.aliases.info')}
          description={aliasError === 'failed'
            ? t(copy.operationFailed)
            : aliasError?.reason === 'taken'
              ? t('settings.sourceControl.field.aliases.taken', { alias: aliasesText([aliasError.alias]) })
              : aliasError?.reason === 'invalid'
                ? t('settings.sourceControl.field.aliases.invalid', { alias: aliasError.alias })
                : undefined}
        >
          <div className={`${SETTINGS_CONTROL_CLUSTER_CLASS} flex flex-col gap-2 @xl:flex-row @xl:items-center`}>
            <Input
              className="w-full min-w-0"
              value={aliases}
              onChange={(event) => setAliases(event.target.value)}
              placeholder={t('settings.sourceControl.field.aliases.placeholder')}
              aria-label={t('settings.sourceControl.field.aliases.label')}
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
            />
            <Button
              className="w-full @xl:w-auto"
              aria-busy={pendingFor('aliases') === 'pending'}
              onClick={() => void press('aliases', saveAliases)}
              disabled={busy || parseAliasesText(aliases).join(', ') === storedAliasesText}
            >
              <ButtonFeedback state={pendingFor('aliases')}>{t('settings.common.actions.saveChanges')}</ButtonFeedback>
            </Button>
          </div>
        </SettingsFieldRow>
      ) : null}

      {accounts.length > 0 ? (
        <div>
          <SourceControlAccountList
            accounts={accounts}
            avatarAlt={(username) => username}
            currentLabel={t('settings.sourceControl.accounts.inUse')}
            sourceLabel={(account) => account.source === 'cli'
              ? serviceLogin ? provider : t(copy.cliLabel, { cli: cliName })
              : t(getManagedCredentialSourceLabelKey(account.source))}
            statusLabel={(account) => account.status === 'valid'
              ? null
              : t('settings.sourceControl.accounts.needsAuthentication')}
            renderActions={(account) => serviceOnly && account.source === 'cli' ? null : (
              <>
                {account.status === 'invalid' && account.source !== 'cli' ? (
                  <Button size="sm" variant="outline" onClick={() => setIsAddingAccount(true)} disabled={busy}>
                    {t('settings.sourceControl.actions.reauthenticate')}
                  </Button>
                ) : null}
                {account.status === 'valid' && !account.current ? (
                  <Button size="sm" variant="outline" onClick={() => void press(`use:${account.id}`, () => switchToAccount(account.id))} disabled={busy} aria-busy={pendingFor(`use:${account.id}`) === 'pending'}>
                    <ButtonFeedback state={pendingFor(`use:${account.id}`)}>{account.source === 'cli' ? t(copy.useCli, { cli: cliName }) : t('settings.sourceControl.actions.use')}</ButtonFeedback>
                  </Button>
                ) : null}
                <Button
                  size="sm"
                  variant="destructive"
                  onClick={() => void press(`remove:${account.id}`, () => account.source === 'cli' ? toggleCli() : removeAccount(account.id))}
                  disabled={busy}
                  aria-busy={pendingFor(`remove:${account.id}`) === 'pending'}
                >
                  <ButtonFeedback state={pendingFor(`remove:${account.id}`)}>{account.source === 'cli' ? t(copy.disableCli, { cli: cliName }) : t('settings.sourceControl.actions.remove')}</ButtonFeedback>
                </Button>
              </>
            )}
          />
        </div>
      ) : null}

      {connected && connectMethods.length > 0 && !isAddingAccount && (
        <div>
          <Button size="sm" variant="outline" onClick={() => setIsAddingAccount(true)} disabled={busy}>
            {t('settings.github.page.actions.addAccount')}
          </Button>
        </div>
      )}

      {showConnectionMethods && (
        <div className={SETTINGS_FIELDS_STACK_CLASS}>
          {connectMethods.length > 1 && !flow && (
            <SettingsFieldRow label={t('settings.sourceControl.method.label')}>
              <SettingsChipGroup<ConnectMethod>
                aria-label={t('settings.sourceControl.method.label')}
                value={method ?? connectMethods[0]}
                options={connectMethods.map((value) => ({
                  value,
                  label: t(value === 'device' ? copy.deviceLabel : copy.tokenLabel),
                }))}
                onChange={setChosenMethod}
              />
            </SettingsFieldRow>
          )}
          {method === 'device' && !flow && (
            <SettingsFieldRow label={t(copy.deviceLabel)}>
              <Button size="sm" onClick={() => void press('connect', startDeviceFlow)} disabled={busy} aria-busy={pendingFor('connect') === 'pending'}><ButtonFeedback state={pendingFor('connect')}>{t(copy.connect, { provider })}</ButtonFeedback></Button>
            </SettingsFieldRow>
          )}
          {flow && (
            <DeviceFlowCode
              code={flow.userCode}
              description={t(copy.deviceWaiting, { provider })}
              openLabel={t(copy.openProvider, { provider })}
              onOpen={() => void openExternalUrl(flow.verificationUriComplete || flow.verificationUri)}
              onCancel={cancelAddAccount}
            />
          )}
          {method === 'pat' && !flow && needsUsername && (
            <SettingsFieldRow label={t('settings.sourceControl.field.username.label')} info={t('settings.sourceControl.field.username.info', { provider })}>
              <div className={SETTINGS_CONTROL_CLUSTER_CLASS}>
                <Input
                  className="w-full min-w-0"
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  aria-label={t('settings.sourceControl.field.username.label')}
                  autoComplete="off"
                  autoCapitalize="off"
                  spellCheck={false}
                />
              </div>
            </SettingsFieldRow>
          )}
          {method === 'pat' && !flow && (
            <SettingsFieldRow
              label={t(copy.tokenLabel)}
              info={t(copy.tokenInfo, { scopes, provider })}
              description={createTokenUrl || scopes ? (
                <span className="flex flex-col items-start gap-0.5">
                  {createTokenUrl ? (
                    <Button size="sm" variant="link" className="h-auto p-0" onClick={() => void openExternalUrl(createTokenUrl)}>
                      {t(copy.createToken)}
                    </Button>
                  ) : null}
                  {scopes ? <span>{t(copy.tokenScopes, { scopes })}</span> : null}
                </span>
              ) : undefined}
            >
              <div className={`${SETTINGS_CONTROL_CLUSTER_CLASS} flex flex-col gap-2 @xl:flex-row @xl:items-center`}>
                <Input
                  className="w-full min-w-0"
                  type="password"
                  value={token}
                  onChange={(event) => setToken(event.target.value)}
                  aria-label={t(copy.tokenLabel)}
                  // external: https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Attributes/autocomplete#new-password Browsers can ignore off; new-password prevents filling a saved sign-in password.
                  autoComplete="new-password"
                />
                <Button className="w-full @xl:w-auto" onClick={() => void press('token', saveToken)} disabled={busy || !token.trim() || (needsUsername && !username.trim())} aria-busy={pendingFor('token') === 'pending'}><ButtonFeedback state={pendingFor('token')}>{t('settings.common.actions.saveChanges')}</ButtonFeedback></Button>
              </div>
            </SettingsFieldRow>
          )}
          {isAddingAccount && !flow && (
            <div className="flex justify-end">
              <Button size="sm" variant="ghost" onClick={cancelAddAccount} disabled={busy}>
                {t('settings.common.actions.cancel')}
              </Button>
            </div>
          )}
        </div>
      )}

      {!serviceOnly && descriptor.auth.methods.includes('cli') && cli && (cli.disabled || cli.active || (connected && cli.available))
        && (cli.disabled || !accounts.some((account) => account.source === 'cli')) && (
        <div>
          <SettingsFieldRow label={t(copy.cliLabel, { cli: cliName })} info={t(copy.cliInfo, { cli: cliName })}>
            <Button size="sm" variant="outline" onClick={() => void press('cli', toggleCli)} disabled={busy} aria-busy={pendingFor('cli') === 'pending'}>
              <ButtonFeedback state={pendingFor('cli')}>{cli.disabled ? t(copy.enableCli, { cli: cliName }) : t(copy.disableCli, { cli: cliName })}</ButtonFeedback>
            </Button>
          </SettingsFieldRow>
        </div>
      )}
      {sshUrlConfirm.dialog}
    </div>
  );
};
