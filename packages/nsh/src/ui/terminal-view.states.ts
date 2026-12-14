import type { TerminalViewModel, TerminalViewTab } from "./terminal-view";

export const TERMINAL_VIEW_ID = "terminal-view";

const TERMINAL_VIEW_DIRECTORY = "/work/app";

const tab = (id: string, label: string, patch: Partial<TerminalViewTab> = {}): TerminalViewTab => ({
  id,
  label,
  iconKey: null,
  kind: "terminal",
  running: false,
  terminalSessionId: `pty-${id}`,
  isConnecting: false,
  previewUrl: null,
  ...patch,
});

const tabs: TerminalViewTab[] = [
  tab("t1", "zsh"),
  tab("t2", "dev server", { kind: "project-action", iconKey: "rocket", running: true, previewUrl: "http://localhost:5173" }),
  tab("t3", "tests", { kind: "project-action", iconKey: "test" }),
];

const base: TerminalViewModel = {
  hasActiveContext: true,
  directory: TERMINAL_VIEW_DIRECTORY,
  spacePreparing: false,
  enableTabs: true,
  tabs,
  activeTabId: "t1",
  connectionError: null,
  fatalError: false,
  reconnectPending: false,
  unreachable: false,
  retryingConnection: false,
  restarting: false,
};

type TerminalViewStream = "fatal" | "unreachable";

export type TerminalViewState = {
  id: string;
  model: TerminalViewModel;
  touch?: boolean;
  quickKeys?: boolean;
  stream?: TerminalViewStream;
  failure?: string;
};

export const terminalViewStates: readonly TerminalViewState[] = [
  { id: "terminal-view-no-context", model: { ...base, hasActiveContext: false } },
  { id: "terminal-view-no-directory", model: { ...base, directory: null, tabs: null } },
  { id: "terminal-view-tabs", model: base },
  { id: "terminal-view-action-tab", model: { ...base, activeTabId: "t2" } },
  { id: "terminal-view-quick-keys", model: base, quickKeys: true },
  { id: "terminal-view-touch", model: base, touch: true },
  {
    id: "terminal-view-error",
    model: { ...base, tabs: [tab("t1", "zsh", { terminalSessionId: null }), ...tabs.slice(1)], fatalError: true },
    touch: true,
    stream: "fatal",
    failure: "socket refused",
  },
  { id: "terminal-view-unreachable", model: { ...base, reconnectPending: true, unreachable: true }, stream: "unreachable" },
  { id: "terminal-view-single", model: { ...base, enableTabs: false } },
];

const TERMINAL_VIEW_DEFAULT_STATE = "terminal-view-tabs";

export const terminalViewState = (name: string | null | undefined): TerminalViewState =>
  terminalViewStates.find((state) => state.id === name)
  ?? terminalViewStates.find((state) => state.id === TERMINAL_VIEW_DEFAULT_STATE)
  ?? terminalViewStates[0];
