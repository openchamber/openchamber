import { mount, signal, Text } from "nsh";

import { probe } from "../../harness/probe";
import { TooltipPressable } from "../../src/ui/tooltip-hold";

const label = signal("one");

function Content() {
  probe("built")();
  return <Text>Rename</Text>;
}

mount(() => (
  <TooltipPressable testID="press" role="button" accessibilityLabel={label()} onPress={() => label.set("two")}>
    <Content />
  </TooltipPressable>
));
