import { View } from "nsh";

import { GlobalQuestionDialogs } from "../../src/ui/global-question-dialogs";
import { globalQuestionDialogsStates } from "../../src/ui/global-question-dialogs.states";

export function GlobalQuestionDialogsFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {globalQuestionDialogsStates.map(({ id, width, direction }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <View testID={id} class="flex-row items-center">
            <GlobalQuestionDialogs />
          </View>
        </View>
      ))}
    </View>
  );
}
