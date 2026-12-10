import { View } from "nsh";

import { Skeleton } from "../../src/ui/skeleton";
import { skeletonStates } from "../../src/ui/skeleton.states";

export function SkeletonFixture() {
  return (
    <View testID="fixture" class="self-start gap-3 p-4 bg-background text-foreground">
      {skeletonStates.map((state) => (
        <Skeleton testID={state.id} class={state.class} />
      ))}
    </View>
  );
}
