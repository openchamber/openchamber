import * as React from "react";
import { OpenCode } from "@opencode/client";

import { MobileStatusPane } from "@/apps/MobileStatusPane";
import { WORK_STATUS_SECTION_IDS } from "@/components/chat/work-status/sections";
import { Button } from "@/components/ui/button";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { TooltipProvider } from "@/components/ui/tooltip";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { useI18nStore } from "@/lib/i18n/store";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useSessionTodosStore } from "@/stores/useSessionTodosStore";
import { useUIStore } from "@/stores/useUIStore";
import { SyncProvider } from "@/sync/sync-context";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { createWebAPIs } from "../../../../web/src/api/index";
import { DIRECTORY, MOBILE_STATUS, mobileStatusState, SESSION, TASK } from "../../../src/ui/mobile-status-pane.states";
import { Tagger } from "./tag";

const state = mobileStatusState(new URLSearchParams(location.search).get("unit"));
const sdk = OpenCode.make({ baseUrl: "https://mobile-status-fixture.invalid", fetch: () => new Promise<Response>(() => undefined) });
const sample = [{ content: TASK, status: "in_progress" as const }];

function Pane() {
  const { t } = useI18n();
  const [visible, setVisible] = React.useState(!state.invisible);
  const [dialog, setDialog] = React.useState(state.dialog === true);
  const [container, setContainer] = React.useState<HTMLDivElement | null>(null);
  const tag = React.useCallback((root: HTMLElement) => {
    const pane = root.querySelector('[data-theme-part="work-status"]');
    pane?.setAttribute("data-testid", MOBILE_STATUS);
    const button = [...(pane?.querySelectorAll("button") ?? [])].find((node) => node.textContent === t("chat.workStatus.sections.open"));
    button?.setAttribute("data-testid", `${MOBILE_STATUS}-choose`);
    root.querySelector('[role="dialog"]')?.setAttribute("data-testid", `${MOBILE_STATUS}-dialog`);
    root.querySelector('[data-settings-item="chat.work-status.section.tasks"]')?.setAttribute("data-testid", `${MOBILE_STATUS}-dialog-row-tasks`);
  }, [t]);
  React.useEffect(() => {
    if (!state.empty) return;
    const frame = requestAnimationFrame(() => {
      useSessionTodosStore.getState().applyEvent({ sessionId: SESSION, directory: DIRECTORY, revision: 2, todos: [] }, () => true);
    });
    return () => cancelAnimationFrame(frame);
  }, []);
  return (
    <div ref={setContainer} className="flex flex-col bg-background" dir={state.locale === "ar" ? "rtl" : "ltr"} style={{ width: state.width ?? 360, height: 460 }}>
      <Tagger apply={tag} />
      {state.lifecycle ? (
        <div className="flex gap-2">
          <Button size="sm" data-testid={`${MOBILE_STATUS}-refresh`} onClick={() => useSessionTodosStore.getState().refresh(DIRECTORY, () => true)}>Refresh tasks</Button>
          <Button size="sm" data-testid={`${MOBILE_STATUS}-toggle`} onClick={() => setVisible((value) => !value)}>Toggle status</Button>
        </div>
      ) : null}
      <div className="min-h-0 flex-1">
        {container ? (
          <OverlayContainerContext.Provider value={container}>
            <MobileStatusPane visible={visible} onLeave={() => setVisible(false)} sectionsDialogOpen={dialog} onSectionsDialogOpenChange={setDialog} />
          </OverlayContainerContext.Provider>
        ) : null}
      </div>
    </div>
  );
}

export function MobileStatusPaneFixture() {
  const [ready, setReady] = React.useState(false);
  const [apis] = React.useState(createWebAPIs);
  React.useLayoutEffect(() => {
    const previousUI = useUIStore.getState();
    const previousSession = useSessionUIStore.getState();
    const previousProjects = useProjectsStore.getState().projects;
    const previousDirectory = useDirectoryStore.getState().currentDirectory;
    const previousEntries = useSessionTodosStore.getState().entries;
    const fetch = window.fetch;
    let revision = 1;
    window.fetch = (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input, location.origin);
      if (url.pathname === `/api/session-todos/${SESSION}`) return Promise.resolve(Response.json({ state: "ready", revision: ++revision, todos: sample }));
      return fetch.call(window, input, init);
    };
    useUIStore.setState({ isMobile: true, mobileWorkStatusHiddenSections: state.allHidden ? [...WORK_STATUS_SECTION_IDS] : WORK_STATUS_SECTION_IDS.filter((id) => id !== "tasks"), workStatusExpandedSections: {} });
    useProjectsStore.setState({ projects: [{ id: "status-fixture", path: DIRECTORY }] });
    useSessionUIStore.setState({ currentSessionId: SESSION, currentSessionDirectory: DIRECTORY });
    useDirectoryStore.setState({ currentDirectory: DIRECTORY });
    if (state.locale) void useI18nStore.getState().setLocale(state.locale).then(() => setReady(true));
    else setReady(true);
    return () => {
      window.fetch = fetch;
      useUIStore.setState(previousUI, true);
      useSessionUIStore.setState(previousSession, true);
      useProjectsStore.setState({ projects: previousProjects });
      useDirectoryStore.setState({ currentDirectory: previousDirectory });
      useSessionTodosStore.setState({ entries: previousEntries });
    };
  }, []);
  React.useEffect(() => {
    if (!ready || (state.allHidden && !state.lifecycle)) return;
    useSessionTodosStore.setState({ entries: { [SESSION]: { directory: DIRECTORY, state: state.lifecycle ? "off" : "ready", todos: state.lifecycle ? [] : sample, revision: 1, failures: 0 } } });
  }, [ready]);
  return ready ? (
    <RuntimeAPIContext.Provider value={apis}><I18nProvider><TooltipProvider><SyncProvider sdk={sdk} directory={DIRECTORY}>
      <Pane />
    </SyncProvider></TooltipProvider></I18nProvider></RuntimeAPIContext.Provider>
  ) : null;
}
