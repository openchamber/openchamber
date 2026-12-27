import { computed, platform, untracked } from "nsh";

import { getRegisteredRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import type { TerminalAPI } from "@/lib/api/types";
import { formatShortcutOnPlatform } from "@/lib/shortcuts/combo";
import type { ShortcutDisplayPlatform } from "@/lib/shortcuts/combo";
import { ACTIVE_PROJECT_ACTION_LIFECYCLES, useTerminalStore } from "@/stores/useTerminalStore";
import type { TerminalChunk } from "@/stores/useTerminalStore";
import { useUIStore } from "@/stores/useUIStore";

import { t } from "../../lib/i18n";
import { select } from "../../state/bind";
import { TerminalView } from "../../ui/terminal-view";
import type { TerminalViewActions, TerminalViewModel, TerminalViewportSetup, TerminalViewTab } from "../../ui/terminal-view";
import type { TerminalServerSessions } from "./terminal-host-model";
import { messageOr } from "./terminal-host-model";
import { createTerminalScreen } from "./terminal-host-state";

export type { TerminalServerSessions } from "./terminal-host-model";

type TerminalPreviewDetection = {
  extractProxiedPorts: (text: string) => number[];
  extractPreviewUrl: (text: string, proxiedPorts: number[]) => string | null;
  isPreviewUrlAvailable: (url: string) => Promise<boolean>;
};

type TerminalContextDraft = {
  fileLabel: string;
  startLine: number;
  endLine: number;
  code: string;
  terminalId: string;
};

export type TerminalScreenWiring = {
  terminalPreview?: TerminalPreviewDetection;
  attachTerminalSelection?: (directory: string | null, draft: TerminalContextDraft) => boolean;
};

export type TerminalScreenProps = TerminalScreenWiring & {
  directory?: string | null;
  visible?: boolean;
  mobile?: boolean;
  inContextWindow?: boolean;
  onLastTabClosed?: () => void;
  testID?: string;
};

export type TerminalScreenHostProps = TerminalScreenProps & {
  terminal: () => TerminalAPI | null;
  serverSessions: TerminalServerSessions;
};

const displayPlatform = (): ShortcutDisplayPlatform => {
  if (platform.os === "macos" || platform.os === "ios") return "macos";
  if (platform.os === "windows") return "windows";
  return "other";
};

export function TerminalScreenHost(props: TerminalScreenHostProps) {
  const screen = createTerminalScreen(props);
  const {
    currentDirectory, clearErrors, disconnectStream, currentActiveTabId, closeTerminalTab, restart, terminalSessionId, startStream,
    retryingConnection, reconnectPending, unreachableTerminalId, terminalApi, connectionError, handleResize, directoryState,
    hasActiveContext, terminalDirectory, enableTabs, activeTabId, fatalError, restarting, xtermTheme, monoFont, fontFamily, fontSize,
    visible, device, inPanelHeader, viewportBackground,
  } = screen;

  const actions: TerminalViewActions = {
    createTab: () => {
      const directory = currentDirectory();
      if (!directory) return;
      const store = useTerminalStore.getState();
      const tabId = store.createTab(directory);
      store.setActiveTab(directory, tabId);
      clearErrors();
      disconnectStream();
    },
    selectTab: (tabId) => {
      const directory = currentDirectory();
      if (!directory || tabId === currentActiveTabId()) return;
      useTerminalStore.getState().setActiveTab(directory, tabId);
      clearErrors();
      disconnectStream();
    },
    closeTab: (tabId) => {
      const directory = currentDirectory();
      if (directory) closeTerminalTab(directory, tabId);
    },
    reorderTab: (tabId, overTabId) => {
      const directory = currentDirectory();
      if (directory) useTerminalStore.getState().moveTab(directory, tabId, overTabId);
    },
    renameTab: (tabId, label) => {
      const directory = currentDirectory();
      if (directory) useTerminalStore.getState().setTabLabel(directory, tabId, label);
    },
    restart: () => void restart(),
    hardRestart: () => void restart(),
    retryConnection: () => {
      const directory = currentDirectory();
      const tabId = currentActiveTabId();
      const sessionId = untracked(terminalSessionId);
      if (!directory || !tabId || !sessionId) return;
      disconnectStream();
      startStream(directory, tabId, sessionId);
      retryingConnection.set(true);
      reconnectPending.set(true);
      unreachableTerminalId.set(sessionId);
    },
    sendInput: (data) => {
      const sessionId = untracked(terminalSessionId);
      const api = terminalApi();
      if (!sessionId || !api) return;
      void api.sendInput(sessionId, data, currentDirectory()).catch((error: Error) => {
        if (!untracked(reconnectPending)) connectionError.set(messageOr(error instanceof Error ? error : null, t("terminalView.error.sendInputFailed")));
      });
    },
    resize: handleResize,
    provisionalSize: (cols, rows) => {
      screen.lastViewportSize = { cols, rows };
    },
    attachSelection: (selection, tab) => props.attachTerminalSelection?.(currentDirectory(), {
      fileLabel: tab.label,
      startLine: selection.startLine,
      endLine: selection.endLine,
      code: selection.text,
      terminalId: tab.terminalSessionId ?? tab.id,
    }) ?? true,
    openPreview: (url) => {
      const directory = currentDirectory();
      if (directory) useUIStore.getState().openContextPreview(directory, url);
    },
  };

  const tabs = computed<readonly TerminalViewTab[] | null>(() => {
    const state = directoryState();
    if (!state) return null;
    return state.tabs.map((tab) => ({
      id: tab.id,
      label: tab.label,
      iconKey: tab.iconKey,
      kind: tab.purpose.type,
      running: tab.purpose.type === "project-action" && ACTIVE_PROJECT_ACTION_LIFECYCLES.has(tab.lifecycle),
      mode: tab.mode,
      terminalSessionId: tab.terminalSessionId,
      isConnecting: tab.isConnecting,
      previewUrl: tab.previewUrl,
    }));
  });

  const model = computed<TerminalViewModel>(() => ({
    hasActiveContext: hasActiveContext(),
    directory: terminalDirectory(),
    spacePreparing: false,
    enableTabs,
    tabs: tabs(),
    activeTabId: activeTabId(),
    connectionError: connectionError(),
    fatalError: fatalError(),
    reconnectPending: reconnectPending(),
    unreachable: terminalSessionId() !== null && unreachableTerminalId() === terminalSessionId(),
    retryingConnection: retryingConnection(),
    restarting: restarting(),
  }));

  const viewport = (tabId: string): TerminalViewportSetup => {
    const chunks = select(useTerminalStore, (state): TerminalChunk[] => {
      const directory = terminalDirectory();
      return directory ? state.getBuffer(directory, tabId).chunks : [];
    });
    return {
      get chunks() { return chunks(); },
      get theme() { return xtermTheme(); },
      get monoFont() { return monoFont(); },
      get fontFamily() { return fontFamily(); },
      get fontSize() { return fontSize(); },
      clipboard: getRegisteredRuntimeAPIs()?.clipboard,
    };
  };

  const platformLabels = displayPlatform();

  return (
    <TerminalView
      testID={props.testID}
      visible={visible()}
      directory={terminalDirectory()}
      onLastTabClosed={props.onLastTabClosed}
      model={model()}
      actions={actions}
      device={device()}
      inPanelHeader={inPanelHeader()}
      inContextWindow={props.inContextWindow}
      viewportBackground={viewportBackground()}
      viewport={viewport}
      formatModifier={(modifier) => formatShortcutOnPlatform(modifier, modifier.toUpperCase(), platformLabels)}
    />
  );
}
