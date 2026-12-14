import { View } from "nsh";

import { UiBlock } from "../../src/ui/ui-block";
import type { UiBlockHost } from "../../src/ui/ui-block";
import { uiBlockStates } from "../../src/ui/ui-block.states";
import type { UiBlockState } from "../../src/ui/ui-block.states";
import { probe } from "../probe";

const hostOf = (state: UiBlockState): UiBlockHost | undefined => {
  if (state.host === "page") {
    return {
      kind: "page",
      answered: null,
      submit: (answer) => {
        probe(`page:${state.id}:${answer.summary}`)();
        return Promise.resolve();
      },
    };
  }
  if (state.host === "reply") {
    return {
      kind: "reply",
      answered: null,
      submit: (_answer, text) => {
        probe(`reply:${state.id}:${text}`)();
        return Promise.resolve();
      },
    };
  }
  return undefined;
};

export function UiBlockFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {uiBlockStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <UiBlock testID={state.id} source={state.source} complete host={hostOf(state)} onNotDrawn={probe(`not-drawn:${state.id}`)} />
        </View>
      ))}
    </View>
  );
}
