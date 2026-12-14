import { host, signal, View } from "nsh";
import type { useDiffViewComparisons } from "@/components/views/diffView/useDiffViewComparisons";
import type { ComparisonDiffResult } from "@/components/views/diffView/types";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { showLocale } from "../../src/lib/i18n";
import { UnifiedReviewScopeView } from "../../src/ui/unified-review-scope-view";
import {
  commit, comparisonFiles, context, directory, filePatch, files, modified, original, paths, pull, reviewScopeError, reviewScopeState, source, status,
} from "../../src/ui/unified-review-scope-view.states";
import { probe } from "../probe";

const noop = () => undefined;
const resolve = () => Promise.resolve();
const patch = (path: string) => Promise.resolve({ diff: filePatch(path) });
const versions = () => Promise.resolve({ original, modified });

export function UnifiedReviewScopeViewFixture() {
  const state = reviewScopeState(String(host.params.state ?? ""));
  const ready = signal(!state.locale);
  const selectedPull = signal(false);
  const reviewed = signal<ReadonlySet<string>>(new Set(state.reviewed ? paths : []));
  const result = signal(state.result);
  const retry = () => {
    probe(`retry:${state.scope}`)();
    result.set("files");
  };
  const diffData = new Map(paths.map((path) => [path, { original, modified, patch: filePatch(path), contextMode: "full" as const }]));
  const diffEntries = new Map<string, ComparisonDiffResult>(paths.map((path) => [path, { status: "ready", data: { original, modified, patch: filePatch(path) } }]));
  if (state.locale) void showLocale(state.locale).then(() => ready.set(true));
  useSessionUIStore.setState({ currentSessionId: state.session ? "review-session" : null });

  const comparisons = (): Partial<ReturnType<typeof useDiffViewComparisons>> => {
    const resolved = result();
    const availableFiles = resolved === "files" ? comparisonFiles : resolved === "empty" ? [] : null;
    const isPr = state.scope === "pr";
    const isBranch = state.scope === "branch";
    const isCommit = state.scope === "commit";
    const selectedPr = selectedPull() ? source : null;
    const hasBase = isBranch && resolved !== "missing-base" && resolved !== "resolving-base";
    return {
      turnDiffLoaded: resolved === "empty" || resolved === "files",
      turnDiffError: resolved === "error" ? reviewScopeError : null,
      retryTurnDiff: retry,
      turnFileCount: resolved === "files" ? files.length : resolved === "empty" ? 0 : null,
      lastTurnDiffData: diffData,
      stagedFileCount: 0,
      currentBranch: status.current,
      qualifiedBranchBase: hasBase ? "refs/heads/main" : null,
      isBranchBaseResolved: resolved !== "resolving-base",
      showBranchOption: hasBase,
      branchFileCount: isBranch ? availableFiles?.length ?? null : null,
      branchFiles: isBranch ? availableFiles : null,
      branchFilesError: isBranch && resolved === "error" ? reviewScopeError : null,
      commitFiles: isCommit ? availableFiles : null,
      commitFilesError: isCommit && resolved === "error" ? reviewScopeError : null,
      commitComparison: {
        commits: isCommit ? [commit] : [], selectedCommit: isCommit ? commit : null, error: null,
        loading: false, hasMore: isCommit, refresh: resolve, select: noop,
      },
      selectedCommitHash: isCommit ? commit.hash : null,
      chooseCommit: (entry) => probe(`commit:${entry.hash}`)(),
      selectedPr,
      prComparison: {
        enabled: isPr, readContext: isPr ? context : null, provider: isPr ? "github" : null, selectedSource: selectedPr,
        prs: isPr ? [pull] : [], visiblePrs: isPr ? [pull] : [], diffUnavailable: resolved === "unavailable",
        query: "", setQuery: noop, filter: { status: "open", people: "any", repository: "", author: "", labels: [] }, setFilter: noop,
        stateQualifier: null, peopleQualifier: null, loading: false, loadingMore: false, hasMore: false, incompleteProjectIds: [],
        error: null, refresh: resolve, revalidate: resolve, loadMore: resolve,
        select: (entry) => { probe(`pr:${entry.number}`)(); selectedPull.set(true); },
      },
      pullRequestContext: isPr ? context : null,
      comparison: {
        key: state.id, revision: 1, files: availableFiles, loading: resolved === "loading", error: resolved === "error" ? reviewScopeError : null,
        refresh: async () => retry(), fetchDiff: patch, fetchFullFile: versions, fetchVersions: versions,
      },
      changedFiles: resolved === "files" ? files : [],
      comparisonDiffData: diffEntries,
    };
  };
  return (
    <View testID="fixture" class="self-start bg-background text-foreground" style={{ width: state.width ?? 640, height: 580, direction: state.rtl ? "rtl" : "ltr" }}>
      {ready() ? (
        <UnifiedReviewScopeView
          testID="review-scope" visible isWide={state.wide ?? false} rootDirectory={directory} effectiveDirectory={directory}
          repositoryName={state.rtl ? "المستودع" : "project"} repositoryOptions={state.nested ? [directory, `${directory}/nested`] : undefined}
          onSelectRepository={(path) => probe(`repository:${path}`)()} activeDiffScope={state.scope}
          onScopeChange={(next) => probe(`scope:${next}`)()} totalWorkingFileCount={0}
          onCopyCommitHash={(hash) => probe(`copy:${hash}`)()} onCommitConflict={noop} onCommitActionSuccess={noop}
          rootIsGitRepo nestedRepos={undefined} comparisons={comparisons()}
          onStartReview={probe("start-review")} reviewSubmitting={state.reviewSubmitting} onOpenWalkthrough={probe("walkthrough")}
          reviewedPaths={reviewed()} unreviewedOnly={state.reviewed}
          onToggleReviewed={(path) => {
            probe(`reviewed:${path}`)();
            reviewed.update((before) => {
              const next = new Set(before);
              if (!next.delete(path)) next.add(path);
              return next;
            });
          }}
          onFetchPathsChange={(items) => {
            if (items.size) probe(`expanded:${Array.from(items).join(",")}`)();
          }}
        />
      ) : null}
    </View>
  );
}
