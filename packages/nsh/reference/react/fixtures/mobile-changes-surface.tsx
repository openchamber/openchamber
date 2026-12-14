import { useLayoutEffect, useState } from "react";
import { OpenCode } from "@opencode/client";

import { MobileChangesPane } from "@/apps/MobileChangesSurface";
import { TooltipProvider } from "@/components/ui/tooltip";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { I18nProvider, useI18n } from "@/lib/i18n";
import type { GetGitFileDiffOptions } from "@/lib/api/types";
import { useGitStore } from "@/stores/useGitStore";
import { SyncProvider } from "@/sync/sync-context";

import { createWebAPIs } from "../../../../web/src/api/index";
import { changesID, changesInputs, fixtureDiff, fixtureHeight, mobileChangesSurfaceStates } from "../../../src/ui/mobile-changes-surface.states";
import type { ChangesState } from "../../../src/ui/mobile-changes-surface.states";
import { Tagger } from "./tag";

const sdk = OpenCode.make({ baseUrl: "http://changes.test", fetch: () => new Promise<Response>(() => {}) });
const inputs = mobileChangesSurfaceStates.map(changesInputs);
const noBranches = { all: [], current: "", branches: {}, defaultBranches: {} };
const emptyLog = { all: [], latest: null, total: 0 };

function ChangesFrame({ state }: { state: ChangesState }) {
  const { directory, isGitRepo, status, ...props } = inputs[mobileChangesSurfaceStates.indexOf(state)];
  const [api] = useState(() => {
    const web = createWebAPIs();
    return {
      ...web,
      git: {
        ...web.git,
        checkIsGitRepository: async () => isGitRepo === true,
        getGitStatus: async () => isGitRepo === null ? new Promise<never>(() => {}) : status,
        getGitBranches: async () => noBranches,
        getGitLog: async () => emptyLog,
        getGitFileDiff: async (_directory: string, { path }: GetGitFileDiffOptions) => ({ ...fixtureDiff, path, submodule: null }),
      },
    };
  });
  return (
    <div data-testid={`${changesID(state)}-frame`} dir={state.direction} style={{ width: state.width, height: fixtureHeight }}>
      <SyncProvider sdk={sdk} directory={props.rootDirectory}>
        <RuntimeAPIContext.Provider value={api}>
          <MobileChangesPane {...props} onClose={() => undefined} />
        </RuntimeAPIContext.Provider>
      </SyncProvider>
    </div>
  );
}

function FixtureContents() {
  const { t } = useI18n();
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const previous = useGitStore.getState();
    for (const { directory, isGitRepo, status, repository } of inputs) {
      if (!directory) continue;
      useGitStore.getState().setActiveDirectory(directory);
      const state = useGitStore.getState();
      const existing = state.getDirectoryState(directory);
      if (!existing) continue;
      const now = Date.now();
      const directories = new Map(state.directories);
      directories.set(directory, {
        ...existing, isGitRepo, status: isGitRepo ? status : null, repoUnreadable: repository.unreadable?.message ?? null,
        isLoadingStatus: isGitRepo === null, branches: noBranches, log: emptyLog,
        lastRepoCheckAt: now, lastStatusFetch: now, lastBranchesFetch: now, lastLogFetch: now, lastIdentityFetch: now,
      });
      useGitStore.setState({ directories });
    }
    setReady(true);
    return () => { useGitStore.setState({ directories: previous.directories, activeDirectory: previous.activeDirectory }); };
  }, []);
  const tag = (root: HTMLElement) => {
    for (const state of mobileChangesSurfaceStates) {
      const id = changesID(state);
      const frame = root.querySelector(`[data-testid="${id}-frame"]`);
      for (const [label, part] of [
        [t("diffView.scope.selectorAria"), "mode"],
        [t("mobile.surface.closeAria"), "close"],
      ]) {
        [...(frame?.querySelectorAll("button") ?? [])].find((button) => button.getAttribute("aria-label") === label)?.setAttribute("data-testid", `${id}-${part}`);
      }
      frame?.firstElementChild?.setAttribute("data-testid", id);
    }
  };
  return (
    <>
      <Tagger apply={tag} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {ready ? mobileChangesSurfaceStates.map((state) => <ChangesFrame key={state.scenario} state={state} />) : null}
      </div>
    </>
  );
}

export function MobileChangesSurfaceFixture() {
  return <I18nProvider><TooltipProvider><FixtureContents /></TooltipProvider></I18nProvider>;
}
