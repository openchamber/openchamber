import "../../src/host/install";

import { mount, signal, View } from "nsh";

import { resolveProjectColor } from "@/lib/projectGlyphs";

import { StateIcon } from "../../src/ui/state-icon";

const LEGACY_COLORS = ["keyword", "string", "number", "type", "constant", "comment", "error", "primary", "success"];

function StateIconApp() {
  const color = signal<string | null>("var(--pr-open)");
  return (
    <View class="text-muted-foreground">
      <StateIcon testID="icon" name="record-circle" color={color()} class="size-3 bg-current" />
      {["var(--pr-merged)", "var(--status-warning)", null, ...LEGACY_COLORS.map(resolveProjectColor)].map((next, index) => (
        <View testID={`next-${index}`} role="button" accessibilityLabel={`next ${index}`} onPress={() => color.set(next)} class="size-6" />
      ))}
    </View>
  );
}

mount(StateIconApp);
