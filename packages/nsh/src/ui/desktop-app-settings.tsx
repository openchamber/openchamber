import { cleanup, effect, signal, Text, View } from "nsh";
import type { JSX } from "nsh";

import { DESKTOP_KEEP_AWAKE_MODES, isDesktopKeepAwakeMode } from "@/lib/desktop";
import type { DesktopKeepAwakeMode } from "@/lib/desktop";
import type { DesktopServerServiceStatus } from "@/lib/desktopServerService";
import { loadDesktopSettings, reportSettingsSaveState, updateDesktopSettings } from "@/lib/persistence";
import type { CustomizableShortcutAction } from "@/lib/shortcuts/schema";
import { useUIStore } from "@/stores/useUIStore";

import { t } from "../lib/i18n";
import { memo, select } from "../state/bind";
import { Button } from "./button";
import { DesktopQuakeModeSettings } from "./desktop-quake-mode-settings";
import { DesktopServerSection } from "./desktop-server-settings";
import { Select } from "./select";
import {
  SETTINGS_HELPER_CLASS,
  SETTINGS_OPTION_STACK_CLASS,
  SETTINGS_SELECT_ROW_TRIGGER_CLASS,
  SettingsCheckboxRow,
  SettingsFieldRow,
  SettingsSection,
} from "./settings-section";
import { ShortcutRecordingDialog } from "./shortcut-recording-dialog";

type ToggleStatus = { supported: boolean; enabled: boolean };
type MiniChatShortcutStatus = { supported: boolean; combo: string | null; active: boolean; error?: "unsupported-combo" };
type KeepAwakeModeStatus = { supported: boolean; supportsPowerSource: boolean; mode: DesktopKeepAwakeMode };
type RestartPatch = { desktopMacMenuBarEnabled?: boolean; desktopLinuxNativeFrame?: boolean };

export type DesktopAppBridge = {
  isShell: boolean;
  isLocalOrigin: boolean;
  platform: string | null;
  getLaunchAtLogin: () => Promise<ToggleStatus | null>;
  setLaunchAtLogin: (enabled: boolean) => Promise<ToggleStatus | null>;
  getMinimizeToTray: () => Promise<ToggleStatus | null>;
  setMinimizeToTray: (enabled: boolean) => Promise<ToggleStatus | null>;
  getKeepAwake: () => Promise<KeepAwakeModeStatus | null>;
  setKeepAwake: (mode: DesktopKeepAwakeMode) => Promise<KeepAwakeModeStatus | null>;
  getMiniChatGlobalShortcut: () => Promise<MiniChatShortcutStatus | null>;
  setMiniChatGlobalShortcut: (combo: string | null) => Promise<MiniChatShortcutStatus | null>;
  restart: () => Promise<boolean>;
};

export type DesktopServerServiceState = {
  status: DesktopServerServiceStatus | null;
  loaded: boolean;
  refresh: () => Promise<void>;
};

export type DesktopRestartDrafts = {
  setDraft: (owner: "app", patch: RestartPatch | null, blocked: boolean) => void;
  networkBlocked: () => boolean;
  save: () => Promise<boolean>;
};

export type DesktopQuakeState = {
  supported: boolean;
  enabled: boolean;
  combo: string | null;
  storedCombo: string | null;
  active: boolean;
  heightFraction: number;
  isSaving: boolean;
  setEnabled: (enabled: boolean) => void;
  saveShortcut: (combo: string | null) => Promise<boolean>;
  setHeight: (heightFraction: number) => void;
  release: () => void;
};

export type DesktopShortcuts = {
  format: (combo: string) => string;
  getCustomizableShortcutActions: () => readonly CustomizableShortcutAction[];
  miniChatAction: CustomizableShortcutAction | null;
  unassigned: string;
};

const NO_BRIDGE: DesktopAppBridge = {
  isShell: false,
  isLocalOrigin: false,
  platform: null,
  getLaunchAtLogin: async () => null,
  setLaunchAtLogin: async () => null,
  getMinimizeToTray: async () => null,
  setMinimizeToTray: async () => null,
  getKeepAwake: async () => null,
  setKeepAwake: async () => null,
  getMiniChatGlobalShortcut: async () => null,
  setMiniChatGlobalShortcut: async () => null,
  restart: async () => false,
};

const NO_DRAFTS: DesktopRestartDrafts = {
  setDraft: () => undefined,
  networkBlocked: () => false,
  save: async () => false,
};

const NO_QUAKE: DesktopQuakeState = {
  supported: false,
  enabled: false,
  combo: null,
  storedCombo: null,
  active: false,
  heightFraction: 1,
  isSaving: false,
  setEnabled: () => undefined,
  saveShortcut: async () => false,
  setHeight: () => undefined,
  release: () => undefined,
};

const KEEP_AWAKE_LABELS = {
  off: "settings.mobileApp.keepScreenAwake.option.off",
  working: "settings.mobileApp.keepScreenAwake.option.working",
  plugged: "settings.openchamber.desktopNetwork.option.keepAwakePlugged",
  "working-or-plugged": "settings.openchamber.desktopNetwork.option.keepAwakeWorkingOrPlugged",
  always: "settings.mobileApp.keepScreenAwake.option.always",
} as const satisfies Record<DesktopKeepAwakeMode, string>;

const MICRO = "text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";

function SettingsErrorLine(props: { message: string | null; testID?: string }) {
  return () => (props.message ? <Text testID={props.testID} class={`${MICRO} text-status-error`}>{props.message}</Text> : null);
}

function useToggle(read: () => Promise<ToggleStatus | null>, active: () => boolean) {
  const supported = signal(false);
  const enabled = signal(false);
  const saving = signal(false);
  effect(() => {
    if (!active()) {
      supported.set(false);
      return;
    }
    let cancelled = false;
    void read().then((status) => {
      if (cancelled) return;
      supported.set(status?.supported === true);
      enabled.set(status?.enabled === true);
    });
    cleanup(() => {
      cancelled = true;
    });
  });
  return { supported, enabled, saving };
}

export type DesktopAppSettingsProps = {
  desktop?: DesktopAppBridge;
  serverService?: DesktopServerServiceState;
  restartDrafts?: DesktopRestartDrafts;
  testID?: string;
};

export function DesktopAppSettings(props: DesktopAppSettingsProps) {
  const desktop = () => props.desktop ?? NO_BRIDGE;
  const drafts = () => props.restartDrafts ?? NO_DRAFTS;
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);
  const serverSectionShown = () => props.serverService !== undefined;
  const isLocalDesktop = () => desktop().isShell && desktop().isLocalOrigin;
  const isMacDesktop = () => isLocalDesktop() && desktop().platform === "darwin";
  const isLinuxDesktop = () => isLocalDesktop() && desktop().platform === "linux";
  const dockBadgeSupported = () => desktop().isShell && desktop().platform === "darwin";
  const dockBadgeEnabled = select(useUIStore, (state) => state.dockBadgeEnabled);

  const isLoading = signal(true);
  const isSaving = signal(false);
  const savedMacMenuBar = signal(true);
  const draftMacMenuBar = signal(true);
  const savedLinuxNativeFrame = signal(false);
  const draftLinuxNativeFrame = signal(false);
  const appError = signal<string | null>(null);

  const launchAtLogin = useToggle(() => desktop().getLaunchAtLogin(), isLocalDesktop);
  const minimizeToTray = useToggle(() => desktop().getMinimizeToTray(), isLocalDesktop);
  const keepAwake = signal<KeepAwakeModeStatus | null>(null);
  const savingKeepAwake = signal(false);
  effect(() => {
    if (!isLocalDesktop()) {
      keepAwake.set(null);
      return;
    }
    let cancelled = false;
    void desktop().getKeepAwake().then((status) => {
      if (!cancelled) keepAwake.set(status);
    });
    cleanup(() => {
      cancelled = true;
    });
  });

  effect(() => {
    if (!isLocalDesktop() || (!isMacDesktop() && !isLinuxDesktop())) {
      isLoading.set(false);
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const data = await loadDesktopSettings();
        if (!data) throw new Error(t("settings.openchamber.desktopNetwork.error.loadFailed"));
        if (cancelled) return;
        const macMenuBar = data.desktopMacMenuBarEnabled !== false;
        savedMacMenuBar.set(macMenuBar);
        draftMacMenuBar.set(macMenuBar);
        const linuxNativeFrame = data.desktopLinuxNativeFrame === true;
        savedLinuxNativeFrame.set(linuxNativeFrame);
        draftLinuxNativeFrame.set(linuxNativeFrame);
        appError.set(null);
      } catch (cause) {
        if (!cancelled) appError.set(cause instanceof Error ? cause.message : t("settings.openchamber.desktopNetwork.error.loadFailed"));
      } finally {
        if (!cancelled) isLoading.set(false);
      }
    })();
    cleanup(() => {
      cancelled = true;
    });
  });

  effect(() => {
    const patch: RestartPatch = {};
    if (draftMacMenuBar() !== savedMacMenuBar()) patch.desktopMacMenuBarEnabled = draftMacMenuBar();
    if (draftLinuxNativeFrame() !== savedLinuxNativeFrame()) patch.desktopLinuxNativeFrame = draftLinuxNativeFrame();
    drafts().setDraft("app", Object.keys(patch).length > 0 ? patch : null, false);
  });
  cleanup(() => drafts().setDraft("app", null, false));

  const toggle = async (
    state: ReturnType<typeof useToggle>,
    write: (enabled: boolean) => Promise<ToggleStatus | null>,
    nullMessage: string | null,
    unsupportedMessage: string,
    failedMessage: string,
  ) => {
    if (!state.supported() || state.saving()) return;
    const nextValue = !state.enabled();
    state.enabled.set(nextValue);
    state.saving.set(true);
    appError.set(null);
    try {
      const status = await write(nextValue);
      if (!status && nullMessage) throw new Error(nullMessage);
      if (!status?.supported) throw new Error(unsupportedMessage);
      state.enabled.set(status.enabled);
    } catch (cause) {
      state.enabled.set(!nextValue);
      appError.set(cause instanceof Error ? cause.message : failedMessage);
    } finally {
      state.saving.set(false);
    }
  };

  const toggleLaunchAtLogin = () => toggle(
    launchAtLogin,
    (enabled) => desktop().setLaunchAtLogin(enabled),
    null,
    t("settings.openchamber.desktopNetwork.error.launchAtLoginUnsupported"),
    t("settings.openchamber.desktopNetwork.error.launchAtLoginSaveFailed"),
  );
  const toggleMinimizeToTray = () => toggle(
    minimizeToTray,
    (enabled) => desktop().setMinimizeToTray(enabled),
    t("settings.openchamber.desktopNetwork.error.minimizeToTraySaveFailed"),
    t("settings.openchamber.desktopNetwork.error.minimizeToTrayUnsupported"),
    t("settings.openchamber.desktopNetwork.error.minimizeToTraySaveFailed"),
  );
  const chooseKeepAwake = async (mode: DesktopKeepAwakeMode) => {
    const previous = keepAwake();
    if (!previous?.supported || savingKeepAwake() || mode === previous.mode) return;
    keepAwake.set({ ...previous, mode });
    savingKeepAwake.set(true);
    appError.set(null);
    reportSettingsSaveState("saving");
    try {
      const status = await desktop().setKeepAwake(mode);
      if (!status) throw new Error(t("settings.openchamber.desktopNetwork.error.keepAwakeSaveFailed"));
      if (!status.supported) throw new Error(t("settings.openchamber.desktopNetwork.error.keepAwakeUnsupported"));
      keepAwake.set(status);
      reportSettingsSaveState("saved");
    } catch (cause) {
      keepAwake.set(previous);
      reportSettingsSaveState("error");
      appError.set(cause instanceof Error ? cause.message : t("settings.openchamber.desktopNetwork.error.keepAwakeSaveFailed"));
    } finally {
      savingKeepAwake.set(false);
    }
  };
  const keepAwakeRow = () => (
    <SettingsFieldRow
      settingsItem="sessions.desktop-keep-awake"
      label={t("settings.openchamber.desktopNetwork.field.keepAwake")}
      info={t("settings.openchamber.desktopNetwork.field.keepAwakeDescription")}
    >
      <Select
        testID={part("keep-awake")}
        label={t("settings.openchamber.desktopNetwork.field.keepAwakeAria")}
        value={keepAwake()?.mode ?? "off"}
        options={DESKTOP_KEEP_AWAKE_MODES
          .filter((mode) => keepAwake()?.supportsPowerSource || (mode !== "plugged" && mode !== "working-or-plugged"))
          .map((mode) => ({ value: mode, title: t(KEEP_AWAKE_LABELS[mode]) }))}
        onValueChange={(mode) => {
          if (isDesktopKeepAwakeMode(mode)) void chooseKeepAwake(mode);
        }}
        disabled={savingKeepAwake()}
        triggerClass={SETTINGS_SELECT_ROW_TRIGGER_CLASS}
        align="end"
      />
    </SettingsFieldRow>
  );

  const saveAndRestart = async () => {
    isSaving.set(true);
    appError.set(null);
    try {
      if (!await drafts().save()) throw new Error(t("settings.openchamber.desktopNetwork.error.saveFailed"));
      savedMacMenuBar.set(draftMacMenuBar());
      savedLinuxNativeFrame.set(draftLinuxNativeFrame());
      if (!await desktop().restart()) throw new Error(t("settings.openchamber.desktopNetwork.error.savedRestartFailed"));
    } catch (cause) {
      appError.set(cause instanceof Error ? cause.message : t("settings.openchamber.desktopNetwork.error.saveFailed"));
      isSaving.set(false);
    }
  };

  const restartPending = (): JSX.Element => (
    <View testID={part("restart-pending")} class="flex-row flex-wrap items-center gap-2 pt-1">
      <Text class={SETTINGS_HELPER_CLASS}>{t("settings.desktopApp.restartPending")}</Text>
      <Button testID={part("restart")} size="xs" onPress={() => void saveAndRestart()} disabled={isSaving() || drafts().networkBlocked()} class="font-normal">
        <Text>{isSaving() ? t("settings.common.actions.saving") : t("settings.desktopApp.restartNow")}</Text>
      </Button>
    </View>
  );

  const keepAwakeSupported = memo(() => keepAwake()?.supported === true);

  return () => {
    const service = props.serverService;
    const loginStartsOnlyServer = service?.status?.keepRunning === true && service.status.blockedReason === null;
    const launchAtLoginRow = launchAtLogin.supported() ? (
      <SettingsCheckboxRow
        testID={part("launch-at-login")}
        settingsItem="sessions.desktop-launch-at-login"
        checked={launchAtLogin.enabled()}
        onChange={(checked: boolean) => {
          if (checked === launchAtLogin.enabled()) return;
          void toggleLaunchAtLogin();
        }}
        disabled={launchAtLogin.saving()}
        label={t("settings.openchamber.desktopNetwork.field.launchAtLogin")}
        info={loginStartsOnlyServer
          ? t("settings.openchamber.desktopNetwork.field.launchAtLoginServerDescription")
          : t("settings.openchamber.desktopNetwork.field.launchAtLoginDescription")}
        ariaLabel={t("settings.openchamber.desktopNetwork.field.launchAtLoginAria")}
      />
    ) : null;
    const hasCheckboxes = (!serverSectionShown() && launchAtLogin.supported())
      || isMacDesktop() || isLinuxDesktop() || minimizeToTray.supported() || dockBadgeSupported();
    const hasDesktopAppRows = keepAwakeSupported() || hasCheckboxes;
    if (!service && !hasDesktopAppRows) return null;
    const saving = isSaving();
    const loading = isLoading();

    return (
      <View testID={props.testID} class="flex-col">
        {service ? <DesktopServerSection service={service} launchAtLogin={launchAtLoginRow} /> : null}
        {hasDesktopAppRows ? (
          <SettingsSection testID={part("section")} title={t("settings.layout.general.desktopApp.title")} contentClass="gap-3">
            {keepAwakeSupported() ? keepAwakeRow() : null}
            {hasCheckboxes ? <View class={SETTINGS_OPTION_STACK_CLASS}>
              {serverSectionShown() ? null : launchAtLoginRow}
              {minimizeToTray.supported() ? (
                <SettingsCheckboxRow
                  testID={part("minimize-to-tray")}
                  settingsItem="sessions.desktop-minimize-to-tray"
                  checked={minimizeToTray.enabled()}
                  onChange={(checked: boolean) => {
                    if (checked === minimizeToTray.enabled()) return;
                    void toggleMinimizeToTray();
                  }}
                  disabled={minimizeToTray.saving()}
                  label={t("settings.openchamber.desktopNetwork.field.minimizeToTray")}
                  info={t("settings.openchamber.desktopNetwork.field.minimizeToTrayDescription")}
                  ariaLabel={t("settings.openchamber.desktopNetwork.field.minimizeToTrayAria")}
                />
              ) : null}
              {dockBadgeSupported() ? (
                <SettingsCheckboxRow
                  testID={part("dock-badge")}
                  settingsItem="appearance.dock-badge"
                  checked={dockBadgeEnabled()}
                  onChange={(checked: boolean) => useUIStore.getState().setDockBadgeEnabled(checked)}
                  label={t("settings.openchamber.visual.field.dockBadge")}
                  info={t("settings.openchamber.visual.field.dockBadgeHint")}
                  ariaLabel={t("settings.openchamber.visual.field.dockBadge")}
                />
              ) : null}
              {isMacDesktop() ? (
                <SettingsCheckboxRow
                  testID={part("mac-menu-bar")}
                  settingsItem="sessions.desktop-mac-menu-bar"
                  checked={draftMacMenuBar()}
                  onChange={draftMacMenuBar.set}
                  disabled={loading || saving}
                  label={t("settings.openchamber.desktopNetwork.field.macMenuBar")}
                  info={t("settings.openchamber.desktopNetwork.field.macMenuBarDescription")}
                  ariaLabel={t("settings.openchamber.desktopNetwork.field.macMenuBarAria")}
                  footer={saving || draftMacMenuBar() !== savedMacMenuBar() ? restartPending() : undefined}
                />
              ) : null}
              {isLinuxDesktop() ? (
                <SettingsCheckboxRow
                  testID={part("linux-native-frame")}
                  settingsItem="sessions.desktop-linux-native-frame"
                  checked={draftLinuxNativeFrame()}
                  onChange={draftLinuxNativeFrame.set}
                  disabled={loading || saving}
                  label={t("settings.openchamber.desktopNetwork.field.linuxNativeFrame")}
                  info={t("settings.openchamber.desktopNetwork.field.linuxNativeFrameDescription")}
                  ariaLabel={t("settings.openchamber.desktopNetwork.field.linuxNativeFrame")}
                  footer={saving || draftLinuxNativeFrame() !== savedLinuxNativeFrame() ? restartPending() : undefined}
                />
              ) : null}
            </View> : null}
            <SettingsErrorLine testID={part("error")} message={appError()} />
          </SettingsSection>
        ) : null}
      </View>
    );
  };
}

export type DesktopQuickAccessSettingsProps = {
  desktop?: DesktopAppBridge;
  quake?: (onError: (message: string | null) => void) => () => DesktopQuakeState;
  shortcuts?: DesktopShortcuts;
  testID?: string;
};

export function DesktopQuickAccessSettings(props: DesktopQuickAccessSettingsProps) {
  const desktop = () => props.desktop ?? NO_BRIDGE;
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);
  const isLocalDesktop = () => desktop().isShell && desktop().isLocalOrigin;
  const supported = signal(false);
  const combo = signal<string | null>(null);
  const active = signal(false);
  const isSavingShortcut = signal(false);
  const editing = signal(false);
  const quickAccessError = signal<string | null>(null);
  const shortcutOverrides = select(useUIStore, (state) => state.shortcutOverrides);
  const quake = props.quake?.(quickAccessError.set) ?? (() => NO_QUAKE);

  const apply = (status: MiniChatShortcutStatus) => {
    combo.set(status.combo ?? null);
    active.set(status.active === true);
  };

  effect(() => {
    if (!isLocalDesktop()) {
      supported.set(false);
      return;
    }
    let cancelled = false;
    void desktop().getMiniChatGlobalShortcut().then((status) => {
      if (cancelled) return;
      supported.set(status?.supported === true);
      combo.set(status?.combo ?? null);
      active.set(status?.active === true);
    });
    cleanup(() => {
      cancelled = true;
    });
  });

  const saveShortcut = async (next: string | null): Promise<boolean> => {
    if (!supported() || isSavingShortcut()) return false;
    isSavingShortcut.set(true);
    quickAccessError.set(null);
    try {
      const status = await desktop().setMiniChatGlobalShortcut(next);
      if (!status?.supported) throw new Error(t("settings.openchamber.desktopNetwork.error.miniChatGlobalShortcutSaveFailed"));
      apply(status);
      if (status.error === "unsupported-combo") {
        quickAccessError.set(t("settings.openchamber.desktopNetwork.error.miniChatGlobalShortcutUnsupported"));
        return false;
      }
      return true;
    } catch (cause) {
      quickAccessError.set(cause instanceof Error ? cause.message : t("settings.openchamber.desktopNetwork.error.miniChatGlobalShortcutSaveFailed"));
      return false;
    } finally {
      isSavingShortcut.set(false);
    }
  };

  const recorderSave = (_actionId: string, next: string, replaceActionId?: string) => {
    void saveShortcut(next).then((saved) => {
      if (!saved || !replaceActionId) return;
      if (replaceActionId === "quake_mode_global") {
        quake().release();
        return;
      }
      const unassigned = props.shortcuts?.unassigned ?? "";
      useUIStore.getState().setShortcutOverride(replaceActionId, unassigned);
      void updateDesktopSettings({ shortcutOverrides: { ...shortcutOverrides(), [replaceActionId]: unassigned } });
    });
  };

  const releaseShortcut = () => {
    void desktop().setMiniChatGlobalShortcut(null).then((status) => {
      if (status) apply(status);
    });
  };

  return () => {
    const quakeState = quake();
    if (!isLocalDesktop() || !(supported() || quakeState.supported)) return null;
    const current = combo();
    const saving = isSavingShortcut();
    const overrides = quakeState.combo ? { ...shortcutOverrides(), quake_mode_global: quakeState.combo } : shortcutOverrides();
    return (
      <SettingsSection
        testID={props.testID}
        title={t("settings.layout.general.quickAccess.title")}
        info={t("settings.layout.general.quickAccess.info")}
        contentClass="gap-2"
      >
        {supported() ? (
          <SettingsFieldRow
            testID={part("mini-chat")}
            settingsItem="sessions.desktop-mini-chat-global-shortcut"
            label={t("settings.openchamber.desktopNetwork.field.miniChatGlobalShortcut")}
            info={t("settings.openchamber.desktopNetwork.field.miniChatGlobalShortcutDescription")}
            description={current && !active() ? (
              <Text testID={part("inactive")} class="text-status-warning">{t("settings.openchamber.desktopNetwork.field.miniChatGlobalShortcutInactive")}</Text>
            ) : undefined}
          >
            <View testID={part("combo")} class="min-w-32 items-center rounded-md bg-tile-inset px-2 py-1">
              <Text class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-foreground">
                {current ? (props.shortcuts?.format(current) ?? current) : t("settings.openchamber.keyboardShortcuts.unassigned")}
              </Text>
            </View>
            <Button testID={part("edit")} variant="secondary" size="xs" class="font-normal" disabled={saving} onPress={() => editing.set(true)}>
              <Text>{t("settings.openchamber.keyboardShortcuts.actions.edit")}</Text>
            </Button>
            {current ? (
              <Button testID={part("reset")} variant="ghost" size="xs" class="font-normal" disabled={saving} onPress={() => void saveShortcut(null)}>
                <Text>{t("settings.common.actions.reset")}</Text>
              </Button>
            ) : null}
          </SettingsFieldRow>
        ) : null}
        <DesktopQuakeModeSettings
          quake={quakeState}
          miniChatCombo={current}
          onReleaseMiniChatShortcut={releaseShortcut}
          shortcutOverrides={shortcutOverrides()}
          setShortcutOverride={(actionId, combo) => useUIStore.getState().setShortcutOverride(actionId, combo)}
          updateDesktopSettings={updateDesktopSettings}
          shortcuts={props.shortcuts ? {
            formatShortcutForDisplay: props.shortcuts.format,
            getCustomizableShortcutActions: props.shortcuts.getCustomizableShortcutActions,
            UNASSIGNED_SHORTCUT: props.shortcuts.unassigned,
          } : undefined}
        />
        <SettingsErrorLine testID={part("error")} message={quickAccessError()} />
        <ShortcutRecordingDialog
          action={editing() ? props.shortcuts?.miniChatAction ?? null : null}
          overrides={overrides}
          onSave={recorderSave}
          onOpenChange={(open: boolean) => {
            if (!open) editing.set(false);
          }}
          maxChords={1}
          maxKeys={5}
        />
      </SettingsSection>
    );
  };
}
