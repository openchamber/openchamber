import { useEffect, useState } from "react";

import { PullRequestView } from "@/components/views/PullRequestView";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { ThemeSystemProvider } from "@/contexts/ThemeSystemContext";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { opencodeClient } from "@/lib/opencode/client";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { useGitBaseBranchStore } from "@/stores/useGitBaseBranchStore";
import { useGitStore } from "@/stores/useGitStore";
import { ChildStoreManager } from "@/sync/child-store";
import { SessionMessageLoader } from "@/sync/session-message-loader";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { SyncRuntimeContext } from "@/sync/sync-runtime-context";

import { createWebAPIs } from "../../../../web/src/api/index";
import { pullRequestViewFixtureState } from "../../../src/ui/pull-request-view.states";
import { Tag, Tagger } from "./tag";

const web = createWebAPIs();
const runtimeAPI = {
  ...web,
  sourceControl: { ...web.sourceControl, repositoryBinding: async (directory: string) => ({
    status: "missing" as const, binding: null, revision: 1,
    repository: { repositoryId: directory, configRevision: "fixture", bare: false, remotes: [] },
  }) },
  git: { ...web.git, getBranchBase: async () => ({ base: null }) },
};

function Frame({ state }: { state: ReturnType<typeof pullRequestViewFixtureState> }) {
  const { id, width, height, direction } = state;
  const { t } = useI18n();
  return (
    <div data-testid={`${id}-frame`} dir={direction} style={{ width, height }}>
      <Tagger apply={(root) => {
        const frame = root.querySelector(`[data-testid="${id}-frame"]`);
        frame?.querySelector("[data-git-header-repository]")?.setAttribute("data-testid", `${id}-picker-trigger`);
        const retry = [...(frame?.querySelectorAll("button") ?? [])].find((button) => button.textContent?.trim() === t("gitView.empty.retryDiscovery"));
        retry?.setAttribute("data-testid", `${id}-retry`);
        const heading = frame?.querySelector(".typography-ui-header");
        if (heading?.textContent === t("gitView.pullRequest.title")) {
          heading.setAttribute("data-testid", `${id}-title`);
          heading.nextElementSibling?.setAttribute("data-testid", `${id}-hint`);
        }
      }} />
      <Tag id={id}><PullRequestView /></Tag>
    </div>
  );
}

export function PullRequestViewFixture() {
  const [state] = useState(() => pullRequestViewFixtureState(new URLSearchParams(location.search).get("case")));
  const { props } = state;
  const [ready, setReady] = useState(false);
  const [runtime] = useState(() => {
    const childStores = new ChildStoreManager();
    const runtimeKey = getRuntimeKey();
    return {
      childStores, runtimeKey, sdk: opencodeClient,
      messageLoader: new SessionMessageLoader(childStores, { sdk: opencodeClient, runtimeKey }),
      currentDirectory: { get: () => props.currentDirectory ?? "", subscribe: () => () => {} },
    };
  });
  useEffect(() => {
    const original = useGitStore.getState();
    const { currentDirectory } = useDirectoryStore.getState();
    const session = useSessionUIStore.getState();
    const { overrides } = useGitBaseBranchStore.getState();
    const root = props.currentDirectory ?? null;
    useDirectoryStore.setState({ currentDirectory: root });
    useSessionUIStore.setState({ currentSessionId: null, newSessionDraft: null });
    if (root) {
      const repositories = new Set([root, ...(props.repositoryOptions ?? []), ...(props.gitDirectory ? [props.gitDirectory] : [])]);
      for (const directory of repositories) original.setActiveDirectory(directory);
      const directories = new Map(useGitStore.getState().directories);
      for (const directory of repositories) {
        const entry = directories.get(directory);
        if (!entry) continue;
        const status = directory === root && props.rootIsGitRepo === false ? null : props.status;
        if (status && props.baseBranch) useGitBaseBranchStore.getState().setOverride(directory, status.current, props.baseBranch);
        directories.set(directory, {
          ...entry,
          isGitRepo: directory === root ? props.rootIsGitRepo ?? null : true,
          repoUnreadable: directory === root ? props.unreadable?.message ?? null : null,
          status: status ? { ...status, files: [], isClean: true, behind: 0 } : null,
          branches: status ? { all: ["main", status.current, "remotes/origin/main"], current: status.current, branches: {} } : null,
        });
      }
      const discovery = props.nestedRepos;
      const nestedReposByRoot = new Map(original.nestedReposByRoot);
      if (discovery !== undefined) nestedReposByRoot.set(root, Array.isArray(discovery) ? { repositories: discovery, completeness: "complete" } : discovery);
      else nestedReposByRoot.delete(root);
      const nestedRepoSelection = new Map(original.nestedRepoSelection);
      if (props.gitDirectory && props.gitDirectory !== root) nestedRepoSelection.set(root, props.gitDirectory);
      else nestedRepoSelection.delete(root);
      useGitStore.setState({
        directories, nestedReposByRoot, nestedRepoSelection,
        ensureAll: async () => {},
        ensureStatus: async () => {},
        recheckRepository: async () => {},
        ensureNestedRepos: async (directory) => {
          if (props.nestedRepos !== null || directory !== root) return;
          const next = new Map(useGitStore.getState().nestedReposByRoot);
          if (!next.has(root)) return;
          if (document.activeElement?.getAttribute("data-testid") !== `${state.id}-retry`) return;
          next.delete(root);
          useGitStore.setState({ nestedReposByRoot: next });
        },
      });
    }
    setReady(true);
    return () => {
      useDirectoryStore.setState({ currentDirectory });
      useSessionUIStore.setState({ currentSessionId: session.currentSessionId, newSessionDraft: session.newSessionDraft });
      useGitStore.setState(original);
      useGitBaseBranchStore.setState({ overrides });
    };
  }, [props, state.id]);
  return (
    <RuntimeAPIContext.Provider value={runtimeAPI}>
      <I18nProvider>
        <ThemeSystemProvider>
          <SyncRuntimeContext.Provider value={runtime}>
            {ready ? <Frame state={state} /> : null}
          </SyncRuntimeContext.Provider>
        </ThemeSystemProvider>
      </I18nProvider>
    </RuntimeAPIContext.Provider>
  );
}
