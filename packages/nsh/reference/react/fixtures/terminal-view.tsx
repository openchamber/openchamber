import { useCallback, useLayoutEffect, useState } from "react";
import { OpenCode } from "@opencode/client";

import { TerminalView } from "@/components/views/TerminalView";
import { TooltipProvider } from "@/components/ui/tooltip";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { ThemeSystemContext } from "@/contexts/theme-system-context";
import type { RuntimeAPIs, TerminalAPI, TerminalHandlers } from "@/lib/api/types";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { getDefaultTheme } from "@/lib/theme/themes";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import type { TerminalTab } from "@/stores/useTerminalStore";
import { useTerminalStore } from "@/stores/useTerminalStore";
import { useUIStore } from "@/stores/useUIStore";
import { ChildStoreManager } from "@/sync/child-store";
import { SessionMessageLoader } from "@/sync/session-message-loader";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { SyncRuntimeContext } from "@/sync/sync-runtime-context";

import { createWebAPIs } from "../../../../web/src/api";
import { TERMINAL_VIEW_ID, terminalViewState } from "../../../src/ui/terminal-view.states";
import type { TerminalViewState } from "../../../src/ui/terminal-view.states";
import { PortalsInFixture } from "./portals";
import { Tagger } from "./tag";

const FIXTURE_SESSION = "ses-terminal-view";

const storeTab = (tab: NonNullable<TerminalViewState["model"]["tabs"]>[number]): TerminalTab => ({
  id: tab.id,
  terminalSessionId: tab.terminalSessionId,
  mode: tab.mode === "command" ? "command" : undefined,
  lifecycle: tab.kind === "terminal" || tab.running ? "running" : "exited",
  purpose: tab.kind === "project-action" ? { type: "project-action", actionId: tab.iconKey ?? tab.id, executionId: null } : { type: "terminal" },
  label: tab.label,
  iconKey: tab.iconKey,
  isConnecting: tab.isConnecting,
  createdAt: 1,
  previewUrl: tab.previewUrl,
  previewAutoOpened: false,
  previewUrlLocked: false,
});

const fakeTerminal = (state: TerminalViewState): TerminalAPI => {
  const failed = new Set<string>();
  return {
    async createSession(options) {
      return { sessionId: `pty-${options.sessionId ?? "new"}`, cols: options.cols ?? 80, rows: options.rows ?? 24, status: "running" };
    },
    connect(sessionId: string, handlers: TerminalHandlers) {
      let open = true;
      queueMicrotask(() => {
        if (!open) return;
        if (state.stream === "unreachable") {
          handlers.onEvent({ type: "reconnecting", attempt: 5 });
          return;
        }
        if (state.stream === "fatal" && !failed.has(sessionId)) {
          failed.add(sessionId);
          handlers.onError?.(Object.assign(new Error(state.failure ?? ""), { code: "SOCKET" }), true);
          return;
        }
        handlers.onEvent({ type: "snapshot", sequence: 1, data: "" });
      });
      return { close: () => { open = false; } };
    },
    async sendInput() {},
    async resize() {},
    async close() {},
  };
};

const failingSession = (state: TerminalViewState): TerminalViewState => {
  if (state.stream !== "fatal") return state;
  const tabs = state.model.tabs?.map((tab) => tab.terminalSessionId === null ? { ...tab, terminalSessionId: `pty-${tab.id}` } : tab) ?? null;
  return { ...state, model: { ...state.model, tabs } };
};

function seedStores(state: TerminalViewState) {
  const { model } = state;
  window.__OPENCHAMBER_SURFACE__ = state.touch ? "mobile" : "desktop";
  useUIStore.setState({ showTerminalQuickKeysOnDesktop: state.quickKeys === true, terminalCloseOnExit: false });
  useDirectoryStore.setState({ currentDirectory: "" });
  useSessionUIStore.setState({
    currentSessionId: model.hasActiveContext ? FIXTURE_SESSION : null,
    currentSessionDirectory: null,
    newSessionDraft: { ...useSessionUIStore.getState().newSessionDraft, open: false },
  });
  const seeded = failingSession(state).model;
  const sessions = new Map<string, { tabs: TerminalTab[]; activeTabId: string | null }>();
  if (seeded.directory && seeded.tabs) {
    sessions.set(seeded.directory, { tabs: seeded.tabs.map(storeTab), activeTabId: seeded.activeTabId });
  }
  useTerminalStore.setState({ sessions, buffers: new Map(), hasHydrated: true });
}

const tag = (element: Element | null | undefined, testID: string) => {
  if (element && element.getAttribute("data-testid") !== testID) element.setAttribute("data-testid", testID);
};

function useTagger(t: ReturnType<typeof useI18n>["t"]) {
  return useCallback((fixture: HTMLElement) => {
    const part = (name: string) => `${TERMINAL_VIEW_ID}-${name}`;
    const root = fixture.querySelector("[data-terminal-view-host]")?.firstElementChild;
    if (!root) return;
    tag(root, TERMINAL_VIEW_ID);
    const byLabel = (scope: Element, label: string) => scope.querySelector(`button[aria-label="${CSS.escape(label)}"]`);
    tag(root.querySelector(":scope > button"), part("retry"));
    const header = root.querySelector(":scope > .sticky");
    if (header) {
      tag(header, part("header"));
      const strip = header.firstElementChild;
      tag(strip, part("tabs"));
      tag(strip?.firstElementChild, part("tabs-strip"));
      tag(header.querySelector('[role="tablist"]'), part("tabs-strip-list"));
      header.querySelectorAll("[data-sortable-tab-id]").forEach((wrapper) => {
        const id = part(`tabs-strip-${wrapper.getAttribute("data-sortable-tab-id")}`);
        tag(wrapper.querySelector('[role="tab"]'), id);
        tag(wrapper.querySelector('[aria-label^="Close "]'), `${id}-close`);
      });
      tag(byLabel(header, t("contextTooltips.terminalBrowser.terminal.newTab")), part("tabs-new"));
      tag(byLabel(header, t("terminalView.actions.restart")), part("restart"));
      tag(byLabel(header, t("terminalView.actions.attachSelection")), part("attach"));
      tag(byLabel(header, t("terminalView.actions.copySelection")), part("copy"));
      tag(byLabel(header, t("terminalView.actions.paste")), part("paste"));
      tag(byLabel(header, t("terminalView.preview.openTitle")), part("preview"));
    }
    const keys = root.querySelector(":scope > [data-keyboard-inset-reader]") ?? root.querySelector(":scope > .app-region-no-drag:not(.sticky)");
    if (keys) {
      tag(keys, part("quick-keys"));
      const names = ["esc", "tab", "ctrl", "alt", "up", "left", "down", "right", "enter"];
      keys.querySelectorAll("button").forEach((button, index) => {
        const name = names[index];
        if (name) tag(button, part(`key-${name}`));
      });
    }
    const surface = root.querySelector(":scope > .relative.flex-1");
    if (surface) {
      tag(surface, part("surface"));
      const ids = [...(header?.querySelectorAll("[data-sortable-tab-id]") ?? [])].map((wrapper) => wrapper.getAttribute("data-sortable-tab-id"));
      [...(surface.firstElementChild?.children ?? [])].forEach((viewport, index) => {
        const id = ids[index] ?? (ids.length === 0 && index === 0 ? "t1" : null);
        if (id) tag(viewport, part(`viewport-${id}`));
      });
      const unreachable = surface.querySelector(":scope > .absolute.inset-0");
      tag(unreachable, part("unreachable"));
      tag(unreachable?.querySelector("button"), part("try-again"));
      const error = surface.querySelector(":scope > .absolute.inset-x-0");
      tag(error, part("error"));
      tag(error?.querySelector("button"), part("hard-restart"));
    }
  }, [t]);
}

function Frame({ state }: { state: TerminalViewState }) {
  const { t } = useI18n();
  const apply = useTagger(t);
  const model = state.model;
  return (
    <div style={{ width: 720, height: 480 }} className="bg-background text-foreground antialiased">
      <span data-terminal-view-host="" style={{ display: "contents" }}>
        <TerminalView visible directory={model.hasActiveContext && model.directory ? model.directory : undefined} />
      </span>
      <Tagger apply={apply} />
      <PortalsInFixture />
    </div>
  );
}

export function TerminalViewFixture() {
  const params = new URLSearchParams(location.search);
  const [state] = useState(() => terminalViewState(params.get("state") ?? (location.hash.slice(1) || params.get("unit"))));
  const [ready, setReady] = useState(false);
  const [context] = useState(() => {
    const web = createWebAPIs();
    const apis: RuntimeAPIs = {
      ...web,
      runtime: { ...web.runtime, platform: state.model.enableTabs ? "web" : "vscode", isVSCode: !state.model.enableTabs },
      terminal: fakeTerminal(state),
    };
    const childStores = new ChildStoreManager();
    const runtimeKey = "reference:terminal-view";
    const sdk = OpenCode.make({ baseUrl: location.origin, fetch: async () => Response.json({}) });
    const messageLoader = new SessionMessageLoader(childStores, { sdk: { getSessionMessages: async () => ({ items: [] }) }, runtimeKey });
    const sync = { childStores, messageLoader, runtimeKey, sdk, currentDirectory: { get: () => state.model.directory ?? "", subscribe: () => () => undefined } };
    return { apis, sync };
  });
  useLayoutEffect(() => {
    const surface = window.__OPENCHAMBER_SURFACE__;
    seedStores(state);
    setReady(true);
    return () => {
      window.__OPENCHAMBER_SURFACE__ = surface;
    };
  }, [state]);

  const light = getDefaultTheme(false);
  const dark = getDefaultTheme(true);
  const currentTheme = document.documentElement.style.colorScheme === "dark" ? dark : light;
  if (!ready) return null;
  return (
    <ThemeSystemContext.Provider value={{
      currentTheme,
      availableThemes: [light, dark],
      customThemeIds: [],
      customThemesLoading: false,
      isSystemPreference: false,
      themeMode: currentTheme.metadata.variant,
      lightThemeId: light.metadata.id,
      darkThemeId: dark.metadata.id,
      setTheme: () => {},
      setSystemPreference: () => {},
      setThemeMode: () => {},
      setLightThemePreference: () => {},
      setDarkThemePreference: () => {},
      reloadCustomThemes: async () => {},
      importTheme: async () => currentTheme,
      deleteImportedTheme: async () => {},
    }}>
      <RuntimeAPIContext.Provider value={context.apis}>
        <SyncRuntimeContext.Provider value={context.sync}>
          <I18nProvider>
            <TooltipProvider>
              <Frame state={state} />
            </TooltipProvider>
          </I18nProvider>
        </SyncRuntimeContext.Provider>
      </RuntimeAPIContext.Provider>
    </ThemeSystemContext.Provider>
  );
}
