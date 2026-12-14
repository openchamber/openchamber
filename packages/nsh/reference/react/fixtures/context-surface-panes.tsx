import * as React from "react";
import { OpenCode } from "@opencode/client";

import { ContextSurfacePanes } from "@/components/layout/ContextSurfacePanes";
import { setChatCovered } from "@/components/layout/rightSlot";
import { setZoneBody } from "@/components/layout/zoneHosts";
import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { useGuestsStore } from "@/lib/guests/store";
import { useI18n, useI18nStore } from "@/lib/i18n";
import { useFolderPresenceStore } from "@/lib/locations/folderPresence";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { forgetSpaceCreationRequest, noteSpaceCreationRequest } from "@/lib/spaces/space-creation-requests";
import { useSpacesStore } from "@/lib/spaces/spaces-store";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { useUIStore } from "@/stores/useUIStore";
import { useTerminalStore } from "@/stores/useTerminalStore";
import { SyncProvider } from "@/sync/sync-context";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { createWebAPIs } from "../../../../web/src/api/index";
import { FILE, GUEST, panelState, ROOT, SIMPLE_GUEST, SPACE, SURFACE_GUEST, surfacePlacement, surfaceState, UNIT } from "../../../src/ui/context-surface-panes.states";
import { LogoProviders } from "./openchamber-logo";
import { Tagger } from "./tag";

const state = surfaceState(new URLSearchParams(location.search).get("unit"));
const sdk = OpenCode.make({ baseUrl: "https://context-fixture.invalid", fetch: () => new Promise<Response>(() => undefined) });
const FIXTURE_REQUEST = "context-fixture-request";
const FIXTURE_SPACE = "space_context_fixture";
const pending = () => new Promise<never>(() => undefined);

function Surface() {
  const { t } = useI18n();
  const [active, setActive] = React.useState(state.activeTab ?? state.tabs[0]?.id);
  const show = (tabId: string | undefined) => {
    if (!tabId) return;
    setActive(tabId);
    useUIStore.setState({ contextPanelByDirectory: { [ROOT]: panelState(state, tabId) } });
  };
  const host = React.useCallback((element: HTMLDivElement | null) => setZoneBody(state.activeZone ?? "right", element), []);
  const tag = React.useCallback((root: HTMLElement) => {
    const zone = root.querySelector(`[data-testid="${UNIT}-zone"]`);
    const panes = [...(zone?.querySelectorAll(":scope > div > div") ?? [])];
    for (const pane of panes) {
      if (!pane.classList.contains("absolute")) continue;
      const contents = pane.textContent ?? "";
      if (contents.includes(t("contextPanel.editorEmpty.title"))) {
        pane.setAttribute("data-testid", `${UNIT}-file`);
        pane.firstElementChild?.firstElementChild?.setAttribute("data-testid", `${UNIT}-editor-empty`);
      }
      if (contents.includes(t("terminalView.empty.selectSession"))) {
        pane.setAttribute("data-testid", `${UNIT}-terminal`);
        pane.firstElementChild?.setAttribute("data-testid", `${UNIT}-terminal-content`);
      }
      const pluginFrame = pane.querySelector('iframe[src*="fixture-extension"]');
      if (pluginFrame) pane.setAttribute("data-testid", `${UNIT}-plugin-plugin`);
    }
  }, [t]);
  return (
    <div className="flex flex-col bg-background" dir={state.locale === "ar" ? "rtl" : "ltr"} style={{ width: state.width ?? 520, height: 400 }}>
      <Tagger apply={tag} />
      {state.lifecycle ? (
        <div className="flex gap-2">
          <Button size="sm" data-testid={`${UNIT}-first`} variant={active === state.tabs[0]?.id ? "default" : "outline"} onClick={() => show(state.tabs[0]?.id)}>First tab</Button>
          <Button size="sm" data-testid={`${UNIT}-second`} variant={active === state.tabs[1]?.id ? "default" : "outline"} onClick={() => show(state.tabs[1]?.id)}>Second tab</Button>
        </div>
      ) : null}
      <div ref={host} data-testid={`${UNIT}-zone`} className="relative min-h-0 flex-1" />
      <ContextSurfacePanes />
    </div>
  );
}

export function ContextSurfacePanesFixture() {
  const [ready, setReady] = React.useState(false);
  const [apis] = React.useState(() => {
    const web = createWebAPIs();
    return {
      ...web,
      terminal: { ...web.terminal, listSessions: pending },
      git: new Proxy(web.git, { get: () => pending }),
      files: {
        ...web.files,
        listDirectory: async (directory: string) => ({ directory, entries: [] }),
        readFile: async (path: string) => ({ path, content: "Context fixture file" }),
        statFile: async (path: string) => ({ path, isFile: path === FILE, size: 20 }),
      },
    };
  });
  React.useLayoutEffect(() => {
    const previousUI = useUIStore.getState();
    const previousSession = useSessionUIStore.getState();
    const previousDirectory = useDirectoryStore.getState().currentDirectory;
    const previousFolders = useFolderPresenceStore.getState();
    const previousGuests = useGuestsStore.getState();
    const previousJourney = useSpacesStore.getState().journey;
    const hydrated = useTerminalStore.getState().hasHydrated;
    const fetch = window.fetch;
    window.fetch = (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input, location.origin);
      if (url.pathname === "/api/fs/directory-stats") return Promise.resolve(Response.json({ results: [{ path: ROOT, isDirectory: !state.folderGone, reason: state.folderGone ? "not-found" : undefined }] }));
      if (url.pathname.includes("/received-pages/received_fixture")) return pending();
      if (url.pathname.includes("/api/guests/") && url.pathname.endsWith("/service/request")) return pending();
      return fetch.call(window, input, init);
    };
    useUIStore.setState({ contextPanelByDirectory: { [ROOT]: panelState(state) }, contextSurfaceZones: surfacePlacement(state), contextEditorTreeVisible: state.treeVisible === true, contextEditorVisible: state.editorVisible !== false, fileTreeSide: state.treeSide ?? "right", layoutAnimations: false });
    useDirectoryStore.setState({ currentDirectory: ROOT });
    useTerminalStore.setState({ hasHydrated: true });
    useSessionUIStore.setState({ currentSessionId: null, currentSessionDirectory: null, newSessionDraft: { draftId: 1, open: Boolean(state.draft), directoryOverride: ROOT, parentID: null, target: "project", pendingWorktreeRequestId: state.draft ? FIXTURE_REQUEST : null } });
    useFolderPresenceStore.setState({ runtimeKey: getRuntimeKey(), missing: new Set(state.folderGone ? [ROOT] : []) });
    useGuestsStore.setState({ guests: [GUEST, SIMPLE_GUEST, SURFACE_GUEST], status: "ready" });
    setChatCovered(state.covered === true);
    if (state.draft) noteSpaceCreationRequest(FIXTURE_REQUEST, FIXTURE_SPACE);
    if (state.draft?.kind === "ready") {
      useSpacesStore.setState({ journey: new Map([[FIXTURE_SPACE, {
        id: FIXTURE_SPACE, name: "Fixture space", placeId: "fixture", machine: null, projectDirectory: ROOT, directory: SPACE,
        projectFolder: { path: ROOT, found: true }, state: "running", stoppedIdle: false, step: null, failure: null, network: null,
        grants: [], access: null, needsAccess: [], accessFailures: [], damage: null, setup: null,
      }]]) });
    }
    if (state.locale) void useI18nStore.getState().setLocale(state.locale).then(() => setReady(true));
    else setReady(true);
    return () => {
      window.fetch = fetch;
      useUIStore.setState(previousUI, true);
      useSessionUIStore.setState(previousSession, true);
      useDirectoryStore.setState({ currentDirectory: previousDirectory });
      useFolderPresenceStore.setState(previousFolders);
      useGuestsStore.setState(previousGuests);
      useSpacesStore.setState({ journey: previousJourney });
      useTerminalStore.setState({ hasHydrated: hydrated });
      forgetSpaceCreationRequest(FIXTURE_REQUEST);
      setChatCovered(false);
    };
  }, []);
  return ready ? (
    <LogoProviders><TooltipProvider><RuntimeAPIContext.Provider value={apis}><SyncProvider sdk={sdk} directory={ROOT}>
      <Surface />
    </SyncProvider></RuntimeAPIContext.Provider></TooltipProvider></LogoProviders>
  ) : null;
}
