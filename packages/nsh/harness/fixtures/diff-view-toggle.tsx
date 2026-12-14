import { signal, View } from "nsh";

import { showLocale } from "../../src/lib/i18n";
import { DiffViewToggle } from "../../src/ui/diff-view-toggle";
import { diffViewToggleLocale, diffViewToggleStates } from "../../src/ui/diff-view-toggle.states";
import { probe } from "../probe";

export function DiffViewToggleFixture() {
  void showLocale(diffViewToggleLocale);
  return (
    <View testID="fixture" class="self-start items-start gap-10 bg-background px-28 py-12 text-foreground">
      {diffViewToggleStates.map(({ id, width, direction, props }) => {
        const mode = signal(props.mode);
        return (
          <View
            testID={`${id}-frame`}
            class="flex-row items-start"
            style={{ width, direction }}
            focusable={false}
            onPress={probe(`${id}:parent`)}
            onFocusIn={probe(`${id}:focus`)}
          >
            <DiffViewToggle
              {...props}
              testID={id}
              mode={mode()}
              onModeChange={(next) => {
                probe(`${id}:${next}`)();
                mode.set(next);
              }}
            />
          </View>
        );
      })}
    </View>
  );
}
