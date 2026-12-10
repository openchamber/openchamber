import { signal, Text, View } from "nsh";

import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "../../src/ui/collapsible";
import { collapsibleStates } from "../../src/ui/collapsible.states";
import type { CollapsibleState } from "../../src/ui/collapsible.states";
import { probe } from "../probe";

function Section(props: { state: CollapsibleState }) {
  const open = signal(props.state.open);
  return (
    <Collapsible
      open={open()}
      onOpenChange={(next) => {
        open.set(next);
        probe(`${props.state.id}:${next ? "open" : "close"}`)();
      }}
      disabled={props.state.disabled}
      content={
        <CollapsibleContent
          testID={`${props.state.id}-content`}
          class="px-2 pt-1 text-[12.5px] leading-[18px] text-muted-foreground"
        >
          <Text>{props.state.content}</Text>
        </CollapsibleContent>
      }
    >
      <CollapsibleTrigger
        testID={`${props.state.id}-trigger`}
        class="text-[13.5px] leading-[20px]"
        label={props.state.trigger}
      />
    </Collapsible>
  );
}

export function CollapsibleFixture() {
  return (
    <View testID="fixture" class="w-[320px] gap-2 p-4 bg-background text-foreground antialiased">
      {collapsibleStates.map((state) => (
        <Section state={state} />
      ))}
    </View>
  );
}
