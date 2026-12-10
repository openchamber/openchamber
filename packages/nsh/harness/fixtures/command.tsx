import { View } from "nsh";

import { Command } from "../../src/ui/command";
import { commandItems, commandText } from "../../src/ui/command.states";
import { probe } from "../probe";

function Palette(props: { id: string; query?: string }) {
  return (
    <View testID={props.id} class="h-[300px] w-[360px] flex-row">
      <Command
        testID={props.id}
        items={commandItems}
        placeholder={commandText.placeholder}
        empty={commandText.empty}
        defaultQuery={props.query}
        accessibilityLabel="Commands"
        onSelect={(id) => probe(`${props.id}:select:${id}`)()}
        onHighlightChange={(id) => probe(`${props.id}:highlight:${id ?? ""}`)()}
      />
    </View>
  );
}

export function CommandFixture() {
  return (
    <View testID="fixture" class="self-start gap-4 p-4 bg-background text-foreground antialiased">
      <Palette id="palette" />
      <Palette id="palette-empty" query={commandText.missing} />
    </View>
  );
}
