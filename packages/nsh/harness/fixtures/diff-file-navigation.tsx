import { signal, Text, View } from "nsh";

import type { DiffData } from "@/components/views/diffView/types";

import { Button } from "../../src/ui/button";
import { FileList, FileTree } from "../../src/ui/diff-file-navigation";
import { diffFileB, diffFileNavigationStates, diffFiles, diffTreeRows } from "../../src/ui/diff-file-navigation.states";
import type { NavigationFixtureState } from "../../src/ui/diff-file-navigation.states";
import { probe } from "../probe";

function NavigationCase({ state }: { state: NavigationFixtureState }) {
  const selected = signal<string | null>(state.selected ?? null);
  const reviewed = signal<ReadonlySet<string>>(new Set([diffFileB]));
  const lastAction = signal("");
  const onSelectFile = (path: string) => {
    probe(`${state.id}:select:${path}`)();
    lastAction.set(`Opened ${path}`);
    selected.set(path);
  };
  const mark = (path: string, diff: DiffData | null) => {
    probe(`${state.id}:review:${path}:${diff === null ? "null" : "diff"}`)();
    const next = new Set(reviewed());
    if (!next.delete(path)) next.add(path);
    reviewed.set(next);
    lastAction.set(`${next.has(path) ? "Reviewed" : "Unreviewed"} ${path}`);
  };
  const changed = state.empty ? [] : diffFiles;
  return (
    <View testID={`${state.id}-frame`} style={{ width: state.width, height: 245, direction: state.rtl ? "rtl" : "ltr" }}>
      {state.kind === "list" ? (
        <FileList testID={state.id} changedFiles={changed} selectedFile={selected()} reviewedPaths={reviewed()} onSelectFile={onSelectFile} />
      ) : (
        <FileTree testID={state.id} changedFiles={changed} expandedRows={state.empty ? [] : diffTreeRows} selectedFile={selected()} reviewedPaths={reviewed()} onSelectFile={onSelectFile} onToggleReviewed={mark} />
      )}
      {lastAction() ? <Text testID={`${state.id}-action`}>{lastAction()}</Text> : null}
      {state.kind === "tree" && !state.empty ? <Button size="xs" variant="ghost" testID={`${state.id}-pick`} label="Select b.ts outside the tree" onPress={() => selected.set(diffFileB)} /> : null}
    </View>
  );
}

export function FileListFixture() {
  return (
    <View testID="fixture" class="w-[940px] self-start flex-row flex-wrap items-start gap-3 bg-background p-4">
      {diffFileNavigationStates.map((state) => <NavigationCase state={state} />)}
    </View>
  );
}
