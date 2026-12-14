import type { IntegrateConflict } from "@/lib/git/integrateWorktreeCommits";

import type { IntegrateCommitsSectionProps } from "./integrate-commits-section";

export const integrateFixtureLocale = "fr";

export type IntegrateCommitsSectionState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: Pick<IntegrateCommitsSectionProps, "repoRoot" | "sourceBranch" | "worktreeMetadata" | "localBranches" |
    "defaultTargetBranch" | "openConflicts" | "showHeader">;
  count: number;
  planStatus?: "pending" | "failed";
  previewMissing?: boolean;
  moving?: boolean;
  expanded?: boolean;
  menuOpen?: boolean;
};

const conflict: IntegrateConflict = {
  kind: "conflict",
  state: {
    repoRoot: "/fixture/integrate/conflict",
    tempWorktreePath: "/fixture/integrate/conflict-pick",
    revision: 1,
    sourceBranch: "work",
    targetBranch: "main",
    targetSha: "a1b2c3d",
    pickBase: "a1b2c3d",
    commits: ["b2c3d4e"],
    skippedCommits: [],
    remainingCommits: [],
    currentCommit: "b2c3d4e",
  },
  details: { statusPorcelain: "", unmergedFiles: [], diff: "", currentPatchMeta: "", currentPatch: "" },
};

function state(
  name: string,
  options: Partial<Omit<IntegrateCommitsSectionState, "id" | "props">> & { props?: Partial<IntegrateCommitsSectionState["props"]> } = {},
): IntegrateCommitsSectionState {
  const { props, ...rest } = options;
  const repoRoot = `/fixture/integrate/${name}`;
  const sourceBranch = props?.sourceBranch ?? "work";
  return {
    id: `integrate-commits-section-${name}`,
    width: 372,
    direction: "ltr",
    count: 1,
    ...rest,
    props: {
      repoRoot,
      sourceBranch,
      worktreeMetadata: { path: `${repoRoot}/work`, projectDirectory: repoRoot, branch: sourceBranch, label: sourceBranch },
      localBranches: ["main", "release", "work"],
      defaultTargetBranch: "main",
      openConflicts: [],
      ...props,
    },
  };
}

export const integrateCommitsSectionRows = [
  [
    state("ready", { count: 6 }),
    state("expanded", { count: 6, expanded: true }),
    state("capped", { count: 52 }),
  ],
  [
    state("conflict", { props: { openConflicts: [conflict] } }),
    state("preview-missing", { previewMissing: true }),
    state("narrow", {
      width: 260,
      props: { showHeader: false, defaultTargetBranch: "release/maintenance-with-an-unusually-long-branch-name" },
    }),
  ],
  [
    state("checking", { planStatus: "pending" }),
    state("moving", { moving: true }),
    state("no-commits", { count: 0 }),
  ],
  [
    state("failed", { width: 320, planStatus: "failed", menuOpen: true }),
    state("ineligible", { width: 320, count: 0, menuOpen: true, props: { defaultTargetBranch: "HEAD", localBranches: [] } }),
    state("rtl", { width: 328, direction: "rtl", props: { sourceBranch: "تحديث-المعاينة", showHeader: false } }),
    state("absent", { width: 168, props: { repoRoot: "", sourceBranch: "" } }),
  ],
] as const;

export const integrateCommitsSectionStates = integrateCommitsSectionRows.flat();

export const fixtureCommits = Array.from({ length: 52 }, (_, index) => {
  const short = (0xbcd3450 + index).toString(16);
  return {
    sha: `${short}000000000000000000000000000000000`,
    short,
    subject: [
      "",
      "Conserver le choix de la branche cible lorsque le panneau est ouvert dans une fenêtre étroite",
      "Mettre à jour la documentation",
      "Corriger le tri des branches",
      "Ajouter un test pour la sélection",
      "Mettre à jour la vérification",
    ][index % 6],
  };
});

export function fixtureSummaries(shas: string[]) {
  const bySha = new Map(fixtureCommits.map((commit) => [commit.sha, commit]));
  return shas.flatMap((sha) => {
    const commit = bySha.get(sha);
    return commit ? [commit] : [];
  });
}
