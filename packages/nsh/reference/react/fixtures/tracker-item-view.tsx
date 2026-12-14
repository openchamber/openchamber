import { useLayoutEffect, useState } from "react";

import { TrackerItemView } from "@/components/views/TrackerItemView";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import type { RepositoryReferenceQuery } from "@/lib/api/types";
import { useI18nStore } from "@/lib/i18n";
import { dict as arabic } from "@/lib/i18n/messages/ar";
import { githubLikeDescriptor } from "@/lib/source-control/providers/descriptor.fixture";
import { useSourceControlProviderRegistry } from "@/lib/source-control/providers/registry";
import type { SourceControlReadContext } from "@/lib/source-control/types";
import { linearLikeTrackerDescriptor } from "@/lib/trackers/descriptor.fixture";
import { useTrackerRegistry } from "@/lib/trackers/registry";
import { useTrackerAuthStore } from "@/stores/useTrackerAuthStore";
import { useGitStore } from "@/stores/useGitStore";
import { createWebAPIs } from "../../../../web/src/api/index";

import { fixtureBinding, fixtureDetail, fixtureDirectory, fixturePanel, fixturePull, fixtureTab, fixtureTrackerItem, repositoryFailure, trackerFailure, trackerItemViewStates, type TrackerViewState } from "../../../src/ui/tracker-item-view.states";
import { LogoProviders } from "./openchamber-logo";

function createFixtureApis(state: TrackerViewState) {
  const base = createWebAPIs();
  const trackers = base.trackers;
  if (!trackers) throw new Error("Fixture has no tracker API");
  let trackerReads = 0;
  let repositoryReads = 0;
  return {
    ...base,
    trackers: {
      ...trackers,
      get: async () => {
        trackerReads += 1;
        if (state.variant === "tracker-loading") return new Promise<never>(() => {});
        if (state.variant === "tracker-failed" && trackerReads === 1) throw new Error(trackerFailure);
        return {
          connected: true as const,
          item: state.rtl ? { ...fixtureTrackerItem, title: "محاذاة عنوان الإعدادات مع الحفاظ على الإجراءات السريعة" } : fixtureTrackerItem,
        };
      },
    },
    git: {
      ...base.git,
      checkIsGitRepository: async () => state.variant !== "discovery-failed",
      getGitStatus: async () => ({ current: "main", tracking: null, ahead: 0, behind: 0, files: [], isClean: true }),
    },
    sourceControl: {
      ...base.sourceControl,
      repositoryBinding: async () => fixtureBinding,
      references: async (context: SourceControlReadContext, query: RepositoryReferenceQuery) => {
        repositoryReads += 1;
        if (state.variant === "repository-loading") return new Promise<never>(() => {});
        if (state.variant === "repository-error" && repositoryReads === 1) throw new Error(repositoryFailure);
        const available = query.kind === "pull" && state.variant !== "repository-missing" && (state.variant !== "repository-linked" || context.linked);
        return {
          connected: true as const,
          repo: { owner: "acme", repo: "app", url: "https://github.com/acme/app" },
          items: available ? [fixturePull] : [],
          total: available ? 1 : 0,
          cursor: null,
          hasMore: false,
        };
      },
      referenceDetail: async () => ({ connected: true as const, detail: fixtureDetail }),
      referenceLabels: async () => [],
    },
  };
}

function Fixture({ state }: { state: TrackerViewState }) {
  const [api] = useState(() => createFixtureApis(state));
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const language = useI18nStore.getState();
    const discovery = useGitStore.getState().nestedReposByRoot;
    const fetchOriginal = window.fetch;
    const openOriginal = window.open;
    const githubBase = githubLikeDescriptor();
    const github = { ...githubBase, features: { ...githubBase.features, referenceSearch: true, referenceDetail: true } };
    const linear = linearLikeTrackerDescriptor();
    useTrackerRegistry.setState({ ordered: [linear], byId: new Map([[linear.id, linear]]), status: "ready", holdsList: true });
    useSourceControlProviderRegistry.setState({ ordered: [github], byId: new Map([[github.id, github]]), status: "ready", holdsList: true });
    useTrackerAuthStore.setState({
      entries: { linear: { status: { connected: state.variant !== "tracker-disconnected" }, hasChecked: true, isLoading: false } },
    });
    useGitStore.setState({ nestedReposByRoot: new Map([[fixtureDirectory, state.variant === "discovery-failed" ? null : { repositories: [], completeness: "complete" }]]) });
    if (state.rtl) useI18nStore.setState({ locale: "ar", dictionary: arabic });
    window.open = () => null;
    window.fetch = (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input, location.href);
      if (url.pathname === "/api/fs/git-dirs") return Promise.resolve(Response.json({ repositories: [{ path: fixtureDirectory }], complete: true }));
      return url.pathname.startsWith("/api/") ? Promise.resolve(Response.json({}, { status: 404 })) : fetchOriginal(input, init);
    };
    setReady(true);
    const tag = () => {
      const root = document.querySelector(`[data-testid="${state.id}"]`);
      const status = root?.querySelector(".text-center");
      status?.querySelector("span")?.setAttribute("data-testid", `${state.id}-message`);
      status?.querySelector("button")?.setAttribute("data-testid", `${state.id}-action`);
      root?.querySelector('button[aria-label="Refresh"]')?.setAttribute("data-testid", `${state.id}-preview-refresh`);
    };
    const observer = new MutationObserver(tag);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      window.open = openOriginal;
      window.fetch = fetchOriginal;
      useGitStore.setState({ nestedReposByRoot: discovery });
      if (state.rtl) useI18nStore.setState(language);
    };
  }, [state]);
  return (
    <LogoProviders>
      <RuntimeAPIContext.Provider value={api}>
        <div className="w-fit bg-background p-4" data-testid="fixture">
          <div style={{ width: state.width, height: 560 }} dir={state.rtl ? "rtl" : "ltr"} data-testid={`${state.id}-frame`}>
            <div data-testid={state.id} className="h-full min-h-0">
              {ready ? <TrackerItemView url={state.url} directory={fixtureDirectory} panelDirectory={fixturePanel} tabId={fixtureTab} foreign={state.variant === "repository-foreign"} visible /> : null}
            </div>
          </div>
        </div>
      </RuntimeAPIContext.Provider>
    </LogoProviders>
  );
}

export function TrackerItemViewFixture() {
  return <Fixture state={trackerItemViewStates[0]} />;
}

export const trackerItemViewFixtures = trackerItemViewStates.slice(1).map((state) => [state.id, () => <Fixture state={state} />] as const);
