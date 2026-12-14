import { useLayoutEffect, useState } from "react";
import { DirectionProvider } from "@base-ui/react/direction-provider";
import { OpenCode } from "@opencode/client";

import { HeaderProjectAction, HeaderProjectControls } from "@/components/layout/HeaderProjectControls";
import { ProjectActionsRunnerContext } from "@/components/layout/projectActionsRunnerContext";
import type { ProjectActionsRunner } from "@/components/layout/useProjectActionsRunner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { UNASSIGNED_SHORTCUT } from "@/lib/shortcuts";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useTerminalStore } from "@/stores/useTerminalStore";
import type { TerminalTabPurpose } from "@/stores/terminalTab";
import { useUIStore } from "@/stores/useUIStore";
import { ChildStoreManager } from "@/sync/child-store";
import { SessionMessageLoader } from "@/sync/session-message-loader";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { SyncRuntimeContext } from "@/sync/sync-runtime-context";

import {
  fixtureActions, HEADER_BUTTON_CLASS, HEADER_DIRECTORY, HEADER_PREFIX, HEADER_PROJECT,
  headerProjectControlsStates, headerRunOf, type HeaderProjectControlsState,
} from "../../../src/ui/header-project-controls.states";

const noop = () => undefined;

function makeSyncRuntime() {
  const sdk = OpenCode.make({ baseUrl: "http://header.test", fetch: () => new Promise<Response>(() => {}) });
  const childStores = new ChildStoreManager();
  const runtimeKey = "header-project-controls";
  return {
    sdk, childStores, runtimeKey,
    messageLoader: new SessionMessageLoader(childStores, { sdk, runtimeKey }),
    currentDirectory: { get: () => HEADER_DIRECTORY, subscribe: () => noop },
  };
}

function Frame({ state }: { state: HeaderProjectControlsState }) {
  const { t } = useI18n();
  const [picked, setPicked] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const { shown, actions } = fixtureActions(state, t("projectActions.actions.autoDiscover"));
  const current = actions.find(({ id }) => id === picked) ?? shown;
  const runState = running ? { ...state, shown: current, runStatus: "running" as const } : state;
  const runner: ProjectActionsRunner | null = state.noRunner ? null : {
    available: state.available,
    actions,
    shown: current,
    isLoading: state.isLoading === true,
    observe: () => noop,
    runOf: (action) => headerRunOf(runState, action),
    select: (action) => setPicked(action.id),
    run: noop,
    stop: noop,
    toggle: () => {
      if (state.id === `${HEADER_PREFIX}-lifecycle`) setRunning((previous) => !previous);
    },
    openSettings: noop,
  };
  return (
    <div dir={state.direction} data-testid={`${state.id}-frame`} className="flex items-center gap-1" style={{ width: state.width }}>
      <DirectionProvider direction={state.direction}>
        <ProjectActionsRunnerContext.Provider value={runner}>
          {state.kind === "controls"
            ? <HeaderProjectControls buttonClassName={HEADER_BUTTON_CLASS} />
            : <HeaderProjectAction buttonClassName={HEADER_BUTTON_CLASS} />}
        </ProjectActionsRunnerContext.Provider>
      </DirectionProvider>
    </div>
  );
}

function CaptureIDs() {
  const { t } = useI18n();
  useLayoutEffect(() => {
    const root = document.getElementById("fixture");
    if (!root) return;
    const adopt = (popup: Element, direction: HeaderProjectControlsState["direction"]) => {
      let portal = popup;
      while (portal.parentElement && portal.parentElement !== document.body && !root.contains(portal)) {
        portal = portal.parentElement;
      }
      if (!root.contains(portal) && portal.parentElement === document.body) {
        const active = document.activeElement;
        portal.setAttribute("dir", direction);
        root.append(portal);
        if (active instanceof HTMLElement && portal.contains(active) && document.activeElement !== active) {
          active.focus({ preventScroll: true });
        }
      }
    };
    const tag = () => {
      for (const state of headerProjectControlsStates) {
        const frame = root.querySelector(`[data-testid="${state.id}-frame"]`);
        const buttons = [...(frame?.querySelectorAll("button") ?? [])];
        const main = buttons.at(-1);
        main?.setAttribute("data-testid", state.id);
        const preview = buttons.find((button) => button.getAttribute("aria-label") === t("projectActions.actions.openPreview"));
        preview?.setAttribute("data-testid", `${state.id}-preview`);
        for (const button of buttons) {
          const description = button.getAttribute("aria-describedby");
          const tooltip = description && document.getElementById(description);
          if (tooltip && tooltip.getAttribute("role") === "tooltip") {
            const suffix = button === main ? "tooltip" : "preview-tooltip";
            tooltip.setAttribute("data-testid", `${state.id}-${suffix}`);
            adopt(tooltip, state.direction);
          }
        }
        if (!main?.parentElement?.hasAttribute("data-popup-open")) continue;
        const popup = document.querySelector('[role="menu"]:not([data-ending-style])');
        if (!popup) continue;
        popup.setAttribute("data-testid", `${state.id}-menu`);
        const { actions } = fixtureActions(state, t("projectActions.actions.autoDiscover"));
        const items = popup.querySelectorAll('[role="menuitem"]');
        items[0]?.setAttribute("data-testid", `${state.id}-add`);
        actions.forEach(({ id }, index) => items[index + 1]?.setAttribute("data-testid", `${state.id}-action-${id}`));
        adopt(popup, state.direction);
      }
    };
    const observer = new MutationObserver(tag);
    observer.observe(document.body, {
      subtree: true, childList: true, attributes: true,
      attributeFilter: ["aria-describedby", "data-popup-open", "data-ending-style"],
    });
    tag();
    return () => observer.disconnect();
  }, [t]);
  return null;
}

function FixtureButtons() {
  const { label, locale, setLocale, t } = useI18n();
  return (
    <div className="flex items-center gap-3 typography-ui-label">
      <button type="button" data-testid={`${HEADER_PREFIX}-scope`} onClick={() => {
        const { newSessionDraft } = useSessionUIStore.getState();
        useSessionUIStore.setState({ newSessionDraft: { ...newSessionDraft, target: "chat", open: !newSessionDraft.open } });
      }}>{t("layout.mainTab.chat")}</button>
      <button type="button" data-testid={`${HEADER_PREFIX}-${locale === "uk" ? "language-ready" : "language"}`}
        onClick={() => void setLocale("uk")}>{label("uk")}</button>
      <button type="button" data-testid={`${HEADER_PREFIX}-unassign`} onClick={() => {
        useUIStore.setState({ shortcutOverrides: { open_project_actions: UNASSIGNED_SHORTCUT } });
      }}>{t("projectActions.header.allActions")}</button>
    </div>
  );
}

export function HeaderProjectControlsFixture() {
  const [ready, setReady] = useState(false);
  const [runtime] = useState(makeSyncRuntime);
  useLayoutEffect(() => {
    const { projects, activeProjectId } = useProjectsStore.getState();
    const { currentSessionId, newSessionDraft } = useSessionUIStore.getState();
    const { openContextPreview, shortcutOverrides } = useUIStore.getState();
    const { sessions, nextTabId, createTab, setTabPurpose, setTabPreviewUrl } = useTerminalStore.getState();
    useProjectsStore.setState({ projects: [HEADER_PROJECT], activeProjectId: HEADER_PROJECT.id });
    useSessionUIStore.setState({ currentSessionId: null, newSessionDraft: { ...newSessionDraft, open: false } });
    useUIStore.setState({ openContextPreview: noop, shortcutOverrides: {} });
    for (const state of headerProjectControlsStates) {
      const { shown } = fixtureActions(state, "");
      const run = shown && headerRunOf(state, shown);
      if (!run) continue;
      createTab(run.directory, run.tabId);
      const purpose: TerminalTabPurpose = {
        type: "project-action", actionId: run.actionId, executionId: run.executionId,
      };
      if (state.startedByAgent) purpose.agentSessionId = "ses_agent";
      setTabPurpose(run.directory, run.tabId, purpose);
      if (state.previewUrl) setTabPreviewUrl(run.directory, run.tabId, state.previewUrl);
    }
    setReady(true);
    return () => {
      useProjectsStore.setState({ projects, activeProjectId });
      useSessionUIStore.setState({ currentSessionId, newSessionDraft });
      useUIStore.setState({ openContextPreview, shortcutOverrides });
      useTerminalStore.setState({ sessions, nextTabId });
    };
  }, []);
  if (!ready) return null;
  return (
    <SyncRuntimeContext.Provider value={runtime}>
      <I18nProvider>
        <TooltipProvider>
          <div className="flex flex-col items-start gap-3 p-4">
            {headerProjectControlsStates.map((state) => <Frame key={state.id} state={state} />)}
            <FixtureButtons />
          </div>
          <CaptureIDs />
        </TooltipProvider>
      </I18nProvider>
    </SyncRuntimeContext.Provider>
  );
}
