import { useEffect, useLayoutEffect, useState } from "react";
import type { ReactNode } from "react";
import { OpenCode } from "@opencode/client";

import { DedicatedMobileAppProvider } from "@/apps/mobileAppContext";
import { computeLastReplyCacheHit } from "@/components/chat/work-status/contextUsage";
import { LeaveWorkStatusContext } from "@/components/chat/work-status/leaveWorkStatus";
import { WorkStatusPrimaryGroup } from "@/components/chat/work-status/WorkStatusPrimaryGroup";
import { TooltipProvider } from "@/components/ui/tooltip";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { I18nProvider } from "@/lib/i18n";
import { useNodesStore } from "@/lib/locations/nodes-store";
import type { NodeMark } from "@/lib/locations/nodes-store";
import type { Session } from "@/lib/opencode/model";
import { getRuntimeKey } from "@/lib/runtime-switch";
import type { SourceControlReadContext } from "@/lib/source-control/types";
import type { SpaceEntry } from "@/lib/spaces/spaces-api";
import { useSpacesStore } from "@/lib/spaces/spaces-store";
import { getSourceControlStatusKey, useGitHubPrStatusStore } from "@/stores/useGitHubPrStatusStore";
import { useGitStore } from "@/stores/useGitStore";
import { useSessionCostSettingsStore } from "@/stores/useSessionCostSettingsStore";
import { SyncProvider, useDirectoryStore } from "@/sync/sync-context";
import { createWebAPIs } from "../../../../web/src/api/index";

import {
  PRIMARY_GROUP_COST_SETTINGS,
  PRIMARY_GROUP_DIRECTORY,
  PRIMARY_GROUP_NODE_ID,
  PRIMARY_GROUP_SPACE_ID,
  primaryGroupDirectory,
  workStatusPrimaryGroupStates,
} from "../../../src/ui/work-status-primary-group.states";
import type { WorkStatusPrimaryGroupState } from "../../../src/ui/work-status-primary-group.states";

const states = workStatusPrimaryGroupStates;

const sdk = OpenCode.make({
  baseUrl: "https://work-status.test",
  fetch: async (request) => {
    const path = new URL(request instanceof Request ? request.url : request.toString()).pathname;
    if (path.endsWith("/event")) return new Response(new ReadableStream(), { headers: { "content-type": "text/event-stream" } });
    const body = path.endsWith("/location") ? { directory: PRIMARY_GROUP_DIRECTORY, project: { id: "project", directory: PRIMARY_GROUP_DIRECTORY, canonical: PRIMARY_GROUP_DIRECTORY } } : path.endsWith("/session/active") ? {} : { data: [] };
    return new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
  },
});

const gitEntry = (status: WorkStatusPrimaryGroupState["gitStatus"], now: number) => ({
  isGitRepo: true,
  repoUnreadable: null,
  status,
  linesOwed: false,
  branches: null,
  log: null,
  identity: null,
  diffCache: new Map(),
  indexRevision: 0,
  lastRepoCheckAt: now,
  lastStatusFetch: now,
  lastStatusChange: now,
  lastLogFetch: 0,
  lastBranchesFetch: 0,
  lastIdentityFetch: 0,
  logMaxCount: 0,
  askedRemoteOnlyBranches: [],
  isLoadingStatus: false,
  isLoadingLog: false,
  isLoadingBranches: false,
  isLoadingIdentity: false,
});

const gitDirectoryOf = (state: WorkStatusPrimaryGroupState) => state.gitDirectory ?? primaryGroupDirectory(state);

function seedGit() {
  const directories = new Map(useGitStore.getState().directories);
  const nestedRepoSelection = new Map(useGitStore.getState().nestedRepoSelection);
  const now = Date.now();
  for (const state of states) {
    if (!state.gitStatus) continue;
    const root = primaryGroupDirectory(state);
    const gitDirectory = gitDirectoryOf(state);
    directories.set(gitDirectory, gitEntry(state.gitStatus, now));
    if (gitDirectory !== root) {
      directories.set(root, gitEntry(state.gitStatus, now));
      nestedRepoSelection.set(root, gitDirectory);
    }
  }
  useGitStore.setState({ directories, nestedRepoSelection });
}

const SPACE: SpaceEntry = {
  id: PRIMARY_GROUP_SPACE_ID,
  name: "",
  taskTitle: null,
  placeId: "docker",
  machine: null,
  projectDirectory: null,
  directory: null,
  projectFolder: { path: null, found: null },
  state: "running",
  stoppedIdle: false,
  step: null,
  failure: null,
  network: null,
  grants: [],
  access: null,
  needsAccess: [],
  accessFailures: [],
  damage: null,
  setup: null,
};

const NODE: NodeMark = {
  id: PRIMARY_GROUP_NODE_ID,
  name: "",
  serverId: null,
  state: "complete",
  conflicts: 0,
  reach: "online",
  route: null,
  slots: null,
  projects: [],
};

function seedPlaces() {
  const space = states.find((state) => state.spaceName !== undefined);
  const machine = states.find((state) => state.machineName !== undefined);
  if (space) useSpacesStore.setState({ journey: new Map([[PRIMARY_GROUP_SPACE_ID, { ...SPACE, name: space.spaceName ?? "" }]]) });
  if (machine) useNodesStore.setState({ nodes: new Map([[PRIMARY_GROUP_NODE_ID, { ...NODE, name: machine.machineName ?? "" }]]) });
}

function seedPullRequests() {
  const store = useGitHubPrStatusStore.getState();
  const runtimeKey = getRuntimeKey();
  for (const state of states) {
    const pr = state.pr;
    const branch = state.gitStatus?.current;
    if (!pr || !branch) continue;
    const directory = gitDirectoryOf(state);
    const context: SourceControlReadContext = {
      provider: "github",
      instance: "github.com",
      directory,
      repositoryId: "example_repo",
      accountId: "github.com#1",
      bindingRevision: 1,
      primaryRemote: "origin",
    };
    const key = getSourceControlStatusKey(context, branch);
    store.ensureEntry(key);
    const entry = useGitHubPrStatusStore.getState().entries[key];
    if (!entry) continue;
    useGitHubPrStatusStore.setState((current) => ({
      entries: {
        ...current.entries,
        [key]: {
          ...entry,
          status: {
            connected: true,
            identity: { provider: "github", instance: "github.com" },
            pr: { number: pr.number, title: pr.title, url: pr.url, state: "open", draft: pr.draft, base: pr.base, head: pr.head },
            checks: pr.checks,
            repo: { owner: "example", repo: "repo" },
          },
          isInitialStatusResolved: true,
          lastRefreshAt: Date.now(),
        },
      },
    }));
    const ownerId = `fixture-${state.id}`;
    store.commitActiveContexts(runtimeKey, directory, ownerId, store.beginActiveContextsLoad(runtimeKey, directory, ownerId), [context]);
  }
}

const session = (id: string, directory: string, cost: number, parentID?: string): Session => ({
  id,
  parentID,
  projectID: "project",
  directory,
  title: id,
  cost,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 1 },
});

function seedCostSettings() {
  useSessionCostSettingsStore.setState({ ...PRIMARY_GROUP_COST_SETTINGS, runtimeKey: getRuntimeKey() });
}

const SECTION_ROW_CLASS = "h-[1.625rem]";

function sectionRows(state: WorkStatusPrimaryGroupState) {
  const repository = state.showRepository ? [
    state.spaceName !== undefined ? "space" : null,
    state.machineName !== undefined ? "machine" : null,
    state.gitStatus?.current ? "branch" : null,
    state.gitDirectory && state.gitDirectory !== primaryGroupDirectory(state) ? "nested" : null,
    state.gitStatus && state.gitStatus.files.length > 0 ? "changes" : null,
    state.pr ? "pr" : null,
    state.pr?.checks && state.pr.checks.total > 0 ? "checks" : null,
  ].filter((name) => name !== null) : [];
  const hasContext = state.messages.some((message) => message.role === "assistant");
  const session = state.showSession ? [
    hasContext ? "context" : null,
    computeLastReplyCacheHit(state.messages) !== null ? "cache-hit" : null,
  ].filter((name) => name !== null) : [];
  return { session, repository };
}

function tagParts(root: HTMLElement, state: WorkStatusPrimaryGroupState) {
  const rows = sectionRows(state);
  const sections = Array.from(root.querySelectorAll<HTMLElement>("section"));
  const names = [
    rows.session.length > 0 || (state.showSession && state.cost) ? "session" : null,
    rows.repository.length > 0 ? "repository" : null,
  ].filter((name) => name !== null);
  sections.forEach((section, index) => {
    const name = names[index];
    if (!name) return;
    section.setAttribute("data-testid", `${state.id}-${name}`);
    const found = Array.from(section.children).filter((child) => child.classList.contains(SECTION_ROW_CLASS));
    const expected = name === "session" ? rows.session : rows.repository;
    found.forEach((row, rowIndex) => {
      const part = expected[rowIndex];
      if (part) row.setAttribute("data-testid", `${state.id}-${part}`);
    });
  });
}

function MobileFrame({ state, children }: { state: WorkStatusPrimaryGroupState; children: ReactNode }) {
  if (!state.mobile) return <>{children}</>;
  const none = () => undefined;
  return (
    <DedicatedMobileAppProvider actions={{ openChanges: none, openFiles: none, openSourceBoard: none, openPlan: none, openReceivedPage: none }}>
      <LeaveWorkStatusContext.Provider value={none}>{children}</LeaveWorkStatusContext.Provider>
    </DedicatedMobileAppProvider>
  );
}

function State({ state }: { state: WorkStatusPrimaryGroupState }) {
  const directory = primaryGroupDirectory(state);
  const store = useDirectoryStore(directory);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const seed = () => {
      const sessionId = state.sessionId ?? "";
      const cost = state.cost;
      const sessions = cost && state.sessionId ? [
        session(state.sessionId, directory, cost.ownCost),
        ...cost.subagentCosts.map((value, index) => session(`${state.sessionId}_child_${index}`, directory, value, state.sessionId ?? undefined)),
      ] : store.getState().session;
      store.setState({ session: sessions, message: { ...store.getState().message, [sessionId]: [...state.messages] } });
      seedGit();
      seedPlaces();
      seedPullRequests();
      seedCostSettings();
    };
    seed();
    const again = window.setTimeout(seed, 300);
    setReady(true);
    return () => window.clearTimeout(again);
  }, [directory, state, store]);
  useLayoutEffect(() => {
    const root = document.querySelector<HTMLElement>(`[data-testid="${state.id}"]`);
    if (!root) return;
    tagParts(root, state);
    const observer = new MutationObserver(() => tagParts(root, state));
    observer.observe(root, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [state, ready]);
  if (!ready) return null;
  return (
    <MobileFrame state={state}>
      <WorkStatusPrimaryGroup
        sessionId={state.sessionId}
        directory={directory}
        goalRow={null}
        showSession={state.showSession}
        showRepository={state.showRepository}
      >
        {({ session: sessionSection, repository }) => (
          <div style={{ display: "flex", flexDirection: "column", gap: 8, width: "100%" }}>
            {sessionSection}
            {repository}
          </div>
        )}
      </WorkStatusPrimaryGroup>
    </MobileFrame>
  );
}

export function WorkStatusPrimaryGroupFixture() {
  const [api] = useState(() => createWebAPIs());
  return (
    <I18nProvider>
      <TooltipProvider>
        <RuntimeAPIContext.Provider value={api}>
          <SyncProvider sdk={sdk} directory={PRIMARY_GROUP_DIRECTORY}>
            <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
              {states.map((state) => (
                <div key={state.id} dir={state.direction} data-testid={state.id} style={{ width: state.width }}>
                  <State state={state} />
                </div>
              ))}
            </div>
          </SyncProvider>
        </RuntimeAPIContext.Provider>
      </TooltipProvider>
    </I18nProvider>
  );
}
