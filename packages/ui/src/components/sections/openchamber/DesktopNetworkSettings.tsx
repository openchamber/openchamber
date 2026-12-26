import * as React from 'react';

import { Button, ButtonFeedback } from '@/components/ui/button';
import { PasswordInput } from '@/components/ui/password-input';
import {
  getDesktopLanAddress,
  isDesktopLocalOriginActive,
  isDesktopShell,
  restartDesktopApp,
} from '@/lib/desktop';
import { useI18n } from '@/lib/i18n';
import { loadDesktopSettings } from '@/lib/persistence';
import { getRuntimeApiBaseUrl } from '@/lib/runtime-switch';
import {
  SettingsSection,
  SettingsCheckboxRow,
  SettingsStackedField,
} from '@/components/sections/shared/SettingsSection';
import { useEnterprisePolicyStore } from '@/stores/useEnterprisePolicyStore';

import { saveDesktopRestartDrafts, useDesktopRestartDrafts } from './desktopRestartDrafts';

export const DesktopNetworkSettings: React.FC = () => {
  const { t } = useI18n();
  const isLocalDesktop = isDesktopShell() && isDesktopLocalOriginActive();
  const [savedValue, setSavedValue] = React.useState(false);
  const [draftValue, setDraftValue] = React.useState(false);
  const [hasSavedPassword, setHasSavedPassword] = React.useState(false);
  const [draftPassword, setDraftPassword] = React.useState('');
  const [removePassword, setRemovePassword] = React.useState(false);
  const [lanAccessActive, setLanAccessActive] = React.useState(false);
  const [lanAccessBlockedReason, setLanAccessBlockedReason] = React.useState<string | null>(null);
  const [isLoading, setIsLoading] = React.useState(true);
  const [isSaving, setIsSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [lanAddress, setLanAddress] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!isLocalDesktop) {
      setIsLoading(false);
      return;
    }

    let cancelled = false;
    void (async () => {
      try {
        const data = await loadDesktopSettings();
        if (!data) {
          throw new Error(t('settings.openchamber.desktopNetwork.error.loadFailed'));
        }
        if (cancelled) {
          return;
        }

        const enabled = data.desktopLanAccessEnabled === true;
        setSavedValue(enabled);
        setDraftValue(enabled);
        setHasSavedPassword(data.hasDesktopUiPassword === true);
        setDraftPassword('');
        setRemovePassword(false);
        setLanAccessActive(data.desktopLanAccessActive === true);
        setLanAccessBlockedReason(data.desktopLanAccessBlockedReason ?? null);
        setError(null);
      } catch (cause) {
        if (!cancelled) {
          setError(cause instanceof Error ? cause.message : t('settings.openchamber.desktopNetwork.error.loadFailed'));
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isLocalDesktop, t]);

  React.useEffect(() => {
    if (!isLocalDesktop || !draftValue) {
      setLanAddress(null);
      return;
    }

    let cancelled = false;

    void (async () => {
      const address = await getDesktopLanAddress();
      if (!cancelled) {
        setLanAddress(address);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [draftValue, isLocalDesktop]);

  const nextPassword = draftPassword.trim();
  const passwordDirty = nextPassword.length > 0 || removePassword;
  const isDirty = draftValue !== savedValue || passwordDirty;
  const currentPort = React.useMemo(() => {
    if (typeof window === 'undefined') {
      return null;
    }

    const runtimeApiBaseUrl = getRuntimeApiBaseUrl();
    const portSource = runtimeApiBaseUrl || window.location.href;
    let parsed = 0;
    try {
      parsed = Number(new URL(portSource).port);
    } catch {
      parsed = Number(window.location.port);
    }
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  }, []);
  const passwordWillBeSet = nextPassword.length > 0 || (hasSavedPassword && !removePassword);
  const lanRequiresPassword = draftValue && !passwordWillBeSet;
  const lanUrl = draftValue && (lanAccessActive || !lanRequiresPassword) && lanAddress && currentPort
    ? `http://${lanAddress}:${currentPort}`
    : null;
  const lanBlockedByMissingPassword = savedValue && !lanAccessActive && lanAccessBlockedReason === 'missing-password';
  const lanBlockedByEnterprise = useEnterprisePolicyStore((state) => state.networkAccessBlocked)
    || lanAccessBlockedReason === 'enterprise-mode';
  const setRestartDraft = useDesktopRestartDrafts((state) => state.setDraft);
  const hasPendingRestart = useDesktopRestartDrafts((state) => Boolean(state.patches.app || state.patches.network));
  const saveDisabled = isLoading || isSaving || !hasPendingRestart || lanRequiresPassword;

  React.useEffect(() => {
    setRestartDraft('network', isDirty && !lanRequiresPassword ? {
      ...(draftValue !== savedValue ? { desktopLanAccessEnabled: draftValue } : {}),
      ...(nextPassword ? { desktopUiPassword: nextPassword } : removePassword ? { desktopUiPassword: '' } : {}),
    } : null, lanRequiresPassword);
  }, [draftValue, isDirty, lanRequiresPassword, nextPassword, removePassword, savedValue, setRestartDraft]);
  React.useEffect(() => () => setRestartDraft('network', null, false), [setRestartDraft]);

  const handlePasswordChange = React.useCallback((value: string) => {
    setDraftPassword(value);
    if (value.trim()) {
      setRemovePassword(false);
    }
  }, []);

  const handleRemovePassword = React.useCallback(() => {
    setDraftPassword('');
    setRemovePassword(true);
    setDraftValue(false);
  }, []);

  const handleSaveAndRestart = React.useCallback(async () => {
    setIsSaving(true);
    setError(null);

    try {
      if (!await saveDesktopRestartDrafts()) {
        throw new Error(t('settings.openchamber.desktopNetwork.error.saveFailed'));
      }

      setSavedValue(draftValue);
      if (nextPassword) {
        setHasSavedPassword(true);
      } else if (removePassword) {
        setHasSavedPassword(false);
      }
      setDraftPassword('');
      setRemovePassword(false);

      const restarted = await restartDesktopApp();
      if (!restarted) {
        throw new Error(t('settings.openchamber.desktopNetwork.error.savedRestartFailed'));
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('settings.openchamber.desktopNetwork.error.saveFailed'));
      setIsSaving(false);
    }
  }, [draftValue, nextPassword, removePassword, t]);

  if (!isLocalDesktop) {
    return null;
  }

  return (
    <SettingsSection title={t('settings.layout.general.network.title')} contentClassName="space-y-4">
      <SettingsStackedField
        settingsItem="sessions.desktop-ui-password"
        label={(
          <label htmlFor="desktop-ui-password">
            {t('settings.openchamber.desktopPassword.field.password')}
          </label>
        )}
        info={t('settings.openchamber.desktopPassword.field.passwordDescription')}
      >
        <PasswordInput
          id="desktop-ui-password"
          wrapperClassName="flex-1"
          maskOnly={hasSavedPassword && !removePassword && !draftPassword}
          value={draftPassword}
          onChange={(event) => handlePasswordChange(event.target.value)}
          placeholder={t(hasSavedPassword && !removePassword
            ? 'settings.openchamber.desktopPassword.field.passwordSetPlaceholder'
            : 'settings.openchamber.desktopPassword.field.passwordPlaceholder')}
          disabled={isLoading || isSaving}
          required={draftValue && !passwordWillBeSet}
          aria-invalid={lanRequiresPassword}
        />
        {hasSavedPassword && !removePassword ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleRemovePassword}
            disabled={isLoading || isSaving}
            className="shrink-0"
          >
            {t('settings.openchamber.desktopPassword.actions.removePassword')}
          </Button>
        ) : null}
      </SettingsStackedField>

      <SettingsCheckboxRow
        settingsItem="sessions.desktop-lan-access"
        control="checkbox"
        checked={draftValue && !lanBlockedByEnterprise}
        onChange={setDraftValue}
        disabled={isLoading || isSaving || lanBlockedByEnterprise}
        label={t('settings.openchamber.desktopNetwork.field.allowLanAccess')}
        info={t('settings.openchamber.desktopNetwork.field.allowLanAccessDescription')}
        description={lanBlockedByEnterprise ? (
          <span className="block">{t('settings.openchamber.desktopNetwork.field.enterpriseBlocked')}</span>
        ) : (
          <>
            <span className="block text-[var(--status-warning)]/85">
              {t('settings.openchamber.desktopNetwork.field.warning')}
            </span>
            {lanRequiresPassword || lanBlockedByMissingPassword ? (
              <span className="block text-[var(--status-warning)]/85">
                {t('settings.openchamber.desktopNetwork.field.passwordRequiredWarning')}
              </span>
            ) : null}
          </>
        )}
        ariaLabel={t('settings.openchamber.desktopNetwork.field.allowLanAccessAria')}
      />

      {lanUrl && !lanBlockedByEnterprise ? (
        <p className="typography-meta text-muted-foreground">
          {lanAccessActive
            ? t('settings.openchamber.desktopNetwork.hint.openNow')
            : t('settings.openchamber.desktopNetwork.hint.openAfterRestart')}
          <span className="font-mono text-foreground">{lanUrl}</span>
        </p>
      ) : null}

      {error ? (
        <p className="typography-micro text-[var(--status-error)]">{error}</p>
      ) : null}

      <Button
        type="button"
        onClick={handleSaveAndRestart}
        disabled={saveDisabled}
        aria-busy={isSaving}
      >
        <ButtonFeedback state={isSaving ? 'pending' : null}>{t('settings.openchamber.desktopNetwork.actions.saveAndRestart')}</ButtonFeedback>
      </Button>
    </SettingsSection>
  );
};
