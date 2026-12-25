import { effect, signal, Text, untracked, View } from "nsh";

import type { TerminalShellOption } from "@/lib/api/types";
import { parseVimMappings } from "@/lib/codemirror/vimMappings";
import { updateDesktopSettings } from "@/lib/persistence";
import { subscribeRuntimeEndpointChanged } from "@/lib/runtime-switch";
import { isTerminalShell } from "@/lib/terminalShell";
import { railDockOf } from "@/lib/workspace/zones";
import { useConfigStore } from "@/stores/useConfigStore";
import { useUIStore } from "@/stores/useUIStore";
import { desktopWindowsAvailable } from "../host/desktop-windows";
import { heldAnswer } from "../host/held-answer";
import type { HeldAnswer } from "../host/held-answer";
import { browserPreviewAvailable } from "../lib/browser/preview-availability";
import { select } from "../state/bind";
import { t, translate, type I18nKey } from "../lib/i18n";
import { MobileWorkspaceTabsSettings } from "./mobile-workspace-tabs-settings";
import { Select } from "./select";
import {
  SettingsCheckboxRow,
  SettingsChipGroup,
  SettingsFieldRow,
  SettingsSection,
  SettingsStackedField,
  SETTINGS_OPTION_STACK_CLASS,
  SETTINGS_SELECT_ROW_TRIGGER_CLASS,
} from "./settings-section";
import { Textarea } from "./textarea";

type UIState = ReturnType<typeof useUIStore.getState>;
type ConfigState = ReturnType<typeof useConfigStore.getState>;

const ui = <T,>(selector: (state: UIState) => T) => select(useUIStore, selector);
const config = <T,>(selector: (state: ConfigState) => T) => select(useConfigStore, selector);
const uiActions = () => useUIStore.getState();

export type GeneralWorkspaceEnvironment = {
  isMobile?: boolean;
  isVSCode?: boolean;
  isDesktopShell?: boolean;
  testID?: string;
};

const MESSAGE_STREAM_TRANSPORT_OPTIONS: Array<{ id: "auto" | "ws" | "sse"; labelKey: I18nKey; descriptionKey: I18nKey }> = [
  { id: "auto", labelKey: "settings.openchamber.visual.option.messageTransport.auto.label", descriptionKey: "settings.openchamber.visual.option.messageTransport.auto.description" },
  { id: "ws", labelKey: "settings.openchamber.visual.option.messageTransport.ws.label", descriptionKey: "settings.openchamber.visual.option.messageTransport.ws.description" },
  { id: "sse", labelKey: "settings.openchamber.visual.option.messageTransport.sse.label", descriptionKey: "settings.openchamber.visual.option.messageTransport.sse.description" },
];

const META = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";

export type GeneralFilesAndTerminalSettingsProps = GeneralWorkspaceEnvironment & {
  directoryShowHidden?: boolean;
  setDirectoryShowHidden?: (show: boolean) => void;
  listShells?: () => Promise<TerminalShellOption[]>;
  heldShells?: HeldAnswer<TerminalShellOption[]>;
  shortcutLabels?: { control: string; alt: string };
  onFileViewerPreviewChange?: (enabled: boolean) => void;
};

function FilesAndEditorSection(props: GeneralFilesAndTerminalSettingsProps) {
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const fileEditorKeymap = ui((state) => state.fileEditorKeymap);
  const fileEditorVimMappings = ui((state) => state.fileEditorVimMappings);
  const fileTreeSide = ui((state) => state.fileTreeSide);
  const panelRailPosition = ui((state) => railDockOf(state.contextSurfaceZones));
  const autoSaveEnabled = ui((state) => state.autoSaveEnabled);
  const confirmFileTreeMove = ui((state) => state.confirmFileTreeMove);
  const fileViewerPreview = config((state) => state.settingsDefaultFileViewerPreview);
  const invalidVimMappingLines = () => parseVimMappings(fileEditorVimMappings()).invalidLines;
  const showTreeControls = () => !props.isVSCode && !props.isMobile;

  const handleFileViewerPreviewChange = (enabled: boolean) => {
    useConfigStore.getState().setSettingsDefaultFileViewerPreview(enabled);
    void updateDesktopSettings({ defaultFileViewerPreview: enabled });
    props.onFileViewerPreviewChange?.(enabled);
  };

  return (
    <SettingsSection testID={id("files")} title={t("settings.layout.general.files.title")} contentClass="gap-4">
      <View>
        <SettingsFieldRow label={t("settings.openchamber.visual.field.fileEditorKeymap")} settingsItem="appearance.file-editor-keymap">
          <SettingsChipGroup
            testID={id("keymap")}
            value={fileEditorKeymap()}
            onChange={(value: UIState["fileEditorKeymap"]) => uiActions().setFileEditorKeymap(value)}
            accessibilityLabel={t("settings.openchamber.visual.field.fileEditorKeymap")}
            options={[
              { value: "default", label: t("settings.openchamber.visual.option.fileEditorKeymap.default") },
              { value: "vim", label: t("settings.openchamber.visual.option.fileEditorKeymap.vim") },
            ]}
          />
        </SettingsFieldRow>
        <If when={fileEditorKeymap() === "vim"}>
          <SettingsStackedField
            label={t("settings.openchamber.visual.field.fileEditorVimMappings")}
            info={t("settings.openchamber.visual.field.fileEditorVimMappingsInfo")}
            description={invalidVimMappingLines().length > 0
              ? t("settings.openchamber.visual.field.fileEditorVimMappingsInvalid", { lines: invalidVimMappingLines().join(", ") })
              : undefined}
            descriptionPlacement="after"
            settingsItem="appearance.file-editor-vim-mappings"
            class="pt-1 pb-2"
          >
            <View style={{ direction: "ltr" }} class="w-full">
              <Textarea
                testID={id("vim-mappings")}
                value={fileEditorVimMappings()}
                onChange={(value) => uiActions().setFileEditorVimMappings(value)}
                placeholder="inoremap jk <Esc>"
                accessibilityLabel={t("settings.openchamber.visual.field.fileEditorVimMappings")}
                class={`w-full font-mono ${META}`}
              />
            </View>
          </SettingsStackedField>
        </If>
        <If when={showTreeControls()}>
          <SettingsFieldRow label={t("settings.openchamber.visual.field.fileTreeSide")} settingsItem="appearance.file-tree-side">
            <SettingsChipGroup
              testID={id("tree-side")}
              value={fileTreeSide()}
              onChange={(value: UIState["fileTreeSide"]) => uiActions().setFileTreeSide(value)}
              accessibilityLabel={t("settings.openchamber.visual.field.fileTreeSide")}
              options={[
                { value: "left", label: t("settings.openchamber.visual.option.fileTreeSide.left") },
                { value: "right", label: t("settings.openchamber.visual.option.fileTreeSide.right") },
              ]}
            />
          </SettingsFieldRow>
          <SettingsFieldRow label={t("settings.openchamber.visual.field.panelRailPosition")} settingsItem="appearance.panel-rail-position">
            <SettingsChipGroup
              testID={id("rail-position")}
              value={panelRailPosition()}
              onChange={(value: "right" | "bottom") => uiActions().setContextRailDock(value)}
              accessibilityLabel={t("settings.openchamber.visual.field.panelRailPosition")}
              options={[
                { value: "right", label: t("settings.openchamber.visual.option.panelRailPosition.right") },
                { value: "bottom", label: t("settings.openchamber.visual.option.panelRailPosition.bottom") },
              ]}
            />
          </SettingsFieldRow>
        </If>
      </View>

      <View class={SETTINGS_OPTION_STACK_CLASS}>
        <SettingsCheckboxRow
          testID={id("auto-save")}
          checked={autoSaveEnabled()}
          onChange={(value: boolean) => uiActions().setAutoSaveEnabled(value)}
          label={t("settings.openchamber.visual.field.autoSaveEnabled")}
          ariaLabel={t("settings.openchamber.visual.field.autoSaveEnabledAria")}
          info={t("settings.openchamber.visual.field.autoSaveEnabledInfo")}
          settingsItem="appearance.auto-save-enabled"
        />
        <If when={showTreeControls()}>
          <SettingsCheckboxRow
            testID={id("confirm-move")}
            checked={confirmFileTreeMove()}
            onChange={(value: boolean) => uiActions().setConfirmFileTreeMove(value)}
            label={t("settings.openchamber.visual.field.confirmFileTreeMove")}
            ariaLabel={t("settings.openchamber.visual.field.confirmFileTreeMove")}
            settingsItem="appearance.confirm-file-tree-move"
          />
        </If>
        <If when={!props.isVSCode}>
          <SettingsCheckboxRow
            testID={id("dotfiles")}
            checked={props.directoryShowHidden ?? false}
            onChange={(value: boolean) => props.setDirectoryShowHidden?.(value)}
            label={t("settings.openchamber.visual.field.showDotfiles")}
            ariaLabel={t("settings.openchamber.visual.field.showDotfilesAria")}
            settingsItem="chat.dotfiles"
          />
        </If>
        <SettingsCheckboxRow
          testID={id("file-preview")}
          checked={fileViewerPreview()}
          onChange={handleFileViewerPreviewChange}
          label={t("settings.openchamber.defaults.field.openFilesPreview")}
          ariaLabel={t("settings.openchamber.defaults.field.openFilesPreviewAria")}
          settingsItem="general.file-viewer-preview"
        />
      </View>
    </SettingsSection>
  );
}

function TerminalSection(props: GeneralFilesAndTerminalSettingsProps) {
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const terminalShell = ui((state) => state.terminalShell);
  const terminalLoginShells = ui((state) => state.terminalLoginShells);
  const showTerminalQuickKeysOnDesktop = ui((state) => state.showTerminalQuickKeysOnDesktop);
  const terminalCloseOnExit = ui((state) => state.terminalCloseOnExit);
  const terminalOpenOnProjectAction = ui((state) => state.terminalOpenOnProjectAction);
  const availableTerminalShells = signal<TerminalShellOption[]>([]);
  const runtimeEpoch = signal(0);
  const heldShells = props.heldShells ?? heldAnswer<TerminalShellOption[]>();

  effect(() => subscribeRuntimeEndpointChanged(() => {
    availableTerminalShells.set([]);
    runtimeEpoch.set(runtimeEpoch() + 1);
  }));

  effect(() => {
    runtimeEpoch();
    const listShells = props.listShells;
    if (!listShells) return;
    return untracked(() => heldShells.follow(listShells, availableTerminalShells.set, () => availableTerminalShells.set([])));
  });

  const terminalShellOptions = () => {
    const explicitShells = availableTerminalShells().filter((shell) => shell.id !== "auto");
    const current = terminalShell();
    if (current === "auto" || explicitShells.some((shell) => shell.id === current)) return explicitShells;
    return [{ id: current, name: current, supportsLogin: false }, ...explicitShells];
  };
  const supportsLogin = () => availableTerminalShells().find((shell) => shell.id === terminalShell())?.supportsLogin === true;
  const loginEnabled = () => terminalLoginShells().includes(terminalShell());
  const setLoginEnabled = (enabled: boolean) => {
    const shells = terminalLoginShells();
    const current = terminalShell();
    uiActions().setTerminalLoginShells(enabled ? [...shells.filter((shell) => shell !== current), current] : shells.filter((shell) => shell !== current));
  };

  return (
    <SettingsSection testID={id("terminal")} title={t("settings.layout.general.terminal.title")} contentClass="gap-3">
      <SettingsFieldRow
        label={t("settings.openchamber.visual.field.terminalShell")}
        info={t("settings.openchamber.visual.field.terminalShellHint")}
        settingsItem="appearance.terminal-shell"
      >
        <Select
          testID={id("shell")}
          value={terminalShell()}
          onValueChange={(value) => {
            if (isTerminalShell(value)) uiActions().setTerminalShell(value);
          }}
          label={t("settings.openchamber.visual.field.terminalShellAria")}
          triggerClass={SETTINGS_SELECT_ROW_TRIGGER_CLASS}
          renderValue={(option) => <Text class="min-w-0 truncate text-[16px] leading-[23px] md:text-[13.5px] md:leading-[20px] md:max-[1025px]:pointer-coarse:text-[16px] md:max-[1025px]:pointer-coarse:leading-[23px]">{option?.title ?? ""}</Text>}
          options={[
            { value: "auto", title: t("settings.openchamber.visual.option.terminalShell.auto") },
            ...terminalShellOptions().map((shell) => ({ value: shell.id, title: shell.name })),
          ]}
        />
      </SettingsFieldRow>
      <View class={SETTINGS_OPTION_STACK_CLASS}>
        <If when={supportsLogin()}>
          <SettingsCheckboxRow
            testID={id("login-shell")}
            checked={loginEnabled()}
            onChange={setLoginEnabled}
            label={t("settings.openchamber.visual.field.terminalLoginShell")}
            ariaLabel={t("settings.openchamber.visual.field.terminalLoginShell")}
            settingsItem="appearance.terminal-login-shell"
          />
        </If>
        <SettingsCheckboxRow
          testID={id("close-on-exit")}
          checked={terminalCloseOnExit()}
          onChange={(value: boolean) => uiActions().setTerminalCloseOnExit(value)}
          label={t("settings.openchamber.visual.field.terminalCloseOnExit")}
          ariaLabel={t("settings.openchamber.visual.field.terminalCloseOnExit")}
          info={t("settings.openchamber.visual.field.terminalCloseOnExitInfo")}
          settingsItem="appearance.terminal-close-on-exit"
        />
        <If when={!props.isMobile}>
          <SettingsCheckboxRow
            testID={id("open-on-action")}
            checked={terminalOpenOnProjectAction()}
            onChange={(value: boolean) => uiActions().setTerminalOpenOnProjectAction(value)}
            label={t("settings.openchamber.visual.field.terminalOpenOnProjectAction")}
            ariaLabel={t("settings.openchamber.visual.field.terminalOpenOnProjectAction")}
            info={t("settings.openchamber.visual.field.terminalOpenOnProjectActionInfo")}
            settingsItem="appearance.terminal-open-on-project-action"
          />
          <SettingsCheckboxRow
            testID={id("quick-keys")}
            checked={showTerminalQuickKeysOnDesktop()}
            onChange={(value: boolean) => uiActions().setShowTerminalQuickKeysOnDesktop(value)}
            label={t("settings.openchamber.visual.field.terminalQuickKeys")}
            ariaLabel={t("settings.openchamber.visual.field.terminalQuickKeysAria")}
            settingsItem="appearance.terminal-quick-keys"
            info={translate("settings.openchamber.visual.field.terminalQuickKeysTooltip", {
              control: props.shortcutLabels?.control ?? "Ctrl",
              alt: props.shortcutLabels?.alt ?? "Alt",
            })}
          />
        </If>
      </View>
    </SettingsSection>
  );
}

export function GeneralFilesAndTerminalSettings(props: GeneralFilesAndTerminalSettingsProps) {
  return (
    <>
      <FilesAndEditorSection {...props} />
      <If when={!props.isVSCode}>
        <TerminalSection {...props} />
      </If>
    </>
  );
}

function PanelsAndLinksSection(props: GeneralWorkspaceEnvironment) {
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const sessionTabsEnabled = ui((state) => state.sessionTabsEnabled);
  const sessionTabsPerWorkspace = ui((state) => state.sessionTabsPerWorkspace);
  const layoutAnimations = ui((state) => state.layoutAnimations);
  const sidebarEdgePeekEnabled = ui((state) => state.sidebarEdgePeekEnabled);
  const openLinksInBrowserPanel = ui((state) => state.openLinksInBrowserPanel);
  const openTrackerLinksOnBoard = ui((state) => state.openTrackerLinksOnBoard);
  const alwaysShowScrollbars = ui((state) => state.alwaysShowScrollbars === true);
  // React shows "Open links in browser panel" only in the Electron shell
  // (`isDesktopShell() && !isMobile`), where the browser panel can open a page.
  // The host reports the window's form factor, so the capability decides here as
  // well, together with NSH's release gate for the panel itself. The kept-tabs
  // row has no counterpart: no pane here keeps a browser tab mounted behind the
  // shown one, so the limit would change nothing and the row is not rendered.
  const browserPanel = () => desktopWindowsAvailable && Boolean(props.isDesktopShell)
    && !props.isMobile && browserPreviewAvailable;

  return (
    <SettingsSection testID={id("panels")} title={t("settings.layout.general.panels.title")} contentClass={SETTINGS_OPTION_STACK_CLASS}>
      <If when={!props.isMobile}>
        <SettingsCheckboxRow
          testID={id("session-tabs")}
          checked={sessionTabsEnabled()}
          onChange={(value: boolean) => uiActions().setSessionTabsEnabled(value)}
          label={t("settings.openchamber.visual.field.sessionTabs")}
          ariaLabel={t("settings.openchamber.visual.field.sessionTabsAria")}
          info={t("settings.openchamber.visual.field.sessionTabsInfo")}
          settingsItem="appearance.session-tabs"
        />
      </If>
      <If when={!props.isMobile && sessionTabsEnabled()}>
        <SettingsCheckboxRow
          testID={id("session-tabs-workspace")}
          checked={sessionTabsPerWorkspace()}
          onChange={(value: boolean) => uiActions().setSessionTabsPerWorkspace(value)}
          label={t("settings.openchamber.visual.field.sessionTabsPerWorkspace")}
          ariaLabel={t("settings.openchamber.visual.field.sessionTabsPerWorkspaceAria")}
          info={t("settings.openchamber.visual.field.sessionTabsPerWorkspaceInfo")}
          class="ps-6"
        />
      </If>
      <If when={!props.isMobile}>
        <SettingsCheckboxRow
          testID={id("layout-animations")}
          checked={layoutAnimations()}
          onChange={(value: boolean) => uiActions().setLayoutAnimations(value)}
          label={t("settings.openchamber.visual.field.layoutAnimations")}
          ariaLabel={t("settings.openchamber.visual.field.layoutAnimationsAria")}
          info={t("settings.openchamber.visual.field.layoutAnimationsInfo")}
          settingsItem="appearance.layout-animations"
        />
        <SettingsCheckboxRow
          testID={id("edge-peek")}
          checked={sidebarEdgePeekEnabled()}
          onChange={(value: boolean) => uiActions().setSidebarEdgePeekEnabled(value)}
          label={t("settings.openchamber.visual.field.sidebarEdgePeek")}
          ariaLabel={t("settings.openchamber.visual.field.sidebarEdgePeekAria")}
          info={t("settings.openchamber.visual.field.sidebarEdgePeekInfo")}
          settingsItem="appearance.sidebar-edge-peek"
        />
      </If>
      <If when={browserPanel()}>
        <SettingsCheckboxRow
          testID={id("links-in-panel")}
          checked={openLinksInBrowserPanel()}
          onChange={(value: boolean) => uiActions().setOpenLinksInBrowserPanel(value)}
          label={t("settings.openchamber.visual.field.openLinksInBrowserPanel")}
          ariaLabel={t("settings.openchamber.visual.field.openLinksInBrowserPanel")}
          info={t("settings.openchamber.visual.field.openLinksInBrowserPanelInfo")}
          settingsItem="appearance.open-links-in-browser-panel"
        />
      </If>
      <SettingsCheckboxRow
        testID={id("scrollbars")}
        checked={alwaysShowScrollbars()}
        onChange={(value: boolean) => uiActions().setAlwaysShowScrollbars(value)}
        label={t("settings.openchamber.visual.field.alwaysShowScrollbars")}
        info={t("settings.openchamber.visual.field.alwaysShowScrollbarsHint")}
        settingsItem="appearance.scrollbars"
      />
      <SettingsCheckboxRow
        testID={id("tracker-links")}
        checked={openTrackerLinksOnBoard()}
        onChange={(value: boolean) => uiActions().setOpenTrackerLinksOnBoard(value)}
        label={t("settings.openchamber.visual.field.openTrackerLinksOnBoard")}
        ariaLabel={t("settings.openchamber.visual.field.openTrackerLinksOnBoard")}
        info={t("settings.openchamber.visual.field.openTrackerLinksOnBoardInfo")}
        settingsItem="appearance.open-tracker-links-on-board"
      />
    </SettingsSection>
  );
}

export function GeneralInterfaceSettings(props: GeneralWorkspaceEnvironment) {
  return (
    <If when={!props.isVSCode}>
      <PanelsAndLinksSection {...props} />
      <If when={props.isMobile}>
        <MobileWorkspaceTabsSettings />
      </If>
    </If>
  );
}

export type GeneralConnectionAndPrivacySettingsProps = {
  enterpriseMode?: boolean;
  doNotTrack?: boolean;
  testID?: string;
};

export function GeneralConnectionAndPrivacySettings(props: GeneralConnectionAndPrivacySettingsProps) {
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const messageStreamTransport = config((state) => state.settingsMessageStreamTransport);
  const reportUsage = ui((state) => state.reportUsage);
  const blockedKey = (): I18nKey | null => (props.enterpriseMode
    ? "settings.openchamber.visual.field.sendAnonymousUsageReportsOffByEnterprise"
    : props.doNotTrack ? "settings.openchamber.visual.field.sendAnonymousUsageReportsOffByDoNotTrack" : null);
  const selectedTransport = () => MESSAGE_STREAM_TRANSPORT_OPTIONS.find((option) => option.id === messageStreamTransport());

  const changeTransport = (mode: "auto" | "ws" | "sse") => {
    useConfigStore.getState().setSettingsMessageStreamTransport(mode);
    void updateDesktopSettings({ messageStreamTransport: mode });
  };
  const changeReportUsage = (enabled: boolean) => {
    uiActions().setReportUsage(enabled);
    void updateDesktopSettings({ reportUsage: enabled });
  };

  return (
    <>
      <SettingsSection
        testID={id("transport")}
        title={t("settings.openchamber.visual.section.messageStreamTransport")}
        settingsItem="chat.message-transport"
        contentClass="gap-2"
      >
        <SettingsChipGroup
          testID={id("transport-chips")}
          value={messageStreamTransport()}
          options={MESSAGE_STREAM_TRANSPORT_OPTIONS.map((option) => ({ value: option.id, label: translate(option.labelKey) }))}
          onChange={changeTransport}
          accessibilityLabel={t("settings.openchamber.visual.section.messageStreamTransport")}
        />
        <If when={selectedTransport()}>
          {(option) => <Text testID={id("transport-description")} class="text-[16px] leading-[23px] md:text-[12.5px] md:leading-[18px] md:max-[1025px]:pointer-coarse:text-[16px] md:max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{translate(option().descriptionKey)}</Text>}
        </If>
      </SettingsSection>
      <SettingsSection testID={id("privacy")} title={t("settings.openchamber.visual.section.privacy")}>
        <SettingsCheckboxRow
          testID={id("usage-reports")}
          checked={reportUsage() && blockedKey() === null}
          onChange={changeReportUsage}
          disabled={blockedKey() !== null}
          description={blockedKey() ? translate(blockedKey() ?? "settings.openchamber.visual.field.sendAnonymousUsageReports") : undefined}
          label={t("settings.openchamber.visual.field.sendAnonymousUsageReports")}
          info={t("settings.openchamber.visual.field.sendAnonymousUsageReportsHint")}
          ariaLabel={t("settings.openchamber.visual.field.sendAnonymousUsageReportsAria")}
          settingsItem="appearance.usage-reports"
        />
      </SettingsSection>
    </>
  );
}
