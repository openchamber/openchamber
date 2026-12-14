import { host, signal, View } from "nsh";

import { locale, showLocale, t } from "../../src/lib/i18n";
import { NewWorktreeBranchPicker } from "../../src/ui/new-worktree-branch-picker";
import type { NewWorktreeBranchPickerState } from "../../src/ui/new-worktree-branch-picker.states";
import { newWorktreeBranchPickerStates } from "../../src/ui/new-worktree-branch-picker.states";
import { probe } from "../probe";

function BranchPickerState({ state }: { state: NewWorktreeBranchPickerState }) {
  const value = signal(state.value);
  return (
    <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
      <NewWorktreeBranchPicker
        testID={state.id}
        value={value()}
        placeholder={t(state.placeholderKey)}
        title={t("session.newWorktree.selectSourceBranch")}
        localBranches={state.localBranches}
        remoteBranches={state.remoteBranches}
        remoteDefaults={state.remoteDefaults}
        isLoading={state.isLoading}
        isMobile={state.isMobile}
        disabled={state.disabled}
        onSelect={(branch) => {
          value.set(branch.value);
          probe(`${state.id}:select:${branch.value}:${branch.label}`)();
        }}
      />
    </View>
  );
}

export function NewWorktreeBranchPickerFixture() {
  const localized = host.params.state === "branch-rtl";
  if (localized) void showLocale("ar");
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {!localized || locale() === "ar" ? newWorktreeBranchPickerStates.map((state) => <BranchPickerState state={state} />) : null}
    </View>
  );
}
