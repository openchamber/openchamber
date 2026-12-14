import { View } from "nsh";

import { FrontmatterProperties } from "../../src/ui/frontmatter-properties";
import { frontmatterPropertiesRows } from "../../src/ui/frontmatter-properties.states";

export function FrontmatterPropertiesFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {frontmatterPropertiesRows.map((row) => (
        <View class="flex-row items-start gap-3">
          {row.map(({ id, width, direction, props }) => (
            <View testID={`${id}-frame`} style={{ width, direction }}>
              <FrontmatterProperties testID={id} {...props} />
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}
