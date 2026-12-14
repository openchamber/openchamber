import { View } from "nsh";

import { showLocale } from "../../src/lib/i18n";
import { HunkActions } from "../../src/ui/hunk-actions";
import { HUNK_ACTIONS_LOCALE, hunkActionsStates } from "../../src/ui/hunk-actions.states";
import { probe } from "../probe";

export function HunkActionsFixture() {
  void showLocale(HUNK_ACTIONS_LOCALE);
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background px-28 py-10 text-foreground">
      {hunkActionsStates.map(({ id, width, direction, props }) => (
        <View
          testID={`${id}-frame`}
          class="relative h-12"
          style={{ width, direction }}
          focusable={id === "hunk-actions-revealed"}
          onPress={probe(`${id}:parent`)}
        >
          <HunkActions {...props} testID={id} onAction={(index, action) => probe(`${id}:${index}:${action}`)()} />
        </View>
      ))}
    </View>
  );
}
