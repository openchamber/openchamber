import { mount, signal, Text, View } from "nsh";
import type { JSX } from "nsh";

import { ContextPanelHeaderSlotContext, useInContextPanelHeader } from "../../../../src/ported/components/layout/contextPanelHeaderSlotContext";

function Read({ name }: { name: string }) {
  return <Text>{`${name}: ${useInContextPanelHeader()}`}</Text>;
}

function Fixture() {
  const active = signal(true);
  const slot = signal<JSX.Element[]>([]);
  return (
    <View>
      <Read name="Outside" />
      <ContextPanelHeaderSlotContext.Provider value={() => active() ? slot : null}>
        <Read name="Header" />
        <ContextPanelHeaderSlotContext.Provider value={() => null}>
          <Read name="Inline" />
        </ContextPanelHeaderSlotContext.Provider>
        <Read name="Header sibling" />
      </ContextPanelHeaderSlotContext.Provider>
      <View testID="toggle" role="button" onPress={() => active.set(!active())}><Text>Toggle</Text></View>
    </View>
  );
}

mount(() => <Fixture />);
