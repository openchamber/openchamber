import { host, signal, View } from "nsh";

import { Button } from "../../src/ui/button";
import { createTextDiffDataFromPatch } from "../../src/ui/diff-data";
import { MultiFileDiffEntry } from "../../src/ui/multi-file-diff-entry";
import { multiFileConflictState, multiFileDiffEntryStates, multiFileFull, multiFilePatch, multiFileReady, renamePatch } from "../../src/ui/multi-file-diff-entry.states";
import { probe } from "../probe";

const nestedGit = {
  getGitStatus: async () => ({ current: "main", tracking: null, files: [], ahead: 0, behind: 0, isClean: true }),
  getGitFileDiff: async () => ({ original: "", modified: "", path: "" }),
  getGitDiff: async () => ({ diff: "" }),
};

function DiffState({ state }: { state: (typeof multiFileDiffEntryStates)[number] }) {
  const { id, file, width, direction, options } = state;
  const expanded = signal(options.expanded !== false);
  const selected = signal(options.selected ?? false);
  const reviewed = signal(options.actions === "reviewed");
  const layout = signal<"inline" | "side-by-side">(options.sideBySide ? "side-by-side" : "inline");
  return (
    <View testID={`${id}-frame`} style={{ width, direction }} class="flex-col">
      <MultiFileDiffEntry
        testID={id}
        directory="/repo"
        file={file}
        layout={layout()}
        wrapLines={Boolean(options.sideBySide)}
        hideWhitespace={options.sideBySide}
        isSelected={selected()}
        isExpanded={expanded()}
        isMounted={options.mounted !== false}
        staged={options.staged}
        nestedRepository={{ git: nestedGit }}
        singleFile={options.actions === "single"}
        showOpenInEditorAction={Boolean(options.actions)}
        isOpeningInEditor={options.actions === "opening"}
        hasTouchOnlyPointer={options.actions === "touch"}
        isReviewed={reviewed()}
        hunkActionsEnabled={options.hunk}
        fullContext={options.fullContext}
        comparisonDiff={options.comparison}
        initialDiffData={options.initial}
        findReveal={options.reveal ? { key: file.path, nonce: 1 } : undefined}
        trailingAction={options.actions === "single" ? <Button label="Next" size="xs" /> : undefined}
        loadFullComparisonDiff={options.fullContext ? async (path) => {
          probe(`${id}:full:${path}`)();
          return multiFileFull;
        } : undefined}
        readLocalDiff={async (request) => {
          const { file: requestedFile, contextMode } = request;
          probe(`${id}:read:${requestedFile.path}:${contextMode}:${request.staged}`)();
          probe(`${id}:hunk-eligible:${request.hunkEligible}`)();
          if (options.load === "pending") return new Promise(() => undefined);
          if (options.failure) return { failure: options.failure };
          const data = options.load === "rename" ? createTextDiffDataFromPatch(file.path, renamePatch, contextMode) : { ...multiFileReady, contextMode };
          return {
            data,
            hunks: options.hunk ? {
              anchors: [{ index: 0, side: "additions", lineNumber: 1, span: { additions: [1, 1], deletions: [1, 1] } }],
              patchAt: (index: number) => index === 0 ? multiFilePatch : null,
            } : undefined,
          };
        }}
        onExpandedChange={(path, next) => {
          expanded.set(next);
          probe(`${id}:expanded:${path}:${next}`)();
        }}
        onSelect={(path) => {
          selected.set(true);
          probe(`${id}:selected:${path}`)();
        }}
        onOpenInEditor={(path, diff) => probe(`${id}:editor:${path}:${diff?.contextMode ?? "none"}`)()}
        onToggleReviewed={options.actions ? (path, diff) => {
          reviewed.set(!reviewed());
          probe(`${id}:review:${path}:${diff?.contextMode ?? "none"}`)();
        } : undefined}
        onLayoutChange={(path, next) => {
          layout.set(next);
          probe(`${id}:layout:${path}:${next}`)();
        }}
        onRetryComparisonDiff={probe(`${id}:retry`)}
        onFullContextChange={(path, full) => probe(`${id}:find:${path}:${full}`)()}
        applyHunk={async ({ directory, path, action, patch }) => {
          probe(`${id}:hunk:${directory}:${path}:${action}:${JSON.stringify(patch)}`)();
        }}
        registerSectionRef={() => undefined}
      />
    </View>
  );
}

export function MultiFileDiffEntryFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {multiFileDiffEntryStates.map((state) => <DiffState state={state} />)}
      {host.params.conflict === "1" ? <DiffState state={multiFileConflictState} /> : null}
    </View>
  );
}
