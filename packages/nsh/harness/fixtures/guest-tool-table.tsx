import { View } from "nsh";

import { showLocale } from "../../src/lib/i18n";
import { GuestToolTable } from "../../src/ui/guest-tool-table";
import { guestToolTableFixtureColumns } from "../../src/ui/guest-tool-table.states";

export function GuestToolTableFixture() {
  void showLocale("fr");
  return (
    <View testID="fixture" class="self-start flex-row items-start gap-3 bg-background p-4 text-foreground">
      {guestToolTableFixtureColumns.map((states) => (
        <View class="items-start gap-3">
          {states.map(({ id, width, frameHeight, direction, props }) => (
            <View
              testID={`${id}-frame`}
              class={frameHeight === undefined ? undefined : "justify-end overflow-hidden"}
              style={{ width, height: frameHeight, direction }}
            >
              <GuestToolTable testID={id} {...props} />
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}
