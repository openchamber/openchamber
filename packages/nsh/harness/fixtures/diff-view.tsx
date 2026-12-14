import { host, platform, signal, View } from "nsh";
import type { GitLogEntry } from "@/lib/api/types";

import { setLocale, t } from "../../src/lib/i18n";
import { DiffView, type DiffViewContentState } from "../../src/ui/diff-view";
import { DIFF_BASE, DIFF_DIRECTORY, DIFF_ERROR, DIFF_PR, diffFixtureFiles, diffViewCase, diffViewStates } from "../../src/ui/diff-view.states";
import { probe } from "../probe";
import { DEFAULT_PULL_REQUEST_FILTER } from "../../src/ui/pull-request-filter-button";

function contentFor(state: ReturnType<typeof diffViewCase>): DiffViewContentState {
  const retry = probe(`retry:${state.id}`);
  const kind = state.content ?? "ready";
  switch (kind) {
    case "git-unreadable": return { kind, message: DIFF_ERROR, directory: DIFF_DIRECTORY };
    case "pr-unavailable": return { kind, unavailable: { provider: "github", descriptor: { label: "GitHub", terminology: { changeRequest: "pullRequest" } } } };
    case "pr-picker": return { kind, label: t("pullRequestComparison.pickAbove") };
    case "pr-loading": return { kind: "pr-picker", waiting: true, label: t("session.githubPrPicker.loading.pullRequests") };
    case "pr-error": return { kind: "pr-picker", label: DIFF_ERROR, retry };
    case "branch-error":
    case "comparison-error":
    case "turn-error": return { kind, message: DIFF_ERROR, retry };
    default: return { kind };
  }
}

function fixture(caseId: string) {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const state = diffViewCase(caseId);
  if (state.rtl) void setLocale("ar");
  const files = state.noFiles ? [] : diffFixtureFiles;
  const reviewing = signal(false);
  const reviewed = signal(new Set(state.reviewed ? files.map(({ path }) => path) : []));
  const query = signal("");
  const selectedPr = signal(state.content === "pr-unavailable" || state.content === "loading-diff" || !state.content
    ? { kind: "pr" as const, number: DIFF_PR.number, sourceRepo: { owner: "team", repo: "project" } }
    : null);
  const loadingPr = state.content === "pr-loading";
  const prError = state.content === "pr-error";
  const commit: GitLogEntry = {
    hash: "abcdef1234567", date: "2026-11-16T12:00:00Z", message: "Fix login", refs: "", body: "",
    author_name: "Fixture", author_email: "fixture@example.test", filesChanged: 0, insertions: 0, deletions: 0, parents: [],
  };
  return (
    <View testID="fixture" class="self-start" style={{ width: state.narrow ? 350 : 1060, height: 520, direction: state.rtl ? "rtl" : "ltr" }}>
      <DiffView
        testID={state.id}
        directory={state.foreign ? DIFF_DIRECTORY : undefined}
        effectiveDirectory={state.directory === undefined ? DIFF_DIRECTORY : state.directory}
        diffScope={state.scope ?? "all"}
        onDiffScopeChange={(scope) => probe(`scope:${scope}`)()}
        changedFiles={files}
        contentState={contentFor(state)}
        branchComparison={state.scope === "branch" ? {
          branches: state.content === "no-base" ? ["feature"] : ["main", "feature"],
          currentBranch: "feature",
          base: state.content === "no-base" || state.content === "resolving-base" ? null : DIFF_BASE,
          automatic: true,
          onSelect: (base: string) => probe(`branch:${base}`)(),
          onSelectAutomatic: probe("branch:automatic"),
        } : null}
        commitComparison={state.scope === "commit" ? {
          commits: state.content === "commit-empty" ? [] : [commit],
          selectedHash: state.content === "commit-empty" ? null : commit.hash,
          loading: false, error: null, onSelect: probe("commit:selected"), onRefresh: probe("commit:refresh"),
        } : null}
        pullRequestComparison={state.scope === "pr" ? {
          comparison: {
            enabled: true,
            readContext: null,
            provider: "github",
            diffUnavailable: false,
            get selectedSource() { return selectedPr(); },
            prs: prError ? [] : [DIFF_PR],
            get visiblePrs() { return !prError && DIFF_PR.title.toLowerCase().includes(query().toLowerCase()) ? [DIFF_PR] : []; },
            get query() { return query(); },
            setQuery: (next) => query.update((previous) => (next instanceof Function ? next(previous) : next)),
            filter: DEFAULT_PULL_REQUEST_FILTER,
            setFilter: () => query.set(""),
            stateQualifier: null,
            peopleQualifier: null,
            loading: loadingPr,
            loadingMore: false,
            hasMore: false,
            incompleteProjectIds: [],
            error: prError ? DIFF_ERROR : null,
            refresh: async () => probe(`refresh:${state.id}`)(),
            revalidate: async () => {},
            loadMore: async () => {},
            select: () => selectedPr.set({ kind: "pr", number: DIFF_PR.number, sourceRepo: { owner: "team", repo: "project" } }),
          },
        } : null}
        prRefresh={state.scope === "pr" && selectedPr() ? {
          loading: state.content === "loading-diff",
          refresh: probe(`refresh:${state.id}`),
        } : undefined}
        qualifiedBranchBase={state.scope === "branch" ? DIFF_BASE : null}
        wide={!state.narrow}
        isMobile={state.narrow}
        isMobileLayout={state.narrow}
        treeMode={state.tree}
        stackedDefaultCollapsedAll
        reviewedPaths={reviewed()}
        treeProps={{ expandedRows: [
          { kind: "directory", key: "dir:src", path: "src", label: "src", depth: 0, fileCount: files.length, expanded: true },
          ...files.map((file) => ({ kind: "file" as const, key: `file:${file.path}`, name: file.path.split("/").at(-1) ?? file.path, depth: 1, file })),
        ] }}
        onToggleReviewed={(path: string) => {
          const next = new Set(reviewed());
          if (next.has(path)) next.delete(path);
          else next.add(path);
          reviewed.set(next);
          probe(`reviewed:${path}:${next.has(path)}`)();
        }}
        onSelectFile={(path) => probe(`select:${path}`)()}
        onExpand={(path, expand) => probe(`expand:${path}:${expand}`)()}
        onExpandAll={(expand) => probe(`expand-all:${expand}`)()}
        showWalkthroughButton={!state.narrow && files.length > 0}
        openWalkthrough={probe("walkthrough")}
        showReviewAction={host.params.review === "true"}
        reviewFlow={{
          submitting: reviewing(),
          onConfirm: () => { reviewing.set(true); },
        }}
        entryProps={() => ({
          readLocalDiff: async () => ({ data: { original: "old line", modified: "new line" } }),
          staged: false,
        })}
      />
    </View>
  );
}

export function DiffViewFixture() {
  return fixture(String(host.params.case ?? ""));
}

export const diffViewVariants = diffViewStates.slice(1).map(({ id }) => (
  [`diff-view-${id}`, () => fixture(id)] as const
));
