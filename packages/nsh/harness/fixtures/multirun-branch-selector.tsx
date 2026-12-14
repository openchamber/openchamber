import { signal, View } from "nsh";

import { locale, showLocale, t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { BranchSelector } from "../../src/ui/multirun-branch-selector";
import { branchOptionsOf, multirunBranchSelectorStates } from "../../src/ui/multirun-branch-selector.states";
import type { MultirunBranchSelectorFixtureState } from "../../src/ui/multirun-branch-selector.states";
import { probe } from "../probe";

function BranchSelectorFrame({ state }: { state: MultirunBranchSelectorFixtureState }) {
  const value = signal(state.props.value);
  const branchOptions = branchOptionsOf(state);
  const rootBranch = state.rootBranch === undefined ? undefined : Promise.resolve(state.rootBranch);
  return (
    <View testID={`${state.id}-frame`} style={{ width: state.width, direction: locale() === "ar" ? "rtl" : state.direction }}>
      <BranchSelector
        id={state.id}
        directory={state.directory}
        value={value()}
        disabled={state.props.disabled}
        class={state.props.class}
        branchOptions={branchOptions}
        rootBranch={rootBranch}
        onChange={(branch) => {
          probe(`${state.id}:onChange:${branch}`)();
          if (!state.defaultBranch) value.set(branch);
        }}
      />
    </View>
  );
}

export function BranchSelectorFixture() {
  return (
    <View testID="fixture" class="self-start w-[360px] min-h-[760px] items-start gap-3 bg-background p-4 text-foreground" style={{ direction: "ltr" }}>
      {multirunBranchSelectorStates.map((state) => <BranchSelectorFrame state={state} />)}
      <Button
        testID={locale() === "ar" ? "multirun-branch-selector-arabic-ready" : "multirun-branch-selector-arabic"}
        size="xs"
        variant="ghost"
        label={t("common.language.arabic")}
        onPress={() => void showLocale("ar")}
      />
    </View>
  );
}
