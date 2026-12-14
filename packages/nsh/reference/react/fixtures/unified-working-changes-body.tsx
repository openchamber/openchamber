import { useEffect, useState } from "react";
import { OpenCode } from "@opencode/client";

import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import { toWorkingFileEntry } from "@/components/views/diffView/diffData";
import { UnifiedWorkingChangesBody } from "@/components/views/git/UnifiedWorkingChangesBody";
import type { WorkingFocusRequest } from "@/components/views/git/useUnifiedGitPanel";
import { buildWorkingChangeGroups } from "@/components/views/git/workingChangeGroups";
import { workingEntryKey } from "@/components/views/git/workingEntry";
import type { WorkingEntry } from "@/components/views/git/workingEntry";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { useI18n, useI18nStore } from "@/lib/i18n";
import type { ProjectRepository } from "@/lib/projectRepositories";
import { buildDiffFileFingerprint, reviewedFilesScopeKey } from "@/lib/reviewedFiles";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { useGitStore } from "@/stores/useGitStore";
import { useReviewedFilesStore } from "@/stores/useReviewedFilesStore";
import { SyncProvider } from "@/sync/sync-context";

import { createWebAPIs } from "../../../../web/src/api/index";
import { firstPath, focusOnNested, nestedPath, nestedRoot, workingBodyState, workingRepositories, workingRoot } from "../../../src/ui/unified-working-changes-body.states";
import type { WorkingBodyState } from "../../../src/ui/unified-working-changes-body.states";
import { LogoProviders } from "./openchamber-logo";
import { PortalsInFixture } from "./portals";
import { Tagger } from "./tag";

const noop = () => undefined;
const sdk = OpenCode.make({ baseUrl: "http://working.test", fetch: async () => new Response(null, { status: 503 }) });

function markReviewed(repo: ProjectRepository, includes: (path: string) => boolean) {
  const scope = reviewedFilesScopeKey(getRuntimeKey(), repo.directory, { kind: "working-tree", scope: "working" });
  for (const file of repo.files) {
    if (includes(file.path)) {
      useReviewedFilesStore.getState().markReviewed(scope, file.path, buildDiffFileFingerprint(toWorkingFileEntry(file, "working", repo.diffStats)));
    }
  }
}

function tag(root: HTMLElement) {
  const frame = root.querySelector('[data-testid="fixture"]');
  const body = frame?.querySelector("[data-find-surface]") ?? frame?.querySelector('[data-testid="empty-slot"]')?.parentElement;
  body?.setAttribute("data-testid", "changes-body");
  const rows = frame?.querySelectorAll("[data-repository-row]") ?? [];
  for (const [index, row] of Array.from(rows).entries()) {
    row.setAttribute("data-testid", `changes-body-repo-${index}`);
    row.querySelector('button[aria-label^="Hide files"],button[aria-label^="Show files"]')?.setAttribute("data-testid", `changes-body-repo-${index}-toggle`);
    row.querySelector('button[aria-label^="Stage all"]')?.setAttribute("data-testid", `changes-body-repo-${index}-stage-all`);
  }
  for (const row of frame?.querySelectorAll("[data-review-file-path]") ?? []) {
    const path = row.getAttribute("data-review-file-path");
    const directory = row.getAttribute("data-review-file-directory");
    if (!path || !directory) continue;
    const section = row.hasAttribute("data-review-file-staged") ? "staged" : "unstaged";
    const key = workingEntryKey({ repository: directory, section, path });
    row.setAttribute("data-testid", `changes-body-${key}`);
    row.querySelector('[role="button"][aria-expanded]')?.setAttribute("data-testid", `changes-body-${key}-header`);
    row.querySelector('button[aria-label^="Stage "],button[aria-label^="Unstage "]')?.setAttribute("data-testid", `changes-body-${key}-stage`);
  }
  for (const el of root.querySelectorAll("button")) {
    if (el.textContent?.trim().startsWith("Revert all")) el.setAttribute("data-testid", "changes-body-revert-all");
  }
}

function Body({ state }: { state: WorkingBodyState }) {
  const { t } = useI18n();
  const [active, setActive] = useState(workingRoot);
  const [refreshed, setRefreshed] = useState(false);
  const [expanded, setExpanded] = useState(new Set<string>());
  const [selected, setSelected] = useState<WorkingEntry | null>(null);
  const [focusRequest, setFocusRequest] = useState<WorkingFocusRequest | null>(null);
  const [unreviewedOnly, filter] = useState(Boolean(state.reviewed || state.interactive === "focus"));
  const repos = workingRepositories(state, refreshed);
  const openRequested = () => {
    const nested = repos.find((repo) => repo.directory === nestedRoot);
    if (nested) markReviewed(nested, () => true);
    setFocusRequest(focusOnNested);
  };
  const groups = repos.flatMap((repo) => buildWorkingChangeGroups({
    repository: repo.directory, repositoryName: state.listed ? repo.label : undefined,
    unstaged: repo.files, staged: state.staged && repo.isRoot ? [{ path: "docs/staged.md", index: "M", working_dir: " " }] : [],
    reverting: { paths: new Set(state.reverting ? [firstPath] : []), everything: state.reverting ?? false },
    diffStats: repo.diffStats, t, onMove: noop, onRevertFile: noop, onViewDiff: noop,
  }));
  return (
    <div data-testid="fixture" dir={state.locale ? "rtl" : "ltr"} className="flex flex-col bg-background text-foreground" style={{ width: state.width ?? 540, height: 540 }}>
      {state.interactive === "refresh" ? <Button data-testid="refresh-fixture" onClick={() => setRefreshed(true)}>Refresh line counts</Button> : null}
      {state.interactive === "focus" ? <Button data-testid="focus-fixture" onClick={openRequested}>Open requested file</Button> : null}
      <UnifiedWorkingChangesBody
        scopeDirectory={workingRoot} projectRoot={workingRoot} visible isWide={state.wide ?? false}
        groups={groups} activeRepository={active} diffStatsOf={(path) => repos.find((repo) => repo.directory === path)?.diffStats}
        repositories={state.listed ? {
          shown: repos, clean: [], unread: [], incomplete: false, discoveryFailed: false,
          directories: repos.map((repo) => repo.directory), active: repos.find((repo) => repo.directory === active) ?? null,
          onActivate: setActive, onAction: noop, onRetry: noop, onRetryDiscovery: noop,
        } : null}
        hasPendingIndexMutation={state.pending ?? false} onRevertAll={noop} onRevertDirectory={noop}
        getLayoutForFile={() => "inline"} diffWrapLines={false} diffHideWhitespace={false} contentRevisionOf={() => 0}
        focusRequest={focusRequest} onFocusRequestExpired={noop} onWantRepository={noop}
        expandedKeys={expanded} onToggleExpandedKey={(key, show) => setExpanded((before) => {
          const next = new Set(before);
          if (show) next.add(key);
          else next.delete(key);
          return next;
        })}
        selectedEntry={selected} onSelectEntry={setSelected} onRevealEntry={noop}
        openingEditor={state.opening ? { repository: workingRoot, path: firstPath } : null} onOpenInEditor={noop}
        commitSlot={state.reviewed ? null : <span data-testid="commit-slot">Commit changes</span>}
        emptySlot={<span data-testid="empty-slot">No working changes</span>}
        unreviewedOnly={unreviewedOnly} onChangeUnreviewedOnly={filter}
      />
    </div>
  );
}

export function UnifiedWorkingChangesBodyFixture() {
  const state = workingBodyState(new URLSearchParams(location.search).get("state") ?? location.hash.slice(1));
  const [ready, setReady] = useState(false);
  const [apis] = useState(createWebAPIs);
  useEffect(() => {
    const previous = window.fetch;
    window.fetch = (async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input), location.href);
      if (url.pathname === "/api/git/diff") {
        const path = url.searchParams.get("path") ?? firstPath;
        return Response.json({ original: "before", modified: path, diff: `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n@@ -1 +1 @@\n-before\n+${path}\n` });
      }
      if (url.pathname.startsWith("/api/")) return new Response(null, { status: 503 });
      return previous.call(window, input, init);
    }) satisfies typeof window.fetch;
    if (state.reviewed) {
      for (const repo of workingRepositories(state, false)) markReviewed(repo, (path) => state.reviewed === "all" || (path !== firstPath && path !== nestedPath));
    }
    if (state.lineCountsPending) {
      useGitStore.getState().setActiveDirectory(workingRoot);
      useGitStore.setState((before) => {
        const current = before.directories.get(workingRoot);
        if (!current) return {};
        return { directories: new Map(before.directories).set(workingRoot, { ...current, linesOwed: true }) };
      });
    }
    void (state.locale ? useI18nStore.getState().setLocale(state.locale) : Promise.resolve()).then(() => setReady(true));
    return () => { window.fetch = previous; };
  }, [state]);
  return (
    <LogoProviders>
      <RuntimeAPIContext.Provider value={apis}>
        <SyncProvider sdk={sdk} directory={workingRoot}>
          <TooltipProvider>
            <PortalsInFixture />
            <Tagger apply={tag} />
            {ready ? <Body state={state} /> : null}
          </TooltipProvider>
        </SyncProvider>
      </RuntimeAPIContext.Provider>
    </LogoProviders>
  );
}
