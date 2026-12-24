import { colorScheme, computed, effect, platform, signal, untracked } from "nsh";
import type { Accessor } from "nsh";
import { useContext } from "react";

import { ThemeSystemContext } from "@/contexts/theme-system-context";
import { getRegisteredRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import type { TerminalAPI, TerminalError, TerminalStreamEvent } from "@/lib/api/types";
import { CODE_FONT_OPTION_MAP, DEFAULT_MONO_FONT } from "@/lib/fontOptions";
import { formatShortcutOnPlatform } from "@/lib/shortcuts/combo";
import type { ShortcutDisplayPlatform } from "@/lib/shortcuts/combo";
import { observeTerminalSessions, refreshTerminalSessionObservation } from "@/lib/terminalSessionObserver";
import { terminalSessionListSchema, terminalSessionsOn } from "@/lib/terminalSessionList";
import { convertThemeToXterm } from "@/lib/terminalTheme";
import { mixColor } from "@/lib/theme/color";
import { getDefaultTheme } from "@/lib/theme/themes";
import { ACTIVE_PROJECT_ACTION_LIFECYCLES, useTerminalStore } from "@/stores/useTerminalStore";
import type { TerminalChunk } from "@/stores/useTerminalStore";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { t } from "../../lib/i18n";
import { select } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { openTerminalTrace, terminalTrace, terminalTraceBytes } from "../../testbuild/terminal-trace";
import { useInContextPanelHeader } from "../../ui/context-panel-header-slot";
import { TerminalView } from "../../ui/terminal-view";
import type { TerminalViewActions, TerminalViewDevice, TerminalViewModel, TerminalViewportSetup, TerminalViewTab } from "../../ui/terminal-view";
import { DockedPanelSurfaceContext } from "../../ui/zone-pane";

export type TerminalServerSessions = {
  revision: Accessor<{ revision: number }>;
  list: () => Promise<string>;
};

const authorityAPIs = new WeakMap<TerminalServerSessions, WeakMap<TerminalAPI, TerminalAPI>>();

function terminalAuthorityAPI(source: TerminalServerSessions, terminal: TerminalAPI): TerminalAPI {
  let byTerminal = authorityAPIs.get(source);
  if (!byTerminal) {
    byTerminal = new WeakMap();
    authorityAPIs.set(source, byTerminal);
  }
  let api = byTerminal.get(terminal);
  if (!api) {
    api = {
      ...terminal,
      listSessions: async (listing) => {
        if (listing) {
          if (!terminal.listSessions) throw new Error("Terminal authority is unavailable for this server");
          return terminal.listSessions(listing);
        }
        return terminalSessionsOn(terminalSessionListSchema.parse(JSON.parse(await source.list())), "");
      },
    };
    byTerminal.set(terminal, api);
  }
  return api;
}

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
  registerCloseTabTarget?: (close: () => void) => () => void;
  attachTerminalSelection?: (directory: string | null, draft: TerminalContextDraft) => boolean;
};

export type TerminalScreenProps = TerminalScreenWiring & {
  directory?: string | null;
  visible?: boolean;
  mobile?: boolean;
  onLastTabClosed?: () => void;
  testID?: string;
};

export type TerminalScreenHostProps = TerminalScreenProps & {
  terminal: () => TerminalAPI | null;
  serverSessions: TerminalServerSessions;
};

const FALLBACK_TERMINAL_SIZE = { cols: 80, rows: 24 } as const;
const RECONNECT_ATTEMPTS_BEFORE_ERROR = 5;

type Size = { cols: number; rows: number };

const snapshotSize = (event: Pick<TerminalStreamEvent, "cols" | "rows">): Size | undefined =>
  event.cols !== undefined && event.rows !== undefined ? { cols: event.cols, rows: event.rows } : undefined;

const displayPlatform = (): ShortcutDisplayPlatform => {
  if (platform.os === "macos" || platform.os === "ios") return "macos";
  if (platform.os === "windows") return "windows";
  return "other";
};

const nativeTouch = platform.os === "ios" || platform.os === "android";

const messageOr = (error: Error | null, fallback: string) => error?.message ?? fallback;

export function TerminalScreenHost(props: TerminalScreenHostProps) {
  const visible = () => props.visible ?? true;
  const device = (): TerminalViewDevice => {
    const touch = props.mobile === true || nativeTouch;
    return { isTouchTerminal: touch, hasTouchOnlyPointer: touch, touchInput: touch };
  };
  const inPanelHeader = useInContextPanelHeader();
  const docked = DockedPanelSurfaceContext();
  const themeContext = useHook(() => useContext(ThemeSystemContext));
  const theme = computed(() => themeContext()?.currentTheme ?? getDefaultTheme(colorScheme() === "dark"));
  const viewportBackground = computed(() => {
    const current = theme();
    const { background, muted } = current.colors.surface;
    if (!docked) return background;
    return current.metadata.variant === "dark" ? muted : mixColor(muted, background, 0.5);
  });
  const xtermTheme = computed(() => convertThemeToXterm(theme(), viewportBackground()));
  const appearance = computed(() => ({
    themeMode: theme().metadata.variant === "light" ? ("light" as const) : ("dark" as const),
    terminalBackground: viewportBackground(),
    terminalForeground: theme().colors.syntax.base.foreground,
  }));
  const monoFont = select(useUIStore, (state) => state.monoFont);
  const fontSize = select(useUIStore, (state) => state.terminalFontSize);
  const fontFamily = () => (CODE_FONT_OPTION_MAP[monoFont()] ?? CODE_FONT_OPTION_MAP[DEFAULT_MONO_FONT]).stack;

  const currentSessionId = select(useSessionUIStore, (state) => state.currentSessionId);
  const draftOpen = select(useSessionUIStore, (state) => state.newSessionDraft?.open === true);
  const terminalDirectory = computed(() => props.directory || null);
  const hasActiveContext = computed(() => currentSessionId() !== null || draftOpen() || terminalDirectory() !== null);
  const enableTabs = true;

  const hydrated = select(useTerminalStore, (state) => state.hasHydrated);
  const directoryState = select(useTerminalStore, (state) => {
    const directory = terminalDirectory();
    return directory ? state.getDirectoryState(directory) : undefined;
  });
  const activeTabId = computed(() => {
    const state = directoryState();
    if (!state) return null;
    if (enableTabs) return state.activeTabId ?? state.tabs[0]?.id ?? null;
    return state.tabs[0]?.id ?? null;
  });
  const activeTab = () => {
    const state = directoryState();
    if (!state) return undefined;
    const id = activeTabId();
    return (id ? state.tabs.find((tab) => tab.id === id) : undefined) ?? state.tabs[0];
  };
  const terminalSessionId = computed(() => activeTab()?.terminalSessionId ?? null);
  const terminalLifecycle = computed(() => activeTab()?.lifecycle ?? "idle");

  const connectionError = signal<string | null>(null);
  const fatalError = signal(false);
  const reconnectPending = signal(false);
  const unreachableTerminalId = signal<string | null>(null);
  const retryingConnection = signal(false);
  const restarting = signal(false);
  const opened = signal(untracked(visible));

  let streamCleanup: (() => void) | null = null;
  let activeTerminalId: string | null = null;
  let lastViewportSize: Size | null = null;
  let fittedViewport: (Size & { tabId: string }) | null = null;
  const pendingCreates = new Set<string>();
  let previewScanTail = "";
  let previewProxiedPorts: number[] = [];
  const pendingPreviewProbeUrls = new Set<string>();
  let previewProbeGeneration = 0;

  const resetPreviewScan = () => {
    previewScanTail = "";
    previewProxiedPorts = [];
    pendingPreviewProbeUrls.clear();
    previewProbeGeneration += 1;
  };

  const scanPreviewOutput = (directory: string, tabId: string, data: string) => {
    if (!data) return;
    const combined = `${previewScanTail}${data}`.replace(/\r\n|\r/g, "\n");
    const lines = combined.split("\n");
    const completeText = combined.endsWith("\n") ? lines.join("\n") : lines.slice(0, -1).join("\n");
    previewScanTail = combined.endsWith("\n") ? "" : (lines[lines.length - 1] ?? "").slice(-1024);
    const preview = props.terminalPreview;
    if (!completeText || !preview) return;
    for (const port of preview.extractProxiedPorts(completeText)) {
      if (!previewProxiedPorts.includes(port)) previewProxiedPorts.push(port);
    }
    const candidate = preview.extractPreviewUrl(completeText, previewProxiedPorts);
    if (!candidate || pendingPreviewProbeUrls.has(candidate)) return;
    const generation = previewProbeGeneration;
    pendingPreviewProbeUrls.add(candidate);
    void preview.isPreviewUrlAvailable(candidate).then((available) => {
      pendingPreviewProbeUrls.delete(candidate);
      if (!available || previewProbeGeneration !== generation) return;
      const tab = findTab(directory, tabId);
      if (!tab || tab.previewUrlLocked || tab.previewUrl === candidate) return;
      useTerminalStore.getState().setTabPreviewUrl(directory, tabId, candidate, { locked: false, autoOpened: false });
    });
  };

  const terminalApi = () => props.terminal();
  const findTab = (directory: string, tabId: string) =>
    useTerminalStore.getState().getDirectoryState(directory)?.tabs.find((tab) => tab.id === tabId);
  const currentActiveTabId = () => untracked(activeTabId);
  const currentDirectory = () => untracked(terminalDirectory);
  const clearErrors = () => {
    connectionError.set(null);
    fatalError.set(false);
    reconnectPending.set(false);
  };

  effect(() => {
    if (!visible()) return;
    const stopTrace = openTerminalTrace(untracked(terminalDirectory));
    opened.set(true);
    return stopTrace;
  });

  effect(() => {
    activeTabId();
    untracked(resetPreviewScan);
  });

  effect(() => {
    const sessionId = terminalSessionId();
    const directory = terminalDirectory();
    const next = appearance();
    const api = terminalApi();
    if (!sessionId || !api?.updateAppearance) return;
    void api.updateAppearance(sessionId, next, directory).catch(() => undefined);
  });

  effect(() => {
    const directory = terminalDirectory();
    const api = terminalApi();
    if (!hydrated() || !directory || !visible() || !api) return;
    return observeTerminalSessions(
      terminalAuthorityAPI(props.serverSessions, api),
      directory,
      (key) => useTerminalStore.getState().captureStartedActionMutationRevisions(key),
      ({ sessions, startedActionMutationRevisions }) => {
        useTerminalStore.getState().reconcileServerSessions(directory, sessions, { startedActionMutationRevisions });
      },
    );
  });

  effect(() => {
    props.serverSessions.revision();
    const directory = terminalDirectory();
    const api = terminalApi();
    if (directory && api && visible()) refreshTerminalSessionObservation(terminalAuthorityAPI(props.serverSessions, api), directory);
  });

  const disconnectStream = () => {
    streamCleanup?.();
    streamCleanup = null;
    activeTerminalId = null;
    reconnectPending.set(false);
  };

  const closeTerminalTab = (directory: string, tabId: string, options: { processExited?: boolean } = {}) => {
    if (tabId === currentActiveTabId()) disconnectStream();
    clearErrors();
    const api = terminalApi();
    const tabs = useTerminalStore.getState().getDirectoryState(directory)?.tabs ?? [];
    const sessionId = tabs.find((tab) => tab.id === tabId)?.terminalSessionId;
    const isLastTab = tabs.length === 1 && tabs[0]?.id === tabId;
    const removeTab = () => {
      if (isLastTab) props.onLastTabClosed?.();
      useTerminalStore.getState().closeTab(directory, tabId);
    };
    if (options.processExited) {
      removeTab();
      if (sessionId && api) void api.close(sessionId, directory).catch(() => undefined);
      return;
    }
    void (async () => {
      if (sessionId && api) await api.close(sessionId, directory);
      removeTab();
    })().catch((error: Error) => connectionError.set(messageOr(error instanceof Error ? error : null, t("terminalView.error.sessionEnded"))));
  };

  effect(() => {
    const tabId = activeTabId();
    const directory = terminalDirectory();
    const register = props.registerCloseTabTarget;
    if (!enableTabs || !visible() || !tabId || !directory || !register) return;
    return register(() => closeTerminalTab(directory, tabId));
  });

  const closesOnExit = () => {
    const tab = untracked(activeTab);
    const isActionTab = tab?.purpose.type === "project-action";
    return enableTabs && (isActionTab || tab?.mode !== "command") && useUIStore.getState().terminalCloseOnExit;
  };

  const startStream = (directory: string, tabId: string, terminalId: string) => {
    if (activeTerminalId === terminalId) return;
    const api = terminalApi();
    if (!api) return;
    disconnectStream();
    activeTerminalId = terminalId;
    const ownsStream = () => activeTerminalId === terminalId
      && (useTerminalStore.getState().getDirectoryState(directory)?.tabs.some((tab) => tab.id === tabId && tab.terminalSessionId === terminalId) ?? false);
    const store = () => useTerminalStore.getState();
    terminalTrace()?.log("stream.subscribe", { terminalId });
    let snapshotSeen = false;
    let liveChunks = 0;
    let liveBytes = 0;

    const onEvent = (event: TerminalStreamEvent) => {
      if (!ownsStream()) return;
      switch (event.type) {
        case "snapshot": {
          const trace = terminalTrace();
          if (trace && !snapshotSeen) {
            snapshotSeen = true;
            trace.log("data.snapshot", { terminalId, bytes: terminalTraceBytes(event.data ?? ""), size: snapshotSize(event) });
          }
          store().setConnecting(directory, tabId, false);
          clearErrors();
          unreachableTerminalId.set(null);
          retryingConnection.set(false);
          store().replaceBuffer(directory, tabId, event.data ?? "", event.sequence ?? 0, snapshotSize(event));
          scanPreviewOutput(directory, tabId, event.data ?? "");
          if (event.status === "exited") {
            if (closesOnExit()) {
              closeTerminalTab(directory, tabId, { processExited: true });
              break;
            }
            store().setTabLifecycle(directory, tabId, "exited");
          }
          break;
        }
        case "reconnecting": {
          connectionError.set(null);
          fatalError.set(false);
          reconnectPending.set(true);
          retryingConnection.set(false);
          if ((event.attempt ?? 0) >= RECONNECT_ATTEMPTS_BEFORE_ERROR) unreachableTerminalId.set(terminalId);
          break;
        }
        case "data": {
          if (event.data) {
            const trace = terminalTrace();
            if (trace && liveChunks < 5) {
              const bytes = terminalTraceBytes(event.data);
              liveBytes += bytes;
              trace.log("data.live", { terminalId, count: ++liveChunks, bytes, totalBytes: liveBytes });
            }
            store().appendToBuffer(directory, tabId, event.data, event.sequence, event.replayData);
            scanPreviewOutput(directory, tabId, event.data);
          }
          break;
        }
        case "exit": {
          if (closesOnExit()) {
            closeTerminalTab(directory, tabId, { processExited: true });
            break;
          }
          const exitCode = event.exitCode ?? null;
          const exitSignal = event.signal ?? null;
          const isActionTab = findTab(directory, tabId)?.purpose.type === "project-action";
          store().appendToBuffer(directory, tabId, t("terminalView.stream.processExitedMessage", {
            exitCodeSegment: exitCode !== null ? t("terminalView.stream.processExitedWithCode", { exitCode }) : "",
            signalSegment: exitSignal !== null ? t("terminalView.stream.processExitedWithSignal", { signal: exitSignal }) : "",
          }));
          store().setTabLifecycle(directory, tabId, "exited");
          store().setConnecting(directory, tabId, false);
          connectionError.set(isActionTab ? null : t("terminalView.error.sessionEnded"));
          fatalError.set(false);
          reconnectPending.set(false);
          disconnectStream();
          break;
        }
      }
    };

    const onError = (error: TerminalError, fatal?: boolean) => {
      terminalTrace()?.log("stream.sessionError", { terminalId, code: error.code, fatal });
      if (error.code === "KILLED" && activeTerminalId === terminalId && closesOnExit()) {
        const killed = findTab(directory, tabId);
        if (killed && (killed.terminalSessionId === terminalId || killed.terminalSessionId === null)) {
          store().setTabSessionId(directory, tabId, null);
          closeTerminalTab(directory, tabId, { processExited: true });
          return;
        }
      }
      if (!ownsStream()) return;
      if (!fatal) {
        connectionError.set(null);
        fatalError.set(false);
        retryingConnection.set(false);
        return;
      }
      reconnectPending.set(false);
      if (error.code === "SESSION_NOT_FOUND") {
        const tab = findTab(directory, tabId);
        if (tab?.purpose.type !== "project-action") {
          connectionError.set(null);
          fatalError.set(false);
          store().setConnecting(directory, tabId, false);
          store().setTabSessionId(directory, tabId, null);
          if (tab?.mode !== "command") store().setTabLifecycle(directory, tabId, "idle");
          disconnectStream();
          return;
        }
      }
      const superseded = error.code === "SUPERSEDED";
      connectionError.set(superseded ? null : t("terminalView.error.connectionFailed", { message: error.message }));
      fatalError.set(!superseded);
      store().setConnecting(directory, tabId, false);
      store().setTabLifecycle(directory, tabId, "exited");
      store().setTabSessionId(directory, tabId, null);
      disconnectStream();
    };

    const subscription = api.connect(terminalId, { onEvent, onError }, directory);
    streamCleanup = () => {
      subscription.close();
      activeTerminalId = null;
    };
  };

  const createTerminalSession = async (directory: string, tabId: string, initialSize: Size) => {
    const api = terminalApi();
    const createKey = `${directory}\u0000${tabId}`;
    if (!api || pendingCreates.has(createKey)) return;
    pendingCreates.add(createKey);
    clearErrors();
    const store = useTerminalStore.getState();
    store.setConnecting(directory, tabId, true);
    const ui = useUIStore.getState();
    const trace = terminalTrace();
    trace?.log("create.call", { cwd: directory, tabId, ...initialSize });
    try {
      const session = await api.createSession({
        cwd: directory,
        sessionId: tabId,
        cols: initialSize.cols,
        rows: initialSize.rows,
        shell: ui.terminalShell,
        loginShell: ui.terminalLoginShells.includes(ui.terminalShell),
        ...untracked(appearance),
      });
      trace?.log("create.session", { tabId, terminalId: session.sessionId });
      const stillActive = currentDirectory() === directory && currentActiveTabId() === tabId;
      if (!findTab(directory, tabId)) {
        await api.close(session.sessionId, directory).catch(() => undefined);
        return;
      }
      useTerminalStore.getState().setTabSessionId(directory, tabId, session.sessionId);
      if (!stillActive) return;
      const viewportSize = lastViewportSize;
      if (viewportSize && (viewportSize.cols !== initialSize.cols || viewportSize.rows !== initialSize.rows)) {
        void api.resize({ sessionId: session.sessionId, ...viewportSize, directory }).catch(() => undefined);
      }
    } catch (error) {
      trace?.log("create.error", { tabId });
      const owningTab = findTab(directory, tabId);
      if (!owningTab || owningTab.terminalSessionId) return;
      useTerminalStore.getState().setConnecting(directory, tabId, false);
      if (currentDirectory() !== directory || currentActiveTabId() !== tabId) return;
      connectionError.set(messageOr(error instanceof Error ? error : null, t("terminalView.error.startSessionFailed")));
      fatalError.set(true);
      reconnectPending.set(false);
    } finally {
      pendingCreates.delete(createKey);
    }
  };

  const ensureSession = (directory: string, cancelled: () => boolean) => {
    const store = useTerminalStore.getState();
    const state = store.getDirectoryState(directory);
    if (!state) {
      store.ensureDirectory(directory);
      return;
    }
    if (state.tabs.length === 0) return;
    const tabId = enableTabs ? (state.activeTabId ?? state.tabs[0]?.id ?? null) : (state.tabs[0]?.id ?? null);
    if (!tabId) return;
    const tab = state.tabs.find((entry) => entry.id === tabId) ?? state.tabs[0];
    const terminalId = tab?.terminalSessionId ?? null;
    if (!terminalId) {
      if ((tab?.lifecycle ?? "idle") === "exited" || tab?.purpose.type === "project-action") {
        store.setConnecting(directory, tabId, false);
        return;
      }
      const fittedSize = fittedViewport && fittedViewport.tabId === tabId ? { cols: fittedViewport.cols, rows: fittedViewport.rows } : null;
      if (untracked(visible) && !fittedSize) return;
      void createTerminalSession(directory, tabId, fittedSize ?? lastViewportSize ?? FALLBACK_TERMINAL_SIZE);
      return;
    }
    if (cancelled()) return;
    startStream(directory, tabId, terminalId);
  };

  effect(() => {
    const ready = hydrated() && opened();
    const directory = terminalDirectory();
    const context = hasActiveContext();
    terminalSessionId();
    terminalLifecycle();
    activeTabId();
    if (!ready) return;
    if (!directory) {
      connectionError.set(context ? t("terminalView.empty.noWorkingDirectory") : t("terminalView.empty.selectSession"));
      disconnectStream();
      return;
    }
    let cancelled = false;
    untracked(() => ensureSession(directory, () => cancelled));
    return () => {
      cancelled = true;
      disconnectStream();
    };
  });

  const restart = async () => {
    const directory = currentDirectory();
    const api = terminalApi();
    const tab = untracked(activeTab);
    if (!directory || !api || untracked(restarting)) return;
    if (tab?.purpose.type === "project-action" || tab?.mode === "command") return;
    const state = useTerminalStore.getState().getDirectoryState(directory);
    const tabId = currentActiveTabId() ?? state?.activeTabId ?? state?.tabs[0]?.id ?? null;
    if (!tabId) return;
    const originalSessionId = state?.tabs.find((entry) => entry.id === tabId)?.terminalSessionId ?? null;
    if (!originalSessionId || !api.restartSession) return;
    restarting.set(true);
    clearErrors();
    disconnectStream();
    resetPreviewScan();
    const ui = useUIStore.getState();
    try {
      const restarted = await api.restartSession(originalSessionId, {
        cwd: directory,
        shell: ui.terminalShell,
        loginShell: ui.terminalLoginShells.includes(ui.terminalShell),
        ...(lastViewportSize ?? FALLBACK_TERMINAL_SIZE),
        ...untracked(appearance),
      });
      if (findTab(directory, tabId)?.terminalSessionId !== originalSessionId) return;
      useTerminalStore.getState().setTabSessionId(directory, tabId, restarted.sessionId);
      useTerminalStore.getState().setTabLifecycle(directory, tabId, "running");
      if (currentDirectory() !== directory || currentActiveTabId() !== tabId) return;
      startStream(directory, tabId, restarted.sessionId);
    } catch (error) {
      if (findTab(directory, tabId)?.terminalSessionId !== originalSessionId
        || currentDirectory() !== directory
        || currentActiveTabId() !== tabId) return;
      connectionError.set(messageOr(error instanceof Error ? error : null, t("terminalView.error.restartFailed")));
      fatalError.set(false);
      reconnectPending.set(false);
      startStream(directory, tabId, originalSessionId);
    } finally {
      restarting.set(false);
    }
  };

  const handleResize = (cols: number, rows: number) => {
    if (!lastViewportSize || lastViewportSize.cols !== cols || lastViewportSize.rows !== rows) lastViewportSize = { cols, rows };
    const tabId = currentActiveTabId();
    const directory = currentDirectory();
    terminalTrace()?.log("resize.layout", { tabId, cols, rows });
    if (tabId) fittedViewport = { tabId, cols, rows };
    if (!untracked(visible)) return;
    const tab = tabId && directory ? findTab(directory, tabId) : undefined;
    if (tab && directory && tabId && !tab.terminalSessionId && tab.lifecycle !== "exited" && tab.purpose.type !== "project-action") {
      void createTerminalSession(directory, tabId, { cols, rows });
      return;
    }
    const sessionId = untracked(terminalSessionId);
    const api = terminalApi();
    if (!sessionId || !api) return;
    void api.resize({ sessionId, cols, rows, directory }).catch(() => undefined);
  };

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
      lastViewportSize = { cols, rows };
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
      inPanelHeader={inPanelHeader}
      viewportBackground={viewportBackground()}
      viewport={viewport}
      formatModifier={(modifier) => formatShortcutOnPlatform(modifier, modifier.toUpperCase(), platformLabels)}
    />
  );
}
