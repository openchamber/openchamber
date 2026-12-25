import * as React from 'react';
import { flushSync } from 'react-dom';
import { Button, ButtonFeedback } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Icon } from "@/components/icon/Icon";
import {
  SettingsSection,
  SettingsFieldRow,
  SettingsCheckboxRow,
  SettingsInset,
  SETTINGS_OPTION_STACK_CLASS,
} from '@/components/sections/shared/SettingsSection';
import { isDesktopShell, requestFileAccess } from '@/lib/desktop';
import { loadDesktopSettings, updateDesktopSettings } from '@/lib/persistence';
import { reloadOpenCodeConfiguration } from '@/stores/useAgentsStore';
import { restartOpenCodeWithFeedback } from '@/lib/restartOpenCode';
import { SHARED_SERVICE_RESTART_COMMAND } from '@/lib/sharedOpenCodeService';
import { useSharedOpenCodeService } from '@/hooks/useSharedOpenCodeService';
import { useUIStore } from '@/stores/useUIStore';
import { useEnterprisePolicyStore } from '@/stores/useEnterprisePolicyStore';
import { useI18n } from '@/lib/i18n';
import { toast } from '@/components/ui';
import { cn } from '@/lib/utils';
import { ExternalOpenCodePluginBanner } from './ExternalOpenCodePluginBanner';

const normalizeBinaryPath = (value: string): string => {
  const trimmed = value.trim();
  const quoted = trimmed.length >= 2
    && ((trimmed.startsWith('"') && trimmed.endsWith('"'))
      || (trimmed.startsWith("'") && trimmed.endsWith("'")));
  return quoted ? trimmed.slice(1, -1).trim() : trimmed;
};

export const OpenCodeCliSettings: React.FC = () => {
  const { t } = useI18n();
  const pinnedBinary = useEnterprisePolicyStore((state) => state.opencodeBinary);
  const [value, setValue] = React.useState('');
  const [savedValue, setSavedValue] = React.useState('');
  const [useSharedService, setUseSharedService] = React.useState(false);
  const [connectionRefreshKey, setConnectionRefreshKey] = React.useState(0);
  const connectedToSharedService = useSharedOpenCodeService(connectionRefreshKey);
  const [isLoading, setIsLoading] = React.useState(true);
  const [busy, setBusy] = React.useState<'path' | 'shared-service' | 'restart' | null>(null);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const saveRef = React.useRef<HTMLButtonElement>(null);
  const showOpenCodeUpdateNotifications = useUIStore((state) => state.showOpenCodeUpdateNotifications);
  const setShowOpenCodeUpdateNotifications = useUIStore((state) => state.setShowOpenCodeUpdateNotifications);
  const savedNotificationsRef = React.useRef(showOpenCodeUpdateNotifications);
  const notificationsSaveRef = React.useRef(0);

  const locked = isLoading || busy !== null;
  const pathDirty = !isLoading && normalizeBinaryPath(value) !== savedValue;
  const pathActionsShown = pathDirty || busy === 'path';
  const canBrowse = isDesktopShell() && pinnedBinary === null;

  React.useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const data = await loadDesktopSettings();
        if (cancelled || !data) {
          return;
        }
        setValue(data.opencodeBinary ?? '');
        setSavedValue(normalizeBinaryPath(data.opencodeBinary ?? ''));
        setUseSharedService(data.useGlobalOpenCodeService === true);
      } catch {
        // ignore
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleBrowse = async () => {
    try {
      const selected = await requestFileAccess();
      if (selected.success && selected.path && selected.path.trim().length > 0) {
        setValue(selected.path.trim());
      }
    } catch {
      // ignore
    }
  };

  const reloadOpenCode = () => reloadOpenCodeConfiguration({
    message: t('settings.openchamber.opencodeCli.actions.restartingOpenCode'),
    scopes: ['all'],
  });

  const finish = () => {
    setBusy(null);
    setConnectionRefreshKey((key) => key + 1);
  };

  const restorePathFocus = (target: HTMLElement | null) => {
    const active = document.activeElement;
    if (active && active !== document.body && active !== saveRef.current) return;
    target?.focus();
  };

  const handleSaveAndReload = async (pressedFromKeyboard: boolean) => {
    const next = normalizeBinaryPath(value);
    let pathSaved = false;
    setBusy('path');
    try {
      const saved = await updateDesktopSettings({ opencodeBinary: next }).catch(() => ({ ok: false }));
      if (!saved.ok) {
        toast.error(t('settings.common.status.saveFailed'));
        return;
      }
      pathSaved = true;
      setValue(next);
      setSavedValue(next);
      await reloadOpenCode();
    } catch (error) {
      // SAFETY: reloadOpenCodeConfiguration is the only thrower here, and it
      // tags the Error it raises with `requiresManualRestart` for exactly this
      // case — an external OpenCode that OpenChamber may not restart.
      if ((error as Error & { requiresManualRestart?: boolean })?.requiresManualRestart) {
        toast.warning(t('settings.openchamber.opencodeCli.restart.manualRequired'));
        return;
      }
      toast.error(t('settings.openchamber.opencodeCli.restart.failed'));
    } finally {
      flushSync(finish);
      if (pressedFromKeyboard) restorePathFocus(pathSaved ? inputRef.current : saveRef.current);
    }
  };

  const handleCancelPath = () => {
    setValue(savedValue);
    inputRef.current?.focus();
  };

  const handleRestart = async () => {
    setBusy('restart');
    try {
      await restartOpenCodeWithFeedback(t);
    } finally {
      finish();
    }
  };

  const handleShowUpdateNotificationsChange = async (enabled: boolean) => {
    const turn = ++notificationsSaveRef.current;
    setShowOpenCodeUpdateNotifications(enabled);
    const saved = await updateDesktopSettings({ showOpenCodeUpdateNotifications: enabled }).catch(() => ({ ok: false }));
    if (saved.ok) savedNotificationsRef.current = enabled;
    if (saved.ok || turn !== notificationsSaveRef.current) return;
    setShowOpenCodeUpdateNotifications(savedNotificationsRef.current);
    toast.error(t('settings.common.status.saveFailed'));
  };

  const handleUseSharedServiceChange = async (enabled: boolean) => {
    const previous = useSharedService;
    let written = false;
    setUseSharedService(enabled);
    setBusy('shared-service');
    try {
      const saved = await updateDesktopSettings({ useGlobalOpenCodeService: enabled });
      if (!saved.ok) {
        throw new Error(t('settings.common.status.saveFailed'));
      }
      written = true;
      await reloadOpenCode();
    } catch (error) {
      const restored = await updateDesktopSettings({ useGlobalOpenCodeService: previous }).catch(() => ({ ok: false }));
      setUseSharedService(written && !restored.ok ? enabled : previous);
      const reason = error instanceof Error && error.message ? error.message : t('settings.openchamber.opencodeCli.restart.failed');
      toast.error(t('settings.openchamber.opencodeCli.sharedServiceSwitchFailed', { reason }));
    } finally {
      finish();
    }
  };

  return (
    <SettingsSection title={t('settings.openchamber.opencodeCli.title')}>
      <SettingsFieldRow
        settingsItem="sessions.opencode-binary"
        label={t('settings.openchamber.opencodeCli.field.binaryPath')}
        info={(
          <>
            {t('settings.openchamber.opencodeCli.tipPrefix')}
            {' '}
            <span className="font-mono">OPENCODE_BINARY</span>
            {' '}
            {t('settings.openchamber.opencodeCli.tipMiddle')}
            {' '}
            <span className="font-mono">~/.config/openchamber/settings.json</span>
            {'.'}
          </>
        )}
        description={pinnedBinary ? t('settings.openchamber.opencodeCli.field.pinnedByAdministrator') : undefined}
        alignEnd={false}
        controlClassName="@xl:w-[20rem]"
      >
        <div className="relative min-w-0 flex-1">
          <Input
            ref={inputRef}
            value={pinnedBinary ?? value}
            onChange={(e) => setValue(e.target.value)}
            placeholder={t('settings.openchamber.opencodeCli.field.binaryPathPlaceholder')}
            aria-label={t('settings.openchamber.opencodeCli.field.binaryPath')}
            disabled={locked || pinnedBinary !== null}
            className={cn('font-mono text-xs', canBrowse && 'pe-9')}
          />
          {canBrowse ? (
            <Button
              variant="ghost"
              size="icon"
              onClick={() => void handleBrowse()}
              disabled={locked}
              className="absolute inset-y-0.5 inset-e-0.5 size-7"
              aria-label={t('settings.openchamber.opencodeCli.actions.browseAria')}
              title={t('settings.openchamber.opencodeCli.actions.browse')}
            >
              <Icon name="folder" className="size-4" />
            </Button>
          ) : null}
        </div>
      </SettingsFieldRow>

      {pinnedBinary === null ? (
        <div
          data-path-actions={pathActionsShown ? 'shown' : 'hidden'}
          className={cn('flex flex-wrap items-center gap-1 pt-1 @xl:ps-64', !pathActionsShown && 'invisible')}
        >
          <Button
            ref={saveRef}
            size="sm"
            onClick={(event) => {
              const pressedFromKeyboard = event.detail === 0;
              void handleSaveAndReload(pressedFromKeyboard);
            }}
            disabled={locked || !pathDirty}
            aria-busy={busy === 'path'}
          >
            <ButtonFeedback state={busy === 'path' ? 'pending' : null}>
              {t('settings.openchamber.opencodeCli.actions.saveAndReload')}
            </ButtonFeedback>
          </Button>
          <Button variant="ghost" size="sm" onClick={handleCancelPath} disabled={locked || !pathDirty}>
            {t('settings.common.actions.cancel')}
          </Button>
        </div>
      ) : null}

      <SettingsInset className={cn(SETTINGS_OPTION_STACK_CLASS, pinnedBinary === null && 'pt-2')}>
        <SettingsCheckboxRow
          settingsItem="sessions.opencode-shared-service"
          checked={useSharedService}
          onChange={(enabled) => void handleUseSharedServiceChange(enabled)}
          disabled={locked}
          loading={busy === 'shared-service'}
          label={t('settings.openchamber.opencodeCli.field.useSharedService')}
          info={t('settings.openchamber.opencodeCli.field.useSharedServiceInfo')}
          ariaLabel={t('settings.openchamber.opencodeCli.field.useSharedServiceAria')}
        />

        <ExternalOpenCodePluginBanner refreshKey={connectionRefreshKey} />

        <SettingsCheckboxRow
          settingsItem="sessions.opencode-update-notifications"
          checked={showOpenCodeUpdateNotifications}
          onChange={(enabled) => void handleShowUpdateNotificationsChange(enabled)}
          label={t('settings.openchamber.opencodeCli.field.showUpdateNotifications')}
          ariaLabel={t('settings.openchamber.opencodeCli.field.showUpdateNotificationsAria')}
        />
      </SettingsInset>

      <SettingsInset className="space-y-1.5" settingsItem="sessions.opencode-restart">
        <Button
          variant="outline"
          onClick={() => void handleRestart()}
          disabled={locked || connectedToSharedService}
          aria-busy={busy === 'restart'}
        >
          <ButtonFeedback state={busy === 'restart' ? 'pending' : null}>
            {t('settings.openchamber.opencodeCli.actions.restart')}
          </ButtonFeedback>
        </Button>
        {connectedToSharedService ? (
          <p className="typography-meta text-muted-foreground">
            {t('settings.openchamber.opencodeCli.restart.sharedServiceCommand')}{' '}
            <span className="font-mono">{SHARED_SERVICE_RESTART_COMMAND}</span>
          </p>
        ) : null}
      </SettingsInset>
    </SettingsSection>
  );
};
