import React from 'react';
import { Button, ButtonFeedback } from '@/components/ui/button';
import { toast } from '@/components/ui';
import { getRegisteredRuntimeAPIs } from '@/contexts/runtimeAPIRegistry';
import { getSourceControlAuthKey, useSourceControlAuthStore } from '@/stores/useSourceControlAuthStore';
import type { SourceControlDeviceFlowStart } from '@/lib/api/types';
import { openExternalUrl } from '@/lib/url';
import { useI18n } from '@/lib/i18n';
import { SettingsFieldRow } from '@/components/sections/shared/SettingsSection';
import { GITHUB_SOURCE_CONTROL_IDENTITY } from '@/lib/source-control/identity';
import { getRuntimeKey, subscribeRuntimeEndpointWillChange } from '@/lib/runtime-switch';
import { SourceControlAccountList } from './SourceControlAccountList';
import { DeviceFlowCode } from './DeviceFlowCode';

export const GitHubComAccountSection: React.FC = () => {
  const { t } = useI18n();
  const sourceControl = getRegisteredRuntimeAPIs()?.sourceControl;
  const authKey = getSourceControlAuthKey(GITHUB_SOURCE_CONTROL_IDENTITY);
  const authEntry = useSourceControlAuthStore((state) => state.entries[authKey]);
  const status = authEntry?.status ?? null;
  const isLoading = authEntry?.isLoading ?? false;
  const hasChecked = authEntry?.hasChecked ?? false;
  const refreshStatus = useSourceControlAuthStore((state) => state.refreshStatus);
  const refreshInstances = useSourceControlAuthStore((state) => state.refreshInstances);
  const setStatus = useSourceControlAuthStore((state) => state.setStatus);

  const [isBusy, setIsBusy] = React.useState(false);
  const [pressed, setPressed] = React.useState<{ key: string } | null>(null);
  const [flow, setFlow] = React.useState<SourceControlDeviceFlowStart | null>(null);
  const [pollIntervalMs, setPollIntervalMs] = React.useState<number | null>(null);
  const [pollAttempt, setPollAttempt] = React.useState(0);
  const flowRuntimeKeyRef = React.useRef('');
  const runtimeGenerationRef = React.useRef(0);
  const captureRuntime = React.useCallback(() => {
    const runtimeKey = getRuntimeKey();
    const generation = runtimeGenerationRef.current;
    return () => generation === runtimeGenerationRef.current && runtimeKey === getRuntimeKey();
  }, []);

  const stopPolling = React.useCallback(() => setPollIntervalMs(null), []);

  const stopFlow = React.useCallback(() => {
    flowRuntimeKeyRef.current = '';
    setFlow(null);
    stopPolling();
  }, [stopPolling]);

  React.useEffect(() => {
    const unsubscribe = subscribeRuntimeEndpointWillChange(() => {
      runtimeGenerationRef.current += 1;
      setIsBusy(false);
      setPressed(null);
      stopFlow();
    });
    return () => {
      runtimeGenerationRef.current += 1;
      unsubscribe();
    };
  }, [stopFlow]);

  const readOnOpenRef = React.useRef(false);
  React.useEffect(() => {
    if (sourceControl && (!hasChecked || !readOnOpenRef.current)) {
      readOnOpenRef.current = true;
      void refreshStatus(sourceControl, GITHUB_SOURCE_CONTROL_IDENTITY);
    }
    return () => {
      stopPolling();
    };
  }, [hasChecked, refreshStatus, sourceControl, stopPolling]);

  const startConnect = React.useCallback(async () => {
    const isCurrentRuntime = captureRuntime();
    setIsBusy(true);
    try {
      if (!sourceControl) return;
      const payload = await sourceControl.authStart(GITHUB_SOURCE_CONTROL_IDENTITY);
      if (!isCurrentRuntime()) return;

      flowRuntimeKeyRef.current = getRuntimeKey();
      setFlow(payload);
      setPollAttempt(0);
      setPollIntervalMs(Math.max(1, payload.interval) * 1000);

      const url = payload.verificationUriComplete || payload.verificationUri;
      void openExternalUrl(url);
    } catch (error) {
      if (isCurrentRuntime()) {
        console.error('Failed to start GitHub connect:', error);
        toast.error(t('settings.github.page.toast.startConnectFailed'));
      }
    } finally {
      if (isCurrentRuntime()) setIsBusy(false);
    }
  }, [captureRuntime, sourceControl, t]);

  React.useEffect(() => {
    if (!flow?.flowId || !pollIntervalMs) {
      return;
    }
    const poll = async () => {
      const isCurrentRuntime = captureRuntime();
      if (flowRuntimeKeyRef.current !== getRuntimeKey()) {
        stopFlow();
        return;
      }

      try {
        if (!sourceControl) throw new Error('Source control runtime API unavailable');
        const result = await sourceControl.authComplete(GITHUB_SOURCE_CONTROL_IDENTITY, flow.flowId);
        if (!isCurrentRuntime() || flowRuntimeKeyRef.current !== getRuntimeKey()) return;
        if (result.status === 'connected') {
          stopFlow();
          await refreshStatus(sourceControl, GITHUB_SOURCE_CONTROL_IDENTITY, { force: true });
          if (!isCurrentRuntime()) return;
          await refreshInstances(sourceControl, { force: true });
          if (!isCurrentRuntime()) return;
          toast.success(t('settings.github.page.toast.connected'));
          return;
        }

        if (result.status === 'pending' && result.slowDown) {
          setPollIntervalMs((prev) => (prev ? prev + 5000 : 5000));
        }
        if (result.status === 'pending') setPollAttempt((attempt) => attempt + 1);

        if (result.status === 'error') {
          toast.error(result.message || t('settings.github.page.toast.authorizationFailed'));
          stopFlow();
        }
      } catch (error) {
        if (isCurrentRuntime() && flowRuntimeKeyRef.current === getRuntimeKey()) {
          console.warn('GitHub polling failed:', error);
          setPollAttempt((attempt) => attempt + 1);
        }
      }
    };

    const timer = window.setTimeout(() => {
      void poll();
    }, pollIntervalMs);

    return () => window.clearTimeout(timer);
  }, [captureRuntime, flow, pollAttempt, pollIntervalMs, refreshInstances, refreshStatus, sourceControl, stopFlow, t]);

  const pendingFor = (key: string) => (isBusy && pressed?.key === key ? 'pending' as const : null);
  const press = async (key: string, action: () => Promise<void>) => {
    const entry = { key };
    setPressed(entry);
    try {
      await action();
    } finally {
      setPressed((current) => (current === entry ? null : current));
    }
  };

  const toggleGhCli = React.useCallback(async (disabled: boolean) => {
    const isCurrentRuntime = captureRuntime();
    setIsBusy(true);
    try {
      if (!sourceControl) return;
      await sourceControl.authSetCliDisabled(GITHUB_SOURCE_CONTROL_IDENTITY, disabled);
      if (!isCurrentRuntime()) return;
      await refreshStatus(sourceControl, GITHUB_SOURCE_CONTROL_IDENTITY, { force: true });
      if (!isCurrentRuntime()) return;
      toast.success(disabled ? t('settings.github.page.toast.ghCliDisabled') : t('settings.github.page.toast.ghCliEnabled'));
    } catch (error) {
      if (isCurrentRuntime()) {
        console.error('Failed to update gh CLI setting:', error);
        toast.error(t('settings.github.page.toast.ghCliUpdateFailed'));
      }
    } finally {
      if (isCurrentRuntime()) setIsBusy(false);
    }
  }, [captureRuntime, refreshStatus, sourceControl, t]);

  const switchToAccount = React.useCallback(async (accountId: string) => {
    const isCurrentRuntime = captureRuntime();
    setIsBusy(true);
    try {
      if (!sourceControl) return;
      const nextStatus = await sourceControl.authActivate(GITHUB_SOURCE_CONTROL_IDENTITY, accountId);
      if (isCurrentRuntime()) setStatus(GITHUB_SOURCE_CONTROL_IDENTITY, nextStatus, accountId);
    } catch (error) {
      if (isCurrentRuntime()) {
        console.error('Failed to switch GitHub account:', error);
        toast.error(t('settings.github.page.toast.switchFailed'));
      }
    } finally {
      if (isCurrentRuntime()) setIsBusy(false);
    }
  }, [captureRuntime, setStatus, sourceControl, t]);

  const removeAccount = React.useCallback(async (accountId: string) => {
    const isCurrentRuntime = captureRuntime();
    setIsBusy(true);
    try {
      stopFlow();
      if (!sourceControl) return;
      await sourceControl.authDisconnect(GITHUB_SOURCE_CONTROL_IDENTITY, accountId);
      if (!isCurrentRuntime()) return;
      await refreshStatus(sourceControl, GITHUB_SOURCE_CONTROL_IDENTITY, { force: true });
      if (!isCurrentRuntime()) return;
      await refreshInstances(sourceControl, { force: true });
      if (!isCurrentRuntime()) return;
      toast.success(t('settings.github.page.toast.disconnected'));
    } catch (error) {
      if (isCurrentRuntime()) {
        console.error('Failed to remove GitHub account:', error);
        toast.error(t('settings.github.page.toast.disconnectFailed'));
      }
    } finally {
      if (isCurrentRuntime()) setIsBusy(false);
    }
  }, [captureRuntime, refreshInstances, refreshStatus, sourceControl, stopFlow, t]);

  if (isLoading && !hasChecked) {
    return <p className="typography-meta text-muted-foreground">{t('settings.sourceControl.status.checking')}</p>;
  }

  const accounts = status?.accounts ?? [];
  const ghCli = status?.cli ?? null;
  const refreshError = status?.status === 'unreachable' || status?.status === 'temporarily-unavailable'
    ? status.message || t('sessionAuth.error.networkRetry')
    : null;
  const showCliFallback = Boolean(ghCli?.available && !ghCli.active && (!ghCli.user || ghCli.disabled));

  return (
    <div className="space-y-3">
      {refreshError && (
        <SettingsFieldRow label={t('sessionAuth.error.networkTitle')} description={refreshError}>
          <Button
            size="sm"
            variant="outline"
            disabled={isBusy || isLoading || !sourceControl}
            onClick={() => {
              if (sourceControl) void refreshStatus(sourceControl, GITHUB_SOURCE_CONTROL_IDENTITY, { force: true });
            }}
          >
            {t('sessionAuth.error.retry')}
          </Button>
        </SettingsFieldRow>
      )}
      {accounts.length === 0 ? (
        !refreshError && <p className="typography-meta text-muted-foreground">{t('settings.github.page.status.notConnected')}</p>
      ) : (
        <SourceControlAccountList
          accounts={accounts}
          avatarAlt={(username) => t('settings.github.page.avatarAlt.withLogin', { login: username })}
          currentLabel={t('settings.sourceControl.accounts.inUse')}
          sourceLabel={(account) => account.source === 'cli'
            ? t('settings.sourceControl.accountSource.cli')
            : t('settings.sourceControl.accountSource.oauth')}
          statusLabel={(account) => account.status === 'valid'
            ? null
            : t('settings.sourceControl.accounts.needsAuthentication')}
          renderActions={(account) => (
            <>
              {account.status === 'invalid' ? (
                <Button size="sm" variant="outline" onClick={() => void press(`reauthenticate:${account.id}`, startConnect)} disabled={isBusy} aria-busy={pendingFor(`reauthenticate:${account.id}`) === 'pending'}>
                  <ButtonFeedback state={pendingFor(`reauthenticate:${account.id}`)}>{t('settings.sourceControl.actions.reauthenticate')}</ButtonFeedback>
                </Button>
              ) : null}
              {account.status === 'valid' && !account.current ? (
                <Button size="sm" variant="outline" onClick={() => void press(`use:${account.id}`, () => switchToAccount(account.id))} disabled={isBusy} aria-busy={pendingFor(`use:${account.id}`) === 'pending'}>
                  <ButtonFeedback state={pendingFor(`use:${account.id}`)}>{t('settings.sourceControl.actions.use')}</ButtonFeedback>
                </Button>
              ) : null}
              <Button
                size="sm"
                variant="destructive"
                onClick={() => void press(`remove:${account.id}`, () => account.source === 'cli' ? toggleGhCli(true) : removeAccount(account.id))}
                disabled={isBusy}
                aria-busy={pendingFor(`remove:${account.id}`) === 'pending'}
              >
                <ButtonFeedback state={pendingFor(`remove:${account.id}`)}>{account.source === 'cli' ? t('settings.github.page.ghCli.actions.disable') : t('settings.sourceControl.actions.remove')}</ButtonFeedback>
              </Button>
            </>
          )}
        />
      )}

      {flow ? (
        <DeviceFlowCode
          code={flow.userCode}
          description={t('settings.github.page.flow.description')}
          openLabel={t('settings.github.page.actions.openGithub')}
          onOpen={() => void openExternalUrl(flow.verificationUriComplete || flow.verificationUri)}
          onCancel={stopFlow}
          disabled={isBusy}
        />
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant={accounts.length > 0 ? 'outline' : 'default'}
            onClick={() => void press('connect', startConnect)}
            disabled={isBusy}
            aria-busy={pendingFor('connect') === 'pending'}
          >
            <ButtonFeedback state={pendingFor('connect')}>{accounts.length > 0 ? t('settings.github.page.actions.addAccount') : t('settings.github.page.actions.connect')}</ButtonFeedback>
          </Button>
        </div>
      )}

      {showCliFallback && ghCli ? (
        <SettingsFieldRow
          label={t('settings.github.page.ghCli.title')}
          description={ghCli.disabled
            ? t('settings.github.page.ghCli.disabledDescription')
            : t('settings.github.page.ghCli.availableDescription')}
          className="border-t border-[var(--surface-subtle)] pt-3"
        >
          <Button
            size="sm"
            variant="outline"
            onClick={() => void press('cli', () => toggleGhCli(!ghCli.disabled))}
            disabled={isBusy}
            aria-busy={pendingFor('cli') === 'pending'}
          >
            <ButtonFeedback state={pendingFor('cli')}>
              {ghCli.disabled
                ? t('settings.github.page.ghCli.actions.enable')
                : t('settings.github.page.ghCli.actions.disable')}
            </ButtonFeedback>
          </Button>
        </SettingsFieldRow>
      ) : null}
    </div>
  );
};
