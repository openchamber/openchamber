import { useLayoutEffect, useState } from "react";
import { OpenCode } from "@opencode/client";

import { MobileSourceBoard, SourceBoardView } from "@/components/sourceBoard/SourceBoardView";
import { TooltipProvider } from "@/components/ui/tooltip";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { ThemeSystemProvider } from "@/contexts/ThemeSystemContext";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { useTrackerRegistry } from "@/lib/trackers/registry";
import { useGitStore } from "@/stores/useGitStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useSourceBoardStore } from "@/stores/useSourceBoardStore";
import { useTrackerAuthStore } from "@/stores/useTrackerAuthStore";
import { useUIStore } from "@/stores/useUIStore";
import { SyncProvider } from "@/sync/sync-context";

import { createWebAPIs } from "../../../../web/src/api/index";
import {
  descriptor, disconnectedMessage, fixtureItem, issue, issueLink, siteA, siteB, sourceBoardViewState, tracker, workspace,
} from "../../../src/ui/source-board-view.states";
import { PortalsInFixture } from "./portals";
import { Tagger } from "./tag";

const state = sourceBoardViewState(new URLSearchParams(location.search).get("state") ?? "");
const active = state.source === "tracker" || state.source === "cross-site";
const pending = state.source === "tracker-pending";
const hasProject = state.source === "pending" || state.source === "failed" || state.source === "no-source";
const account = { connected: true, account: { id: "site-a", name: "Fixture account", current: true, instance: siteA } } as const;
const web = createWebAPIs();
const api = {
  ...web,
  trackers: web.trackers ? {
    ...web.trackers,
    providers: async () => active ? [descriptor] : [],
    authStatus: async () => account,
    list: async (_provider: string, options?: { query?: string }) => {
      if (options?.query === issueLink) throw new Error(disconnectedMessage);
      return { connected: true as const, items: state.item || options?.query === issue ? [fixtureItem] : [], cursor: null, hasMore: false };
    },
    get: async (_provider: string, _item: string, instance?: string) => {
      if (instance === siteB) throw new Error(disconnectedMessage);
      return { connected: true as const, item: fixtureItem };
    },
    refreshListReads: async () => undefined,
    refreshItemReads: async () => undefined,
  } : undefined,
};
const sdk = OpenCode.make({ baseUrl: "https://source-board-fixture.test", fetch: () => new Promise<Response>(() => undefined) });

export function SourceBoardViewFixture() {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const original = globalThis.fetch;
    const ui = useUIStore.getState();
    const projects = useProjectsStore.getState();
    const git = useGitStore.getState();
    const board = useSourceBoardStore.getState();
    const registry = useTrackerRegistry.getState();
    const auth = useTrackerAuthStore.getState();
    globalThis.fetch = (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input), location.origin);
      if (url.pathname === "/api/config/settings") return Promise.resolve(Response.json({ projects: hasProject ? [workspace] : [] }));
      if (url.pathname.startsWith("/api/")) return Promise.resolve(Response.json({}));
      return original(input, init);
    };
    useProjectsStore.setState({ projects: hasProject ? [workspace] : [], activeProjectId: hasProject ? workspace.id : null });
    useGitStore.setState({ ensureStatus: async () => undefined, ensureNestedRepos: async () => undefined });
    if (hasProject) {
      git.setActiveDirectory(workspace.path);
      const directory = useGitStore.getState().directories.get(workspace.path);
      if (directory) useGitStore.setState({
        directories: new Map([[workspace.path, { ...directory, isGitRepo: state.source === "pending" ? null : false }]]),
        nestedReposByRoot: state.source === "pending" ? new Map() : new Map([[workspace.path, state.source === "failed" ? null : "unsupported"]]),
      });
    }
    useTrackerRegistry.setState({ ordered: active ? [descriptor] : [], byId: new Map(active ? [[tracker, descriptor]] : []), holdsList: !pending, status: pending ? "loading" : "ready" });
    if (active) auth.setStatus(tracker, account);
    useSourceBoardStore.setState({ choices: {}, listWidth: null, trackerFocus: null, repositoryFocus: null });
    if (active) board.update({ tab: `tracker:${tracker}` });
    if (state.source === "cross-site") board.focusTrackerItem(tracker, issue, siteB, issueLink);
    useUIStore.setState({ isSourceBoardOpen: state.open });
    if (state.dir === "rtl") void useI18nStore.getState().setLocale("ar").then(() => setReady(true));
    else setReady(true);
    return () => {
      globalThis.fetch = original;
      useUIStore.setState(ui); useProjectsStore.setState(projects); useGitStore.setState(git);
      useSourceBoardStore.setState(board); useTrackerRegistry.setState(registry); useTrackerAuthStore.setState(auth);
    };
  }, []);
  return <I18nProvider><ThemeSystemProvider><TooltipProvider>
    <RuntimeAPIContext.Provider value={api}><SyncProvider sdk={sdk} directory={workspace.path}>
      <div style={{ padding: 16 }} dir={state.dir}>
        <div data-testid={`${state.id}-frame`} style={{ width: state.width, height: 620, position: "relative" }}>
          {ready ? state.mobile ? <MobileSourceBoard onClose={() => undefined} onLeave={() => undefined} /> : <SourceBoardView /> : null}
        </div>
        <Tagger apply={(root) => {
          const frame = root.querySelector(`[data-testid="${state.id}-frame"]`);
          const board = frame?.firstElementChild;
          if (!board) return;
          board.setAttribute("data-testid", state.id);
          const dictionary = useI18nStore.getState().dictionary;
          const labels = {
            resize: dictionary["sourceBoard.list.resize"], refresh: dictionary["sourceBoard.list.refresh"],
            back: dictionary["references.picker.actions.back"], close: dictionary["mobile.surface.closeAria"],
            settings: dictionary["references.picker.actions.openSettings"], retry: dictionary["gitView.empty.retryDiscovery"],
          };
          const controls = [...board.querySelectorAll("[aria-label], button")];
          for (const [part, label] of Object.entries(labels)) {
            controls.find((element) => (element.getAttribute("aria-label") ?? element.textContent?.trim()) === label)?.setAttribute("data-testid", `${state.id}-${part}`);
          }
          board.querySelector("input")?.setAttribute("data-testid", `${state.id}-search`);
          const toggle = board.querySelector("button[data-popup-open]") ?? controls.find((node) => node.getAttribute("aria-label")?.includes(issue) && node.hasAttribute("aria-expanded"));
          toggle?.setAttribute("data-testid", `${state.id}-toggle`);
          board.querySelector(".oc-glass-popover.oc-glass-floating")?.setAttribute("data-testid", `${state.id}-dropdown`);
        }} />
        <PortalsInFixture />
      </div>
    </SyncProvider></RuntimeAPIContext.Provider>
  </TooltipProvider></ThemeSystemProvider></I18nProvider>;
}
