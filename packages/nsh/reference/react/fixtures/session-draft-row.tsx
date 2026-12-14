import { useLayoutEffect } from "react";

import { SessionDraftRow } from "@/components/session/sidebar/works/SessionDraftRow";
import { I18nProvider } from "@/lib/i18n";
import { useGitStore } from "@/stores/useGitStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { SESSION_DRAFT_ROW_PROJECTS, sessionDraftRowStates } from "../../../src/ui/session-draft-row.states";
import { Tag, Tagger } from "./tag";

type GitState = ReturnType<typeof useGitStore.getState>;
type DirectoryGitState = GitState["directories"] extends Map<string, infer D> ? D : never;

function seed() {
  useProjectsStore.setState({ projects: SESSION_DRAFT_ROW_PROJECTS });
  const branches = new Map<string, DirectoryGitState>();
  for (const state of sessionDraftRowStates) {
    if (!state.branch) continue;
    branches.set(state.draft.directory, {
      isGitRepo: true,
      repoUnreadable: null,
      status: { current: state.branch, tracking: null, ahead: 0, behind: 0, files: [], isClean: true },
      linesOwed: false,
      branches: null,
      log: null,
      identity: null,
      diffCache: new Map(),
      indexRevision: 0,
      lastRepoCheckAt: 0,
      lastStatusFetch: 0,
      lastStatusChange: 0,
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
  }
  useGitStore.setState({ directories: branches });
  const selected = sessionDraftRowStates.find((state) => state.selected);
  if (selected) {
    useSessionUIStore.setState((current) => ({
      currentSessionId: null,
      newSessionDraft: { ...current.newSessionDraft, open: true, workDraftId: selected.draft.id },
    }));
  }
}

seed();

const tagControls = (root: HTMLElement) => {
  for (const { id } of sessionDraftRowStates) {
    const row = root.querySelector(`[data-testid="${id}"]`);
    row?.querySelector('[role="button"]')?.setAttribute("data-testid", `${id}-open`);
    row?.querySelector("button")?.setAttribute("data-testid", `${id}-discard`);
  }
};

export function SessionDraftRowFixture() {
  useLayoutEffect(seed, []);
  return (
    <I18nProvider>
      <Tagger apply={tagControls} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {sessionDraftRowStates.map(({ id, width, direction, draft, props }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            <Tag id={id}>
              <SessionDraftRow {...props} draft={draft} setSessionSwitcherOpen={() => undefined} />
            </Tag>
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
