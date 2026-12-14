import { host, platform, signal, View } from "nsh";

import { CommitInput } from "../../src/ui/commit-input";
import type { CommitInputState } from "../../src/ui/commit-input.states";
import { commitInputStates } from "../../src/ui/commit-input.states";
import { probe } from "../probe";

function CommitInputFrame({ state }: { state: CommitInputState }) {
  const { id, width, direction, props } = state;
  const value = signal(props.value);
  const change = probe(`${id}:onChange`);
  return (
    <View testID={`${id}-frame`} style={{ width, direction }}>
      <CommitInput
        {...props}
        testID={id}
        value={value()}
        onChange={(next) => {
          value.set(next);
          change();
        }}
        onSubmit={probe(`${id}:onSubmit`)}
      />
    </View>
  );
}

export function CommitInputFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {commitInputStates.map((state) => <CommitInputFrame state={state} />)}
    </View>
  );
}
