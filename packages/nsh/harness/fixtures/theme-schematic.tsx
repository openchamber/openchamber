import { View } from "nsh";

import { ThemeSchematic } from "../../src/ui/theme-schematic";
import { themeSchematicRows } from "../../src/ui/theme-schematic.states";

export function ThemeSchematicFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {themeSchematicRows.map((row) => (
        <View class="flex-row items-start gap-3">
          {row.map(({ id, width, direction, props }) => (
            <View testID={`${id}-frame`} style={{ width, direction }}>
              <ThemeSchematic testID={id} {...props} />
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}
