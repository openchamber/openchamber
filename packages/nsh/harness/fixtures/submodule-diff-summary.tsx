import { host, signal, View } from "nsh";

import { SubmoduleDiffSummary } from "../../src/ui/submodule-diff-summary";
import { submoduleDiffSummaryStates } from "../../src/ui/submodule-diff-summary.states";

function LiveSummary() {
  const cases = submoduleDiffSummaryStates.filter(({ id }) =>
    id === "submodule-staged-changed" || id === "submodule-unstaged-changed" ||
    id === "submodule-conflict" || id === "submodule-no-commits" || id === "submodule-tracked-only"
  );
  const index = signal(0);
  const current = () => cases[index()];

  return (
    <View class="self-start bg-background antialiased">
      <SubmoduleDiffSummary testID="live-summary" state={current().state} staged={current().staged} />
      <View
        testID="advance-summary"
        role="button"
        accessibilityLabel="Advance summary state"
        class="h-8"
        onPress={() => index.set((index() + 1) % cases.length)}
      />
    </View>
  );
}

export function SubmoduleDiffSummaryFixture() {
  if (host.params.live === "true") return <LiveSummary />;

  return (
    <View testID="fixture" class="self-start flex-col bg-background antialiased">
      {submoduleDiffSummaryStates.map(({ id, staged, state }) => (
        <SubmoduleDiffSummary testID={id} state={state} staged={staged} />
      ))}
    </View>
  );
}
