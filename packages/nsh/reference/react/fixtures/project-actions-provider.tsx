import { useLayoutEffect, useState } from "react";
import { ProjectActionsProvider } from "@/components/layout/ProjectActionsProvider";
import { useProjectActions } from "@/components/layout/projectActionsRunnerContext";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { useI18n, useI18nStore } from "@/lib/i18n";
import { dict } from "@/lib/i18n/messages/de";
import { opencodeClient } from "@/lib/opencode/client";
import { forgetSpaceCreationRequest, noteSpaceCreationRequest } from "@/lib/spaces/space-creation-requests";
import type { SpaceEntry } from "@/lib/spaces/spaces-api";
import { useSpacesStore } from "@/lib/spaces/spaces-store";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useTerminalStore } from "@/stores/useTerminalStore";
import { ChildStoreManager } from "@/sync/child-store";
import { SessionMessageLoader } from "@/sync/session-message-loader";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { SyncRuntimeContext } from "@/sync/sync-runtime-context";

import { createWebAPIs } from "../../../../web/src/api/index";
import { projectActionsFixtureLocale, projectActionsProviderStates, scopeLocalDirectory, scopeModes, scopeProject, scopeRemoteDirectory } from "../../../src/ui/project-actions-provider.states";
import type { ScopeMode } from "../../../src/ui/project-actions-provider.states";
import { LogoProviders } from "./openchamber-logo";

const requestId = "project-actions-fixture-request";
const spaceId = "0123456789ab";
const space: SpaceEntry = {
  id: spaceId, name: "Fixture Space", placeId: "local", state: "running", machine: null,
  projectDirectory: scopeProject.path, directory: scopeRemoteDirectory, projectFolder: { path: null, found: null },
  stoppedIdle: false, step: null, failure: null, network: null, grants: [], access: null, needsAccess: [],
  accessFailures: [], damage: null, setup: null,
};
const action = { id: "fixture-scope", name: "Fixture scope", command: "printf '%s\\n' fixture" };

function InspectRunner() {
  const runner = useProjectActions();
  return (
    <span data-testid="project-actions-provider-scope-value">
      {JSON.stringify([runner?.available ?? false, runner?.runOf(action)?.directory ?? ""])}
    </span>
  );
}

function ScopeFixture() {
  const [mode, setMode] = useState<ScopeMode>("none");
  const owned = mode !== "none" && mode !== "ready-without-owner";
  const select = (next: ScopeMode) => {
    const owner = next !== "none" && next !== "ready-without-owner";
    const remote = ["preparing", "ready", "ready-without-owner"].includes(next);
    const { newSessionDraft } = useSessionUIStore.getState();
    useProjectsStore.setState({ projects: owner ? [scopeProject] : [], activeProjectId: owner ? scopeProject.id : null });
    useSessionUIStore.setState({
      currentSessionId: null, newSessionDraft: {
        ...newSessionDraft, open: next !== "none", target: "project", directoryOverride: owner ? scopeLocalDirectory : null,
        bootstrapPendingDirectory: null, pendingWorktreeRequestId: remote ? requestId : null,
      },
    });
    useSpacesStore.setState({ journey: remote && next !== "preparing" ? new Map([[spaceId, space]]) : null });
    setMode(next);
  };
  return (
    <div data-testid="project-actions-provider-scope" className="flex flex-col items-start gap-2">
      <div className="flex flex-wrap gap-2">
        {scopeModes.map((next) => <button key={next} type="button" data-testid={`project-scope-${next}`} onClick={() => select(next)}>{next}</button>)}
      </div>
      <ProjectActionsProvider key={String(owned)}><InspectRunner /></ProjectActionsProvider>
    </div>
  );
}

function Frames() {
  const { t } = useI18n();
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
      {projectActionsProviderStates.map(({ id, width, direction, message }) => (
        <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
          <ProjectActionsProvider>
            {message ? <div data-testid={id} className="bg-muted text-start text-[14px] leading-[20px]">{t(message)}</div> : null}
          </ProjectActionsProvider>
        </div>
      ))}
      <ScopeFixture />
    </div>
  );
}

export function ProjectActionsProviderFixture() {
  const [ready, setReady] = useState(false);
  const [api] = useState(() => createWebAPIs());
  const [sync] = useState(() => {
    const childStores = new ChildStoreManager();
    const runtimeKey = "reference:project-actions-provider";
    return {
      childStores,
      runtimeKey,
      sdk: opencodeClient.getSdkClient(),
      currentDirectory: { get: () => "", subscribe: () => () => undefined },
      messageLoader: new SessionMessageLoader(childStores, { sdk: opencodeClient, runtimeKey }),
    };
  });
  useLayoutEffect(() => {
    const { projects, activeProjectId } = useProjectsStore.getState();
    const { currentSessionId, newSessionDraft } = useSessionUIStore.getState();
    const { locale, dictionary } = useI18nStore.getState();
    const { journey } = useSpacesStore.getState();
    const terminal = useTerminalStore.getState();
    const fetch = window.fetch;
    window.fetch = async (input, init) => {
      const url = input instanceof Request ? input.url : input.toString();
      if (url.includes(`/api/projects/${scopeProject.id}/config`)) return Response.json(null, { status: 404 });
      return fetch(input, init);
    };
    noteSpaceCreationRequest(requestId, spaceId);
    for (const directory of [scopeLocalDirectory, scopeRemoteDirectory]) {
      const tab = terminal.createTab(directory);
      terminal.setTabPurpose(directory, tab, { type: "project-action", actionId: action.id, executionId: "fixture-execution" });
      terminal.setTabSessionId(directory, tab, "fixture-terminal");
      terminal.setTabLifecycle(directory, tab, "stopping");
    }
    useProjectsStore.setState({ projects: [], activeProjectId: null });
    useSessionUIStore.setState({ currentSessionId: null, newSessionDraft: { ...newSessionDraft, open: false } });
    useI18nStore.setState({ locale: projectActionsFixtureLocale, dictionary: dict });
    setReady(true);
    return () => {
      window.fetch = fetch;
      forgetSpaceCreationRequest(requestId);
      useSpacesStore.setState({ journey });
      useTerminalStore.setState(terminal);
      sync.messageLoader.dispose();
      useProjectsStore.setState({ projects, activeProjectId });
      useSessionUIStore.setState({ currentSessionId, newSessionDraft });
      useI18nStore.setState({ locale, dictionary });
    };
  }, [sync]);
  if (!ready) return null;
  return (
    <LogoProviders>
      <RuntimeAPIContext.Provider value={api}>
        <SyncRuntimeContext.Provider value={sync}><Frames /></SyncRuntimeContext.Provider>
      </RuntimeAPIContext.Provider>
    </LogoProviders>
  );
}
