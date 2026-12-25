import { cleanup, effect, signal, untracked } from "nsh";
import type { Accessor } from "nsh";

import { AGENT_TAB_IDLE_MS, dropIdleAgentTabs, pickLiveBrowserTabs, touchRecentBrowserTab } from "@/lib/browser/liveTabs";
import type { ContextPanelTab } from "@/stores/ui/types";
import { useUIStore } from "@/stores/useUIStore";

import { memo, select } from "../../state/bind";

const AGENT_TAB_IDLE_SWEEP_MS = 60_000;

export type LiveBrowserTab = { directory: string; tab: ContextPanelTab };

const recent = signal<readonly string[]>([]);
const lastUsed = new Map<string, number>();

const tabKey = (directory: string, tabId: string): string => `${directory}\u0000${tabId}`;

export function wakeBrowserTab(directory: string, tabId: string): void {
  const key = tabKey(directory, tabId);
  lastUsed.set(key, Date.now());
  recent.set(touchRecentBrowserTab(untracked(recent), key));
}

const openBrowserTabs = (panels: Readonly<Record<string, { tabs: readonly ContextPanelTab[] }>>): LiveBrowserTab[] => (
  Object.entries(panels).flatMap(([directory, panel]) => panel.tabs.flatMap((tab) => (tab.mode === "browser" ? [{ directory, tab }] : [])))
);

export function liveBrowserTabs(shown: Accessor<{ directory: string; tabId: string } | null>): Accessor<readonly LiveBrowserTab[]> {
  const panels = select(useUIStore, (state) => state.contextPanelByDirectory);
  const limit = select(useUIStore, (state) => state.liveBrowserTabLimit);
  const shownKey = memo(() => {
    const current = shown();
    return current ? tabKey(current.directory, current.tabId) : null;
  });
  effect(() => {
    if (shownKey() === null) return;
    const current = untracked(shown);
    if (current) untracked(() => wakeBrowserTab(current.directory, current.tabId));
  });
  const sweep = setInterval(() => {
    const now = Date.now();
    const key = untracked(shownKey);
    if (key) lastUsed.set(key, now);
    const agentTabs = new Set(openBrowserTabs(useUIStore.getState().contextPanelByDirectory)
      .flatMap(({ directory, tab }) => (tab.ownerSessionId === null ? [] : [tabKey(directory, tab.id)])));
    recent.set(dropIdleAgentTabs(untracked(recent), agentTabs, lastUsed, now - AGENT_TAB_IDLE_MS));
  }, AGENT_TAB_IDLE_SWEEP_MS);
  cleanup(() => clearInterval(sweep));

  return () => {
    const open = openBrowserTabs(panels());
    const users = new Set(open.flatMap(({ directory, tab }) => (tab.ownerSessionId === null ? [tabKey(directory, tab.id)] : [])));
    const live = pickLiveBrowserTabs(recent(), users, limit());
    const used = new Set(recent());
    return open.filter(({ directory, tab }) => {
      const key = tabKey(directory, tab.id);
      return key === shownKey() || (tab.ownerSessionId === null ? live.has(key) : used.has(key));
    });
  };
}
