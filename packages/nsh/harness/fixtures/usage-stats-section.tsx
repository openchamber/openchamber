import { Text, View } from "nsh";

import { Section } from "../../src/ui/usage-stats-section";
import { usageStatsSectionStates } from "../../src/ui/usage-stats-section.states";

export function SectionFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {usageStatsSectionStates.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <Section testID={id} {...props} children={<Text>{props.children}</Text>} />
        </View>
      ))}
    </View>
  );
}
