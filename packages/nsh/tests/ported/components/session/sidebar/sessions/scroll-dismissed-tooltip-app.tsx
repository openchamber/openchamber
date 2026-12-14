import { mount, Scroll, Text, View } from "nsh";

import { createTooltipScrollScope, useScrollDismissedTooltip } from "../../../../../../src/ported/components/session/sidebar/sessions/useScrollDismissedTooltip";
import { useHook } from "../../../../../../src/state/hooks/use-hook";
import { Tooltip } from "../../../../../../src/ui/tooltip";

function Row(props: { label: string; scope: ReturnType<typeof createTooltipScrollScope> }) {
  const tooltip = useHook(() => useScrollDismissedTooltip(props.scope));
  return (
    <Tooltip
      triggerTestID={props.label}
      testID={`${props.label}-details`}
      delay={0}
      open={tooltip().open}
      onOpenChange={tooltip().onOpenChange}
      triggerClass="h-10 w-64 justify-center"
      content={<Text>{props.label} details</Text>}
    >
      <Text>{props.label}</Text>
    </Tooltip>
  );
}

function App() {
  const list = createTooltipScrollScope();
  const elsewhere = createTooltipScrollScope();
  return (
    <View class="flex-1 gap-4 bg-background p-8">
      <Scroll testID="list" class="h-28 w-64" onScroll={list.onScroll}>
        <Row label="first" scope={list} />
        <Row label="second" scope={list} />
        <View class="h-64" />
      </Scroll>
      <Scroll testID="elsewhere" class="h-28 w-64" onScroll={elsewhere.onScroll}>
        <View class="h-64" />
      </Scroll>
    </View>
  );
}

mount(App);
