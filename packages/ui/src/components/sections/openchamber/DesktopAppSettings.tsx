import * as React from 'react';

import { Button } from '@/components/ui/button';
import {
  getDesktopKeepAwake,
  getDesktopLaunchAtLogin,
  getDesktopMiniChatGlobalShortcut,
  getDesktopMinimizeToTray,
  isDesktopKeepAwakeMode,
  isDesktopLocalOriginActive,
  isDesktopShell,
  restartDesktopApp,
  setDesktopKeepAwake,
  setDesktopLaunchAtLogin,
  setDesktopMiniChatGlobalShortcut,
  setDesktopMinimizeToTray,
  DESKTOP_KEEP_AWAKE_MODES,
  type DesktopKeepAwakeMode,
} from '@/lib/desktop';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useI18n, type I18nKey } from '@/lib/i18n';
import { isDesktopServerServiceActive } from '@/lib/desktopServerService';
import { useDesktopServerService } from '@/hooks/useDesktopServerService';
import { loadDesktopSettings, reportSettingsSaveState, updateDesktopSettings } from '@/lib/persistence';
import { formatShortcutForDisplay, getCustomizableShortcutActions, UNASSIGNED_SHORTCUT } from '@/lib/shortcuts';
import {
  SettingsSection,
  SettingsCheckboxRow,
  SettingsFieldRow,
  SETTINGS_HELPER_CLASS,
  SETTINGS_OPTION_STACK_CLASS,
  SETTINGS_SELECT_ROW_TRIGGER_CLASS,
} from '@/components/sections/shared/SettingsSection';
import { useUIStore } from '@/stores/useUIStore';

import { DesktopQuakeModeSettings } from './DesktopQuakeModeSettings';
import { DesktopServerSection } from './DesktopServerSettings';
import { saveDesktopRestartDrafts, useDesktopRestartDrafts } from './desktopRestartDrafts';
import { ShortcutRecordingDialog } from './ShortcutRecordingDialog';
import { useDesktopQuakeMode } from './useDesktopQuakeMode';

const KEEP_AWAKE_MODE_LABEL_KEYS = {
  off: 'settings.mobileApp.keepScreenAwake.option.off',
  working: 'settings.mobileApp.keepScreenAwake.option.working',
  plugged: 'settings.openchamber.desktopNetwork.option.keepAwakePlugged',
  'working-or-plugged': 'settings.openchamber.desktopNetwork.option.keepAwakeWorkingOrPlugged',
  always: 'settings.mobileApp.keepScreenAwake.option.always',
} as const satisfies Record<DesktopKeepAwakeMode, I18nKey>;

const SettingsErrorLine: React.FC<{ message: string | null }> = ({ message }) => (
  message ? <p className="typography-micro text-[var(--status-error)]">{message}</p> : null
);

export const DesktopAppSettings: React.FC = () => {
  const { t } = useI18n();
  const serverSectionShown = isDesktopServerServiceActive();
  const serverService = useDesktopServerService(serverSectionShown);
  const loginStartsOnlyServer = serverService.status?.keepRunning === true && serverService.status.blockedReason === null;
  const isLocalDesktop = isDesktopShell() && isDesktopLocalOriginActive();
  const isMacDesktop = isLocalDesktop
    && typeof window !== 'undefined'
    && window.__OPENCHAMBER_PLATFORM__ === 'darwin';
  const isLinuxDesktop = isLocalDesktop
    && typeof window !== 'undefined'
    && window.__OPENCHAMBER_PLATFORM__ === 'linux';
  const dockBadgeSupported = isDesktopShell()
    && typeof window !== 'undefined'
    && window.__OPENCHAMBER_PLATFORM__ === 'darwin';
  const dockBadgeEnabled = useUIStore((state) => state.dockBadgeEnabled);
  const setDockBadgeEnabled = useUIStore((state) => state.setDockBadgeEnabled);
  const [isLoading, setIsLoading] = React.useState(true);
  const [isSaving, setIsSaving] = React.useState(false);
  const [launchAtLoginSupported, setLaunchAtLoginSupported] = React.useState(false);
  const [launchAtLoginEnabled, setLaunchAtLoginEnabled] = React.useState(false);
  const [isSavingLaunchAtLogin, setIsSavingLaunchAtLogin] = React.useState(false);
  const [minimizeToTraySupported, setMinimizeToTraySupported] = React.useState(false);
  const [minimizeToTrayEnabled, setMinimizeToTrayEnabled] = React.useState(false);
  const [isSavingMinimizeToTray, setIsSavingMinimizeToTray] = React.useState(false);
  const [savedMacMenuBarEnabled, setSavedMacMenuBarEnabled] = React.useState(true);
  const [draftMacMenuBarEnabled, setDraftMacMenuBarEnabled] = React.useState(true);
  const [savedLinuxNativeFrame, setSavedLinuxNativeFrame] = React.useState(false);
  const [draftLinuxNativeFrame, setDraftLinuxNativeFrame] = React.useState(false);
  const [keepAwakeSupported, setKeepAwakeSupported] = React.useState(false);
  const [supportsPowerSource, setSupportsPowerSource] = React.useState(false);
  const [keepAwakeMode, setKeepAwakeMode] = React.useState<DesktopKeepAwakeMode>('off');
  const [isSavingKeepAwake, setIsSavingKeepAwake] = React.useState(false);
  const [appError, setAppError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!isLocalDesktop || (!isMacDesktop && !isLinuxDesktop)) {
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
        const macMenuBarEnabled = data.desktopMacMenuBarEnabled !== false;
        setSavedMacMenuBarEnabled(macMenuBarEnabled);
        setDraftMacMenuBarEnabled(macMenuBarEnabled);
        const linuxNativeFrame = data.desktopLinuxNativeFrame === true;
        setSavedLinuxNativeFrame(linuxNativeFrame);
        setDraftLinuxNativeFrame(linuxNativeFrame);
        setAppError(null);
      } catch (cause) {
        if (!cancelled) {
          setAppError(cause instanceof Error ? cause.message : t('settings.openchamber.desktopNetwork.error.loadFailed'));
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
  }, [isLinuxDesktop, isLocalDesktop, isMacDesktop, t]);

  React.useEffect(() => {
    if (!isLocalDesktop) {
      setLaunchAtLoginSupported(false);
      return;
    }

    let cancelled = false;
    void (async () => {
      const status = await getDesktopLaunchAtLogin();
      if (cancelled) {
        return;
      }
      setLaunchAtLoginSupported(status?.supported === true);
      setLaunchAtLoginEnabled(status?.enabled === true);
    })();

    return () => {
      cancelled = true;
    };
  }, [isLocalDesktop]);

  React.useEffect(() => {
    if (!isLocalDesktop) {
      setMinimizeToTraySupported(false);
      return;
    }

    let cancelled = false;
    void (async () => {
      const status = await getDesktopMinimizeToTray();
      if (cancelled) {
        return;
      }
      setMinimizeToTraySupported(status?.supported === true);
      setMinimizeToTrayEnabled(status?.enabled === true);
    })();

    return () => {
      cancelled = true;
    };
  }, [isLocalDesktop]);

  React.useEffect(() => {
    if (!isLocalDesktop) {
      setKeepAwakeSupported(false);
      return;
    }

    let cancelled = false;
    void (async () => {
      const status = await getDesktopKeepAwake();
      if (cancelled) {
        return;
      }
      setKeepAwakeSupported(status?.supported === true);
      setSupportsPowerSource(status?.supportsPowerSource === true);
      setKeepAwakeMode(status?.mode ?? 'off');
    })();

    return () => {
      cancelled = true;
    };
  }, [isLocalDesktop]);

  const restartDraftsDirty = draftMacMenuBarEnabled !== savedMacMenuBarEnabled
    || draftLinuxNativeFrame !== savedLinuxNativeFrame;
  const setRestartDraft = useDesktopRestartDrafts((state) => state.setDraft);
  const restartBlocked = useDesktopRestartDrafts((state) => Boolean(state.blocked.network));

  React.useEffect(() => {
    setRestartDraft('app', restartDraftsDirty ? {
      ...(draftMacMenuBarEnabled !== savedMacMenuBarEnabled ? { desktopMacMenuBarEnabled: draftMacMenuBarEnabled } : {}),
      ...(draftLinuxNativeFrame !== savedLinuxNativeFrame ? { desktopLinuxNativeFrame: draftLinuxNativeFrame } : {}),
    } : null, false);
  }, [draftLinuxNativeFrame, draftMacMenuBarEnabled, restartDraftsDirty, savedLinuxNativeFrame, savedMacMenuBarEnabled, setRestartDraft]);
  React.useEffect(() => () => setRestartDraft('app', null, false), [setRestartDraft]);

  const handleLaunchAtLoginToggle = React.useCallback(async () => {
    if (!launchAtLoginSupported || isSavingLaunchAtLogin) {
      return;
    }

    const nextValue = !launchAtLoginEnabled;
    setLaunchAtLoginEnabled(nextValue);
    setIsSavingLaunchAtLogin(true);
    setAppError(null);

    try {
      const status = await setDesktopLaunchAtLogin(nextValue);
      if (!status?.supported) {
        throw new Error(t('settings.openchamber.desktopNetwork.error.launchAtLoginUnsupported'));
      }
      setLaunchAtLoginEnabled(status.enabled);
    } catch (cause) {
      setLaunchAtLoginEnabled(!nextValue);
      setAppError(cause instanceof Error ? cause.message : t('settings.openchamber.desktopNetwork.error.launchAtLoginSaveFailed'));
    } finally {
      setIsSavingLaunchAtLogin(false);
    }
  }, [isSavingLaunchAtLogin, launchAtLoginEnabled, launchAtLoginSupported, t]);

  const handleMinimizeToTrayToggle = React.useCallback(async () => {
    if (!minimizeToTraySupported || isSavingMinimizeToTray) {
      return;
    }

    const nextValue = !minimizeToTrayEnabled;
    setMinimizeToTrayEnabled(nextValue);
    setIsSavingMinimizeToTray(true);
    setAppError(null);

    try {
      const status = await setDesktopMinimizeToTray(nextValue);
      if (!status) {
        throw new Error(t('settings.openchamber.desktopNetwork.error.minimizeToTraySaveFailed'));
      }
      if (!status.supported) {
        throw new Error(t('settings.openchamber.desktopNetwork.error.minimizeToTrayUnsupported'));
      }
      setMinimizeToTrayEnabled(status.enabled);
    } catch (cause) {
      setMinimizeToTrayEnabled(!nextValue);
      setAppError(cause instanceof Error ? cause.message : t('settings.openchamber.desktopNetwork.error.minimizeToTraySaveFailed'));
    } finally {
      setIsSavingMinimizeToTray(false);
    }
  }, [isSavingMinimizeToTray, minimizeToTrayEnabled, minimizeToTraySupported, t]);

  const handleKeepAwakeModeChange = React.useCallback(async (nextMode: DesktopKeepAwakeMode) => {
    if (!keepAwakeSupported || isSavingKeepAwake || nextMode === keepAwakeMode) {
      return;
    }

    const previousMode = keepAwakeMode;
    setKeepAwakeMode(nextMode);
    setIsSavingKeepAwake(true);
    setAppError(null);
    reportSettingsSaveState('saving');

    try {
      const status = await setDesktopKeepAwake(nextMode);
      if (!status) {
        throw new Error(t('settings.openchamber.desktopNetwork.error.keepAwakeSaveFailed'));
      }
      if (!status.supported) {
        throw new Error(t('settings.openchamber.desktopNetwork.error.keepAwakeUnsupported'));
      }
      setKeepAwakeMode(status.mode);
      reportSettingsSaveState('saved');
    } catch (cause) {
      setKeepAwakeMode(previousMode);
      reportSettingsSaveState('error');
      setAppError(cause instanceof Error ? cause.message : t('settings.openchamber.desktopNetwork.error.keepAwakeSaveFailed'));
    } finally {
      setIsSavingKeepAwake(false);
    }
  }, [isSavingKeepAwake, keepAwakeMode, keepAwakeSupported, t]);

  const handleSaveAndRestart = React.useCallback(async () => {
    setIsSaving(true);
    setAppError(null);

    try {
      if (!await saveDesktopRestartDrafts()) {
        throw new Error(t('settings.openchamber.desktopNetwork.error.saveFailed'));
      }
      setSavedMacMenuBarEnabled(draftMacMenuBarEnabled);
      setSavedLinuxNativeFrame(draftLinuxNativeFrame);

      const restarted = await restartDesktopApp();
      if (!restarted) {
        throw new Error(t('settings.openchamber.desktopNetwork.error.savedRestartFailed'));
      }
    } catch (cause) {
      setAppError(cause instanceof Error ? cause.message : t('settings.openchamber.desktopNetwork.error.saveFailed'));
      setIsSaving(false);
    }
  }, [draftLinuxNativeFrame, draftMacMenuBarEnabled, t]);

  const launchAtLoginRow = launchAtLoginSupported ? (
    <SettingsCheckboxRow
      settingsItem="sessions.desktop-launch-at-login"
      checked={launchAtLoginEnabled}
      onChange={(checked) => {
        if (checked === launchAtLoginEnabled) return;
        void handleLaunchAtLoginToggle();
      }}
      disabled={isSavingLaunchAtLogin}
      label={t('settings.openchamber.desktopNetwork.field.launchAtLogin')}
      info={t(loginStartsOnlyServer ? 'settings.openchamber.desktopNetwork.field.launchAtLoginServerDescription' : 'settings.openchamber.desktopNetwork.field.launchAtLoginDescription')}
      ariaLabel={t('settings.openchamber.desktopNetwork.field.launchAtLoginAria')}
    />
  ) : null;

  const restartPending = (
    <div className="flex flex-wrap items-center gap-2 pt-1">
      <span className={SETTINGS_HELPER_CLASS}>{t('settings.desktopApp.restartPending')}</span>
      <Button
        type="button"
        size="xs"
        onClick={handleSaveAndRestart}
        disabled={isSaving || restartBlocked}
        className="!font-normal"
      >
        {isSaving ? t('settings.common.actions.saving') : t('settings.desktopApp.restartNow')}
      </Button>
    </div>
  );

  const hasDesktopAppCheckboxes = (!serverSectionShown && launchAtLoginSupported) || isMacDesktop || isLinuxDesktop || minimizeToTraySupported || dockBadgeSupported;
  const hasDesktopAppRows = keepAwakeSupported || hasDesktopAppCheckboxes;

  return (
    <>
      {serverSectionShown ? <DesktopServerSection service={serverService} launchAtLogin={launchAtLoginRow} /> : null}
      {hasDesktopAppRows ? (
        <SettingsSection title={t('settings.layout.general.desktopApp.title')} contentClassName="space-y-3">
          {keepAwakeSupported ? (
            <SettingsFieldRow
              settingsItem="sessions.desktop-keep-awake"
              label={t('settings.openchamber.desktopNetwork.field.keepAwake')}
              info={t('settings.openchamber.desktopNetwork.field.keepAwakeDescription')}
            >
              <Select<DesktopKeepAwakeMode>
                value={keepAwakeMode}
                onValueChange={(value) => {
                  if (isDesktopKeepAwakeMode(value)) {
                    void handleKeepAwakeModeChange(value);
                  }
                }}
                disabled={isSavingKeepAwake}
              >
                <SelectTrigger
                  aria-label={t('settings.openchamber.desktopNetwork.field.keepAwakeAria')}
                  className={SETTINGS_SELECT_ROW_TRIGGER_CLASS}
                >
                  <SelectValue>
                    {t(KEEP_AWAKE_MODE_LABEL_KEYS[keepAwakeMode])}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent align="end">
                  {DESKTOP_KEEP_AWAKE_MODES.filter((mode) => supportsPowerSource || (mode !== 'plugged' && mode !== 'working-or-plugged')).map((mode) => (
                    <SelectItem key={mode} value={mode}>
                      {t(KEEP_AWAKE_MODE_LABEL_KEYS[mode])}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </SettingsFieldRow>
          ) : null}

          {hasDesktopAppCheckboxes ? (
            <div className={SETTINGS_OPTION_STACK_CLASS}>
              {serverSectionShown ? null : launchAtLoginRow}

              {minimizeToTraySupported ? (
                <SettingsCheckboxRow
                  settingsItem="sessions.desktop-minimize-to-tray"
                  checked={minimizeToTrayEnabled}
                  onChange={(checked) => {
                    if (checked === minimizeToTrayEnabled) return;
                    void handleMinimizeToTrayToggle();
                  }}
                  disabled={isSavingMinimizeToTray}
                  label={t('settings.openchamber.desktopNetwork.field.minimizeToTray')}
                  info={t('settings.openchamber.desktopNetwork.field.minimizeToTrayDescription')}
                  ariaLabel={t('settings.openchamber.desktopNetwork.field.minimizeToTrayAria')}
                />
              ) : null}

              {dockBadgeSupported ? (
                <SettingsCheckboxRow
                  settingsItem="appearance.dock-badge"
                  checked={dockBadgeEnabled}
                  onChange={setDockBadgeEnabled}
                  label={t('settings.openchamber.visual.field.dockBadge')}
                  info={t('settings.openchamber.visual.field.dockBadgeHint')}
                  ariaLabel={t('settings.openchamber.visual.field.dockBadge')}
                />
              ) : null}

              {isMacDesktop ? (
                <SettingsCheckboxRow
                  settingsItem="sessions.desktop-mac-menu-bar"
                  checked={draftMacMenuBarEnabled}
                  onChange={setDraftMacMenuBarEnabled}
                  disabled={isLoading || isSaving}
                  label={t('settings.openchamber.desktopNetwork.field.macMenuBar')}
                  info={t('settings.openchamber.desktopNetwork.field.macMenuBarDescription')}
                  ariaLabel={t('settings.openchamber.desktopNetwork.field.macMenuBarAria')}
                  footer={isSaving || draftMacMenuBarEnabled !== savedMacMenuBarEnabled ? restartPending : undefined}
                />
              ) : null}

              {isLinuxDesktop ? (
                <SettingsCheckboxRow
                  settingsItem="sessions.desktop-linux-native-frame"
                  checked={draftLinuxNativeFrame}
                  onChange={setDraftLinuxNativeFrame}
                  disabled={isLoading || isSaving}
                  label={t('settings.openchamber.desktopNetwork.field.linuxNativeFrame')}
                  info={t('settings.openchamber.desktopNetwork.field.linuxNativeFrameDescription')}
                  ariaLabel={t('settings.openchamber.desktopNetwork.field.linuxNativeFrame')}
                  footer={isSaving || draftLinuxNativeFrame !== savedLinuxNativeFrame ? restartPending : undefined}
                />
              ) : null}
            </div>
          ) : null}

          <SettingsErrorLine message={appError} />
        </SettingsSection>
      ) : null}
    </>
  );
};

export const DesktopQuickAccessSettings: React.FC = () => {
  const { t } = useI18n();
  const isLocalDesktop = isDesktopShell() && isDesktopLocalOriginActive();
  const [miniChatGlobalShortcutSupported, setMiniChatGlobalShortcutSupported] = React.useState(false);
  const [miniChatGlobalShortcutCombo, setMiniChatGlobalShortcutCombo] = React.useState<string | null>(null);
  const [miniChatGlobalShortcutActive, setMiniChatGlobalShortcutActive] = React.useState(false);
  const [isSavingMiniChatGlobalShortcut, setIsSavingMiniChatGlobalShortcut] = React.useState(false);
  const [editingMiniChatGlobalShortcut, setEditingMiniChatGlobalShortcut] = React.useState(false);
  const shortcutOverrides = useUIStore((state) => state.shortcutOverrides);
  const setShortcutOverride = useUIStore((state) => state.setShortcutOverride);
  const miniChatGlobalShortcutAction = React.useMemo(
    () => getCustomizableShortcutActions().find((action) => action.id === 'mini_chat_global') ?? null,
    [],
  );
  const [quickAccessError, setQuickAccessError] = React.useState<string | null>(null);
  const quake = useDesktopQuakeMode(isLocalDesktop, setQuickAccessError);
  const { release: releaseQuakeShortcut } = quake;
  const miniChatRecorderOverrides = React.useMemo(
    () => (quake.combo ? { ...shortcutOverrides, quake_mode_global: quake.combo } : shortcutOverrides),
    [quake.combo, shortcutOverrides],
  );

  React.useEffect(() => {
    if (!isLocalDesktop) {
      setMiniChatGlobalShortcutSupported(false);
      return;
    }

    let cancelled = false;
    void (async () => {
      const status = await getDesktopMiniChatGlobalShortcut();
      if (cancelled) {
        return;
      }
      setMiniChatGlobalShortcutSupported(status?.supported === true);
      setMiniChatGlobalShortcutCombo(status?.combo ?? null);
      setMiniChatGlobalShortcutActive(status?.active === true);
    })();

    return () => {
      cancelled = true;
    };
  }, [isLocalDesktop]);

  const handleMiniChatGlobalShortcutSave = React.useCallback(async (combo: string | null): Promise<boolean> => {
    if (!miniChatGlobalShortcutSupported || isSavingMiniChatGlobalShortcut) {
      return false;
    }

    setIsSavingMiniChatGlobalShortcut(true);
    setQuickAccessError(null);

    try {
      const status = await setDesktopMiniChatGlobalShortcut(combo);
      if (!status?.supported) {
        throw new Error(t('settings.openchamber.desktopNetwork.error.miniChatGlobalShortcutSaveFailed'));
      }
      setMiniChatGlobalShortcutCombo(status.combo ?? null);
      setMiniChatGlobalShortcutActive(status.active === true);
      if (status.error === 'unsupported-combo') {
        setQuickAccessError(t('settings.openchamber.desktopNetwork.error.miniChatGlobalShortcutUnsupported'));
        return false;
      }
      return true;
    } catch (cause) {
      setQuickAccessError(cause instanceof Error ? cause.message : t('settings.openchamber.desktopNetwork.error.miniChatGlobalShortcutSaveFailed'));
      return false;
    } finally {
      setIsSavingMiniChatGlobalShortcut(false);
    }
  }, [isSavingMiniChatGlobalShortcut, miniChatGlobalShortcutSupported, t]);

  const handleMiniChatGlobalRecorderSave = React.useCallback((
    _actionId: string,
    combo: string,
    replaceActionId?: string,
  ) => {
    void handleMiniChatGlobalShortcutSave(combo).then((saved) => {
      if (!saved || !replaceActionId) return;
      if (replaceActionId === 'quake_mode_global') {
        releaseQuakeShortcut();
        return;
      }
      setShortcutOverride(replaceActionId, UNASSIGNED_SHORTCUT);
      void updateDesktopSettings({ shortcutOverrides: { ...shortcutOverrides, [replaceActionId]: UNASSIGNED_SHORTCUT } });
    });
  }, [handleMiniChatGlobalShortcutSave, releaseQuakeShortcut, setShortcutOverride, shortcutOverrides]);

  const releaseMiniChatGlobalShortcut = React.useCallback(() => {
    void setDesktopMiniChatGlobalShortcut(null).then((status) => {
      if (!status) return;
      setMiniChatGlobalShortcutCombo(status.combo ?? null);
      setMiniChatGlobalShortcutActive(status.active === true);
    });
  }, []);

  if (!isLocalDesktop || !(miniChatGlobalShortcutSupported || quake.supported)) {
    return null;
  }

  return (
    <SettingsSection
      title={t('settings.layout.general.quickAccess.title')}
      info={t('settings.layout.general.quickAccess.info')}
      contentClassName="space-y-2"
    >
      {miniChatGlobalShortcutSupported ? (
        <SettingsFieldRow
          settingsItem="sessions.desktop-mini-chat-global-shortcut"
          label={t('settings.openchamber.desktopNetwork.field.miniChatGlobalShortcut')}
          info={t('settings.openchamber.desktopNetwork.field.miniChatGlobalShortcutDescription')}
          description={miniChatGlobalShortcutCombo && !miniChatGlobalShortcutActive ? (
            <span className="block text-[var(--status-warning)]">
              {t('settings.openchamber.desktopNetwork.field.miniChatGlobalShortcutInactive')}
            </span>
          ) : undefined}
        >
          <kbd className="min-w-32 oc-tile-inset rounded-md px-2 py-1 text-center typography-meta text-foreground">
            {miniChatGlobalShortcutCombo
              ? formatShortcutForDisplay(miniChatGlobalShortcutCombo)
              : t('settings.openchamber.keyboardShortcuts.unassigned')}
          </kbd>
          <Button
            type="button"
            variant="secondary"
            size="xs"
            className="!font-normal"
            disabled={isSavingMiniChatGlobalShortcut}
            onClick={() => setEditingMiniChatGlobalShortcut(true)}
          >
            {t('settings.openchamber.keyboardShortcuts.actions.edit')}
          </Button>
          {miniChatGlobalShortcutCombo ? (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              className="!font-normal"
              disabled={isSavingMiniChatGlobalShortcut}
              onClick={() => void handleMiniChatGlobalShortcutSave(null)}
            >
              {t('settings.common.actions.reset')}
            </Button>
          ) : null}
        </SettingsFieldRow>
      ) : null}

      <DesktopQuakeModeSettings
        quake={quake}
        miniChatCombo={miniChatGlobalShortcutCombo}
        onReleaseMiniChatShortcut={releaseMiniChatGlobalShortcut}
      />

      <SettingsErrorLine message={quickAccessError} />

      <ShortcutRecordingDialog
        action={editingMiniChatGlobalShortcut ? miniChatGlobalShortcutAction : null}
        overrides={miniChatRecorderOverrides}
        onSave={handleMiniChatGlobalRecorderSave}
        onOpenChange={(open) => {
          if (!open) {
            setEditingMiniChatGlobalShortcut(false);
          }
        }}
        maxChords={1}
        maxKeys={5}
      />
    </SettingsSection>
  );
};
