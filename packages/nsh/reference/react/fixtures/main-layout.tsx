import { useLayoutEffect, useState } from "react";
import { OpenCode } from "@opencode/client";
import { DirectionProvider } from "@base-ui/react/direction-provider";

import { MainLayout } from "@/components/layout/MainLayout";
import { Button } from "@/components/ui/button";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useI18n } from "@/lib/i18n";
import { I18nContext } from "@/lib/i18n/react-context";
import { useContextWindowStore } from "@/lib/contextWindow/store";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { useConfigStore } from "@/stores/useConfigStore";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { SyncProvider } from "@/sync/sync-context";

import { createWebAPIs } from "../../../../web/src/api/index";
import { mainLayoutHeight, mainLayoutStates } from "../../../src/ui/main-layout.states";
import type { MainLayoutState } from "../../../src/ui/main-layout.states";
import { LogoProviders } from "./openchamber-logo";
import { Tagger } from "./tag";

const sdk = OpenCode.make({ baseUrl: "http://main-layout.test", fetch: () => new Promise<Response>(() => {}) });
const runtime = createWebAPIs();

function applyState({ props }: MainLayoutState) {
  const pages = props.surfacePages ?? [];
  window.__OPENCHAMBER_SURFACE__ = props.isMobile ? "mobile" : "desktop";
  useContextWindowStore.setState({ detached: props.contextPanelDetached === true });
  useUIStore.setState({
    isMobile: props.isMobile ?? false,
    isSidebarOpen: props.isSidebarOpen ?? false,
    sidebarEdgePeekEnabled: !!props.sidebarPeek,
    isSettingsDialogOpen: props.isSettingsDialogOpen ?? false,
    contextSurfaceZones: props.contextSurfaceZones ?? {},
    isHelpDialogOpen: props.openDialogs?.includes("help") === true,
    isArchivePageOpen: pages.includes("archive"),
    isUsageStatsPageOpen: pages.includes("usage"),
    isIntegrationsCatalogOpen: pages.includes("integrations"),
    isOverviewOpen: pages.includes("overview"),
    isSourceBoardOpen: pages.includes("source-board"),
    isScheduledTasksDialogOpen: pages.includes("scheduled-tasks"),
    isolatedSpacesEnabled: props.isolatedSpacesEnabled ?? false,
    openGuestPageId: props.openGuestPageId ?? null,
  });
  useSessionUIStore.setState((previous) => ({
    currentSessionId: null, currentSessionDirectory: null, newSessionDraft: { ...previous.newSessionDraft, open: false },
  }));
}

function MainFixtures() {
  const i18n = useI18n();
  const [state, setState] = useState<MainLayoutState>(mainLayoutStates[0]);
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const originalUI = useUIStore.getState();
    const originalContext = useContextWindowStore.getState();
    const originalConfig = useConfigStore.getState();
    const originalSession = useSessionUIStore.getState();
    const surface = window.__OPENCHAMBER_SURFACE__;
    useConfigStore.setState({ isInitialized: false });
    applyState(mainLayoutStates[0]);
    return () => {
      window.__OPENCHAMBER_SURFACE__ = surface;
      useUIStore.setState(originalUI);
      useContextWindowStore.setState(originalContext);
      useConfigStore.setState(originalConfig);
      useSessionUIStore.setState(originalSession);
    };
  }, []);
  const tag = (root: HTMLElement) => {
    const fixtureFrame = root.querySelector('[data-testid="main-layout-frame"]');
    const layout = fixtureFrame?.querySelector<HTMLElement>("[data-page-scroll-lock]");
    if (!layout) return;
    layout.style.height = "100%";
    layout.setAttribute("data-testid", "main-layout");
    const row = layout.querySelector("[data-workspace-row]");
    row?.setAttribute("data-testid", "main-layout-row");
    const workspace = row?.parentElement?.parentElement;
    workspace?.setAttribute("data-testid", "main-layout-workspace");
    workspace?.children[1]?.setAttribute("data-testid", "main-layout-rail");
    const main = layout.querySelector("[data-workspace-chat] main");
    main?.setAttribute("data-testid", "main-layout-main");
    main?.firstElementChild?.setAttribute("data-testid", "main-layout-chat");
    if (state.props.surfacePages?.includes("usage")) main?.querySelector(".absolute.inset-0.z-10")?.setAttribute("data-testid", "main-layout-usage");
  };
  const direction = state.direction ?? "ltr";
  return (
    <I18nContext.Provider value={{ ...i18n, direction }}>
      <DirectionProvider direction={direction}>
        <Tagger apply={tag} />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          <div style={{ maxWidth: 1120, display: "flex", flexWrap: "wrap", gap: 4 }}>
            {mainLayoutStates.map((item) => <Button key={item.id} variant="outline" size="sm" data-testid={`main-layout-case-${item.id}`} onClick={() => {
              applyState(item);
              setState(item);
            }}>{item.id}</Button>)}
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
            <Button data-testid="main-layout-select-session" variant="outline" size="sm" onClick={() => useSessionUIStore.setState({ currentSessionId: "ses_fixture" })}>Select session</Button>
            <Button data-testid="main-layout-open-draft" variant="outline" size="sm" onClick={() => useSessionUIStore.setState((previous) => ({ newSessionDraft: { ...previous.newSessionDraft, open: true } }))}>Open draft</Button>
            <Button data-testid="main-layout-close-tab" variant="outline" size="sm" onClick={() => window.dispatchEvent(new CustomEvent("openchamber:close-tab"))}>Close tab</Button>
          </div>
          <div ref={setFrame} data-testid="main-layout-frame" dir={direction} style={{ width: state.width, height: mainLayoutHeight, position: "relative", transform: "translateZ(0)", overflow: "hidden" }}>
            {frame ? <OverlayContainerContext.Provider value={frame}><MainLayout key={state.id} /></OverlayContainerContext.Provider> : null}
          </div>
        </div>
      </DirectionProvider>
    </I18nContext.Provider>
  );
}

export function MainLayoutFixture() {
  return (
    <LogoProviders><TooltipProvider><RuntimeAPIContext.Provider value={runtime}>
      <SyncProvider sdk={sdk} directory="/fixture"><MainFixtures /></SyncProvider>
    </RuntimeAPIContext.Provider></TooltipProvider></LogoProviders>
  );
}
