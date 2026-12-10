import { View } from "nsh";

import { DiffCount } from "../../src/ui/diff-count/diff-count";
import { diffCountHiddenState, diffCountStates } from "../../src/ui/diff-count/diff-count.states";

const TYPOGRAPHY = {
  inherit: "text-[16px] leading-[24px]",
  meta: "text-[12.5px] leading-[18px]",
  micro: "text-[12px] leading-[17px]",
} as const;

export function DiffCountFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 p-4 bg-background text-foreground antialiased">
      {[...diffCountStates, diffCountHiddenState].map((state) => (
        <View testID={state.id} class={`flex-row ${TYPOGRAPHY[state.typography ?? "inherit"]}`}>
          <DiffCount added={state.added} removed={state.removed} hideZero={state.hideZero} />
        </View>
      ))}
    </View>
  );
}
