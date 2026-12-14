import { cleanup, keymap, signal, View } from "nsh";
import type { Signal, ViewRef } from "nsh";
import { Input } from "nsh/base";

import { DraftBranchPicker } from "../../src/ui/draft-branch-picker";
import {
  DRAFT_BRANCH_SHORTCUT,
  draftBranchPickerStates,
  draftBranchRoot,
  draftBranchSpaces,
  draftBranchWorktrees,
  longDraftBranchWorktrees,
} from "../../src/ui/draft-branch-picker.states";
import type { DraftBranchPickerState } from "../../src/ui/draft-branch-picker.states";
import { probe } from "../probe";

function Case(props: { state: DraftBranchPickerState; owner: Signal<string | null>; composer: () => ViewRef | undefined }) {
  const s = props.state;
  const on = (name: string) => probe(`${s.id}-${name}`);
  return (
    <DraftBranchPicker
      testID={s.id}
      open={props.owner() === s.id}
      onOpenChange={(next) => {
        if (next || props.owner() === s.id) props.owner.set(next ? s.id : null);
      }}
      getComposerInput={props.composer}
      selectedValue={s.selectedValue}
      selectedDirectory={s.selectedDirectory}
      selectedBranchLabel={s.selectedBranchLabel}
      selectedBranchIsKnown={s.selectedBranchIsKnown}
      selectedIsSpace={s.selectedIsSpace}
      selectedIsWorktree={s.selectedIsWorktree}
      hasUncommittedChanges={s.hasUncommittedChanges}
      labelFolded={s.labelFolded}
      labelClass=""
      shortcut={DRAFT_BRANCH_SHORTCUT}
      projectRootBranchOption={draftBranchRoot}
      worktreeBranchOptions={s.longList ? longDraftBranchWorktrees : draftBranchWorktrees}
      spaceBranchOptions={s.spaces ? draftBranchSpaces : []}
      remote={s.remote ? { ...s.remote, onCreateWorktree: (root: string, kind: "quick" | "custom") => on(`create:${kind}:${root}`)() } : null}
      onSelect={(value) => { on("select")(); on(`select:${value}`)(); }}
      onRefresh={on("refresh")}
      onCreateQuickWorktree={on("quick")}
      onCreateCustomWorktree={on("custom")}
      onCreateSpace={on("space")}
    />
  );
}

export function DraftBranchPickerFixture() {
  const owner = signal<string | null>("branch-picker-open");
  let composer: ViewRef | undefined;
  cleanup(keymap.bind("mod+b", () => owner.set("branch-picker-deep"), { when: "always" }));
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {draftBranchPickerStates.map((state) => (
        <View testID={`${state.id}-frame`} class="flex-row items-center" style={{ width: state.width, direction: state.direction }}>
          <Case state={state} owner={owner} composer={() => composer} />
        </View>
      ))}
      <Input ref={(node) => { composer = node; }} testID="branch-picker-composer" class="h-8 w-[200px]" onFocus={() => probe("branch-picker-composer-focus")()} />
    </View>
  );
}
