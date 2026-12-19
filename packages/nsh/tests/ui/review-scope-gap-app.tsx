import { cleanup, host, mount, signal, Text, View } from "nsh";

import type { ComparisonDiffResult, FileEntry } from "@/components/views/diffView/types";

import { createTextDiffDataFromPatch } from "../../src/ui/diff-data";
import { UnifiedReviewScopeView } from "../../src/ui/unified-review-scope-view";

// The Git panel's comparison of a branch whose owner hands over new objects on every read, and once more when a file shows its whole text,
// as Find's state does there. Row 9 and row 60 of 80 are changed: 5 lines are hidden above the first, 44 between them.
const PATH = "src/gap.txt";
const CHANGED = [9, 60];
const line = (row: number) => CHANGED.includes(row) ? [`-row${row}`, `+row${row}x`] : [` row${row}`];
const hunk = (from: number, to: number) => [
  `@@ -${from},${to - from + 1} +${from},${to - from + 1} @@`,
  ...Array.from({ length: to - from + 1 }, (_, index) => line(from + index)).flat(),
];
const patch = (hunks: string[][]) => [`diff --git a/${PATH} b/${PATH}`, `--- a/${PATH}`, `+++ b/${PATH}`, ...hunks.flat(), ""].join("\n");
const ready = (text: string, mode: "patch" | "full"): ComparisonDiffResult => ({ status: "ready", data: createTextDiffDataFromPatch(PATH, text, mode) });
const SHOWN = ready(patch([hunk(6, 12), hunk(57, 63)]), "patch");
const FULL = ready(patch([hunk(1, 80)]), "full");
const noop = () => {};

function App() {
  const revision = signal(0);
  const reads = signal(0);
  const held: (() => void)[] = [];
  const renew = () => { revision.update((value) => value + 1); };
  const comparisons = () => {
    revision();
    const files: FileEntry[] = [{ path: PATH, index: "", working_dir: "M", insertions: 2, deletions: 2, isNew: false }];
    return {
      currentBranch: "feature", qualifiedBranchBase: "refs/heads/main", isBranchBaseResolved: true, branchFiles: [{ path: PATH, status: "M" as const }],
      changedFiles: files, comparisonDiffData: new Map([[PATH, SHOWN]]),
      loadFullComparisonDiff: async () => {
        reads.update((value) => value + 1);
        await new Promise<void>((resolve) => { held.push(resolve); });
        return FULL;
      },
    };
  };
  const entryActions = () => {
    revision();
    return { onFullContextChange: renew, findReveal: null };
  };
  cleanup(host.on("status", renew));
  cleanup(host.on("settle", () => { for (const resolve of held.splice(0)) resolve(); }));
  return (
    <View class="flex-1">
      <Text>{`reads ${reads()}`}</Text>
      <UnifiedReviewScopeView testID="review" visible isWide={host.params.wide === true} rootDirectory="/work/app" effectiveDirectory="/work/app"
        repositoryOptions={undefined} onSelectRepository={undefined} activeDiffScope="branch" onScopeChange={noop} totalWorkingFileCount={0}
        onCopyCommitHash={noop} onCommitConflict={noop} onCommitActionSuccess={noop} rootIsGitRepo nestedRepos={undefined}
        comparisons={comparisons()} entryActions={entryActions} />
    </View>
  );
}

mount(App);
