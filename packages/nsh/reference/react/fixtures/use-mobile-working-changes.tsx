import * as React from "react";

import { useMobileWorkingChanges } from "@/apps/useMobileWorkingChanges";
import { registerRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import type { RuntimeAPIs } from "@/lib/api/types";
import { Toaster } from "@/components/ui/sonner";
import { I18nProvider } from "@/lib/i18n";
import { useI18nStore } from "@/lib/i18n/store";

import {
  USE_MOBILE_WORKING_CHANGES_UK,
  useMobileWorkingChangesStates,
  type UseMobileWorkingChangesFixtureState,
} from "../../../src/ui/use-mobile-working-changes.states";

const noop = () => undefined;
const complete = () => Promise.resolve();
const git = {
  stageGitFile: complete,
  stageGitFiles: complete,
  unstageGitFile: complete,
  unstageGitFiles: complete,
  revertGitFile: complete,
  getGitStatus: () => Promise.resolve({ current: "main", tracking: null, ahead: 0, behind: 0, files: [], isClean: true }),
  getGitBranches: () => Promise.resolve({ current: "main", all: [], branches: {} }),
};
// SAFETY: the hook reads only the mocked git operations from this runtime.
const runtimeApis = { git } as RuntimeAPIs;
const unit = new URLSearchParams(location.search).get("unit");

function tag(root: HTMLElement) {
  for (const state of useMobileWorkingChangesStates) {
    const scope = root.querySelector(`[data-testid="${state.id}"]`);
    if (!scope) continue;
    scope.querySelector("[data-clean-repositories]")?.setAttribute("data-testid", `${state.id}-end-clean`);
    scope.querySelector("[data-clean-repositories] > button")?.setAttribute("data-testid", `${state.id}-end-clean-toggle`);
    scope.querySelector("[data-repository-search-failed] button")?.setAttribute("data-testid", `${state.id}-end-retry-discovery`);
    for (const row of scope.querySelectorAll("[data-repository-row]")) {
      const name = row.getAttribute("data-repository-row")?.split("/").pop() ?? "";
      if (row.closest("[data-clean-repositories]")) row.setAttribute("data-testid", `${state.id}-end-${name}`);
      else if (row.matches("button")) row.setAttribute("data-testid", `${state.id}-repository-${name}`);
      else row.querySelector("button")?.setAttribute("data-testid", `${state.id}-end-${name}-retry`);
    }
  }
}

function Tagger() {
  React.useLayoutEffect(() => {
    const root = document.getElementById("fixture");
    if (!root) return;
    const run = () => {
      observer.disconnect();
      tag(root);
      observer.observe(root, { childList: true, subtree: true });
    };
    const observer = new MutationObserver(run);
    run();
    return () => observer.disconnect();
  }, []);
  return null;
}

function Changes({ state }: { state: UseMobileWorkingChangesFixtureState }) {
  const value = useMobileWorkingChanges({
    repository: { ...state.repository, refresh: noop, retryDiscovery: noop },
    rootDirectory: state.rootDirectory,
    activeDirectory: state.activeDirectory,
    activeStatus: state.activeStatus,
    onOpenDiff: noop,
    onActivate: noop,
  });
  const rows = value.rowsFor(value.groups, null);
  const unstaged = value.groups.filter((group) => group.repository === state.activeDirectory && group.section === "unstaged").flatMap((group) => group.entries.map((entry) => entry.path));
  const summary = `${value.lists ? "lists" : "single"} · ${value.headerName ?? "-"} · ${value.revertIn === undefined ? "-" : value.revertIn?.label ?? "none"} · ${value.isRevertingAll ? "reverting" : "idle"} · ${value.describeResult(`${state.rootDirectory}/api`, "Done")}`;
  return (
    <div data-testid={state.id} className="flex flex-col gap-1">
      <p data-testid={`${state.id}-summary`} aria-label={summary} className="typography-micro text-muted-foreground">
        {summary}
      </p>
      {unstaged.length > 0 ? <button type="button" onClick={() => void value.revertAll(unstaged)} data-testid={`${state.id}-revert-all`} aria-label={`Revert all ${unstaged.length}`} className="flex h-6 items-center typography-micro">
        {`revert all ${unstaged.length}`}
      </button> : null}
      {value.groups.map((group, groupIndex) => (
        <div key={group.id} data-testid={`${state.id}-group-${groupIndex}`} className="flex flex-col gap-0.5">
          {(rows?.before.get(group.id) ?? []).map((row) => <div key={row.key} data-testid={`${state.id}-${row.key}`}>{row.node}</div>)}
          <p className="typography-micro font-medium">{`${group.title} ${group.repositoryName ?? ""}`}</p>
          {group.entries.map((entry, entryIndex) => (
            <div key={entry.path} data-testid={`${state.id}-file-${groupIndex}-${entryIndex}`} className="flex h-6 items-center gap-2">
              <span className="flex-1 typography-micro">{entry.path}</span>
              <button type="button" data-testid={`${state.id}-file-${groupIndex}-${entryIndex}-action`} aria-label={group.getActionLabel(entry.path)} onClick={() => group.onActionFile(entry.path)} className="typography-micro">{group.actionSymbol}</button>
              <button type="button" data-testid={`${state.id}-file-${groupIndex}-${entryIndex}-view`} aria-label={`view ${entry.path}`} onClick={() => group.onViewDiff(entry.path)} className="typography-micro">diff</button>
              {group.showRevertActions ? <button type="button" onClick={() => group.onRevertFile(entry.path)} data-testid={`${state.id}-file-${groupIndex}-${entryIndex}-revert`} aria-label={`revert ${entry.path}`} className="typography-micro">
                {group.reverting?.paths.has(entry.path) ? "…" : "revert"}
              </button> : null}
            </div>
          ))}
        </div>
      ))}
      {rows ? rows.after.map((row) => <div key={row.key} data-testid={`${state.id}-${row.key}`}>{row.node}</div>) : null}
    </div>
  );
}

export function UseMobileWorkingChangesFixture() {
  React.useLayoutEffect(() => {
    registerRuntimeAPIs(runtimeApis);
    return () => registerRuntimeAPIs(null);
  }, []);
  const [ready, setReady] = React.useState(unit !== USE_MOBILE_WORKING_CHANGES_UK);
  React.useLayoutEffect(() => {
    if (unit !== USE_MOBILE_WORKING_CHANGES_UK) return;
    void Promise.resolve(useI18nStore.getState().setLocale("uk")).then(() => setReady(true));
  }, []);
  if (!ready) return null;
  return (
    <I18nProvider>
      <RuntimeAPIContext.Provider value={runtimeApis}>
        <Tagger />
        <Toaster />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 16, padding: 16 }}>
          {useMobileWorkingChangesStates.map((state) => (
            <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
              <Changes state={state} />
            </div>
          ))}
        </div>
      </RuntimeAPIContext.Provider>
    </I18nProvider>
  );
}
