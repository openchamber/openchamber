import type { IntegrateConflict } from "@/lib/git/integrateWorktreeCommits";

export const machineRoot = "/nodes/0123456789ab";
export const fixtureSessionId = "ses_integrate_fixture";

const conflict: IntegrateConflict = {
  kind: "conflict",
  state: {
    repoRoot: `${machineRoot}/home/dev/project`,
    tempWorktreePath: `${machineRoot}/home/dev/integrate`,
    revision: 1,
    sourceBranch: "feature",
    targetBranch: "main",
    targetSha: "0123456",
    pickBase: "1234567",
    commits: ["c41f9de2788"],
    skippedCommits: [],
    remainingCommits: ["c41f9de2788"],
    currentCommit: "c41f9de2788",
  },
  details: {
    unmergedFiles: ["src/index.ts"],
    statusPorcelain: "UU src/index.ts",
    currentPatchMeta: "",
    currentPatch: "",
    diff: "",
  },
};

type Frame = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  conflict: IntegrateConflict;
  acting?: boolean;
};

export const integrateConflictCardStates: readonly Frame[] = [
  { id: "integrate-conflict-card-base", width: 460, direction: "ltr", conflict },
  {
    id: "integrate-conflict-card-acting", width: 460, direction: "ltr", acting: true,
    conflict: {
      ...conflict,
      state: { ...conflict.state, repoRoot: "/workspace/busy", tempWorktreePath: "/workspace/busy-checkout" },
    },
  },
  {
    id: "integrate-conflict-card-no-files", width: 460, direction: "ltr",
    conflict: { ...conflict, details: { ...conflict.details, unmergedFiles: [] } },
  },
  {
    id: "integrate-conflict-card-finished", width: 460, direction: "ltr",
    conflict: { ...conflict, state: { ...conflict.state, finish: { outcome: "published", moved: 1 } } },
  },
  {
    id: "integrate-conflict-card-narrow", width: 244, direction: "ltr",
    conflict: {
      ...conflict,
      state: {
        ...conflict.state,
        repoRoot: "/workspace/narrow",
        tempWorktreePath: "/workspace/narrow-checkout",
        sourceBranch: "feature/restore-the-project-selection-after-a-checkout-moves",
      },
      details: { ...conflict.details, unmergedFiles: ["src/index.ts", "src/main.ts", "src/view.ts", "src/app.ts", "src/git.ts", "src/env.ts", "src/log.ts"] },
      message: "The temporary checkout still has conflicts. Resolve each listed file before continuing the integration.",
    },
  },
  {
    id: "integrate-conflict-card-rtl", width: 460, direction: "rtl",
    conflict: {
      ...conflict,
      state: { ...conflict.state, repoRoot: "/workspace/rtl", tempWorktreePath: "/workspace/rtl-checkout" },
      reason: "changed",
      message: "تقدّم هذا الدمج في نافذة أخرى. هذه حالته الحالية.",
    },
  },
];
