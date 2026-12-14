import * as React from "react";
import { DirectionProvider } from "@base-ui/react/direction-provider";

import { BranchSelector } from "@/components/multirun/BranchSelector";
import { Button } from "@/components/ui/button";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import type { RuntimeAPIs } from "@/lib/api/types";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import { useGitStore } from "@/stores/useGitStore";

import { multirunBranchSelectorStates } from "../../../src/ui/multirun-branch-selector.states";
import type { MultirunBranchSelectorFixtureState } from "../../../src/ui/multirun-branch-selector.states";

type DirectoryState = ReturnType<typeof useGitStore.getState>["directories"] extends Map<string, infer S> ? S : never;

const directoryState = (git: NonNullable<(typeof multirunBranchSelectorStates)[number]["git"]>): DirectoryState => ({
  isGitRepo: git.isGitRepo,
  repoUnreadable: null,
  status: null,
  linesOwed: false,
  branches: git.branches ? { all: git.branches, current: git.branches[0] ?? "", branches: {} } : null,
  log: null,
  identity: null,
  diffCache: new Map(),
  indexRevision: 0,
  lastRepoCheckAt: 1,
  lastStatusFetch: 1,
  lastStatusChange: 1,
  lastLogFetch: 0,
  lastBranchesFetch: git.branches ? 1 : 0,
  lastIdentityFetch: 0,
  logMaxCount: 25,
  askedRemoteOnlyBranches: [],
  isLoadingStatus: git.isLoadingStatus === true,
  isLoadingLog: false,
  isLoadingBranches: git.isLoadingBranches === true,
  isLoadingIdentity: false,
});

function installGitResponses() {
  const fetch = window.fetch;
  const projects = multirunBranchSelectorStates.filter((state) => state.defaultBranch);
  window.fetch = (request, init) => {
    const url = new URL(request instanceof Request ? request.url : request, location.href);
    const state = projects.find((project) => project.directory === url.searchParams.get("directory"));
    if (state && url.pathname === "/api/git/projects") {
      return Promise.resolve(Response.json({ projects: projects.map(({ directory }) => ({ directory, root: directory })) }));
    }
    if (state && url.pathname === "/api/git/status/batch") {
      return Promise.resolve(new Response(null, { status: 404 }));
    }
    if (state && url.pathname === "/api/git/status") {
      return Promise.resolve(Response.json({
        current: state.rootBranch ?? "",
        tracking: null,
        ahead: 0,
        behind: 0,
        files: [],
        isClean: true,
      }));
    }
    return fetch(request, init);
  };
  return () => { window.fetch = fetch; };
}

function BranchSelectorTagger() {
  const { t } = useI18n();
  const remoteLabel = t("multiRun.branchSelector.groups.remoteBranches");
  React.useLayoutEffect(() => {
    const fixture = document.getElementById("fixture");
    if (!fixture) return;
    let taggedPopup: Element | null = null;
    const clearPopupTags = () => {
      taggedPopup?.querySelectorAll("[data-testid]").forEach((node) => node.removeAttribute("data-testid"));
    };
    const run = () => {
      observer.disconnect();
      for (const { id } of multirunBranchSelectorStates) document.getElementById(id)?.setAttribute("data-testid", id);
      const open = fixture.querySelector('[data-slot="select-trigger"][aria-expanded="true"]');
      const id = open?.id;
      const controls = open?.getAttribute("aria-controls");
      const popup = (controls ? document.getElementById(controls)?.closest('[data-slot="select-content"]') : null) ?? null;
      if (taggedPopup !== popup) {
        clearPopupTags();
        taggedPopup = popup;
      }
      if (open && id && popup) {
        const groups = [...popup.querySelectorAll('[data-slot="select-group"]')];
        groups.forEach((group, index) => {
          group.querySelector('[data-slot="select-label"]')?.setAttribute("data-testid", `${id}-group-${index}`);
          const remote = group.querySelector('[data-slot="select-label"]')?.textContent === remoteLabel;
          for (const item of group.querySelectorAll('[data-slot="select-item"]')) {
            const branch = item.textContent ?? "";
            item.setAttribute("data-testid", `${id}-item-${remote ? `remotes/${branch}` : branch}`);
          }
        });
        popup.querySelector('[data-slot="select-separator"]')?.setAttribute("data-testid", `${id}-separator-1`);
        popup.closest("[data-base-ui-portal]")?.setAttribute("dir", open.closest("[dir]")?.getAttribute("dir") ?? "ltr");
      }
      observer.observe(fixture, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-expanded", "aria-controls"] });
    };
    const observer = new MutationObserver(run);
    run();
    return () => {
      observer.disconnect();
      clearPopupTags();
    };
  }, [remoteLabel]);
  return null;
}

// SAFETY: the selector only reads `git`, which may be absent.
const runtimeApis = {} as RuntimeAPIs;

function BranchSelectorFrame({ state }: { state: MultirunBranchSelectorFixtureState }) {
  const { locale } = useI18n();
  const direction = locale === "ar" ? "rtl" : state.direction;
  const [value, setValue] = React.useState(state.props.value);
  const onChange = React.useCallback((branch: string) => {
    if (!state.defaultBranch) setValue(branch);
  }, [state.defaultBranch]);
  return (
    <DirectionProvider direction={direction}>
      <div dir={direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
        <BranchSelector
          id={state.id}
          directory={state.directory}
          value={value}
          disabled={state.props.disabled}
          className={state.props.class}
          onChange={onChange}
        />
      </div>
    </DirectionProvider>
  );
}

function FixtureContent() {
  const { locale, t } = useI18n();
  return (
    <div data-slot="dialog-content" dir="ltr" style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16, width: 360, minHeight: 760 }}>
      <BranchSelectorTagger />
      {multirunBranchSelectorStates.map((state) => <BranchSelectorFrame key={state.id} state={state} />)}
      <Button
        data-testid={locale === "ar" ? "multirun-branch-selector-arabic-ready" : "multirun-branch-selector-arabic"}
        size="xs"
        variant="ghost"
        onClick={async () => {
          const { dict } = await import("@/lib/i18n/messages/ar");
          useI18nStore.setState({ locale: "ar", dictionary: dict });
        }}
      >
        {t("common.language.arabic")}
      </Button>
    </div>
  );
}

export function BranchSelectorFixture() {
  const [ready, setReady] = React.useState(false);
  React.useLayoutEffect(() => {
    const previous = useGitStore.getState().directories;
    const { locale, dictionary } = useI18nStore.getState();
    const directories = new Map(previous);
    for (const state of multirunBranchSelectorStates) {
      if (state.directory && state.git) directories.set(state.directory, directoryState(state.git));
    }
    useGitStore.setState({ directories });
    const restoreFetch = installGitResponses();
    setReady(true);
    return () => {
      restoreFetch();
      useGitStore.setState({ directories: previous });
      useI18nStore.setState({ locale, dictionary });
    };
  }, []);
  return (
    <I18nProvider>
      <RuntimeAPIContext.Provider value={runtimeApis}>
        {ready && <FixtureContent />}
      </RuntimeAPIContext.Provider>
    </I18nProvider>
  );
}
