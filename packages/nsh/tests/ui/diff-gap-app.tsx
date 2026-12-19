import { cleanup, host, mount, signal, Text, View } from "nsh";

import type { DiffData, FileEntry } from "@/components/views/diffView/types";

import { createTextDiffDataFromPatch } from "../../src/ui/diff-data";
import type { MultiFileDiffEntryProps } from "../../src/ui/multi-file-diff-entry";
import { WorkingChangeRow } from "../../src/ui/working-change-row";
import type { WorkingRowActions } from "../../src/ui/working-change-row";

// A changed file of the Git panel whose owner gives it new objects on every status read, and once more for every diff read.
// Row 9 and row 60 of 80 are changed: 5 lines are hidden above the first, 44 between them.
const PATH = "src/gap.txt";
const CHANGED = [9, 60];
const line = (row: number) => CHANGED.includes(row) ? [`-row${row}`, `+row${row}x`] : [` row${row}`];
const hunk = (from: number, to: number) => [
  `@@ -${from},${to - from + 1} +${from},${to - from + 1} @@`,
  ...Array.from({ length: to - from + 1 }, (_, index) => line(from + index)).flat(),
];
const patch = (hunks: string[][]) => [`diff --git a/${PATH} b/${PATH}`, `--- a/${PATH}`, `+++ b/${PATH}`, ...hunks.flat(), ""].join("\n");
const PATCHES = { patch: patch([hunk(6, 12), hunk(57, 63)]), full: patch([hunk(1, 80)]) };
const noop = () => {};
const actions: WorkingRowActions = { setExpanded: noop, openInEditor: noop, toggleReviewed: noop, applyFileAction: noop, revertFile: noop, hunkAction: noop };
const entry = (): FileEntry => ({ path: PATH, index: " ", working_dir: "M", insertions: 2, deletions: 2, isNew: false });

function App() {
  const file = signal(entry());
  const reads = signal<string[]>([]);
  const held: (() => void)[] = [];
  const readLocalDiff: NonNullable<MultiFileDiffEntryProps["readLocalDiff"]> = async ({ contextMode }) => {
    reads.update((before) => [...before, contextMode]);
    file.set(entry());
    if (contextMode === "full") await new Promise<void>((resolve) => { held.push(resolve); });
    const data: DiffData = createTextDiffDataFromPatch(PATH, PATCHES[contextMode], contextMode);
    return { data };
  };
  cleanup(host.on("status", () => { file.set(entry()); }));
  cleanup(host.on("settle", () => { for (const resolve of held.splice(0)) resolve(); }));
  return (
    <View class="flex-1">
      <Text>{`reads ${reads().join(" ")}`}</Text>
      <WorkingChangeRow testID="row" groupId="working" staged={false} file={file()} directory="/work/app" visible layout="inline"
        wrapLines={false} hideWhitespace={false} isExpanded awaitsLineCounts={false} isOpeningInEditor={false} contentRevision={0}
        isReviewed={false} actionSymbol="+" actionLabel="Stage" showRevert={false} isReverting={false} initiallyNear actions={actions}
        readLocalDiff={readLocalDiff} />
    </View>
  );
}

mount(App);
