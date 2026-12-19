import { signal, Text, View } from "nsh";

import { ReasoningBody, StreamingReasoningBody } from "../../src/ui/reasoning-body";
import { reasoningBodyStates } from "../../src/ui/reasoning-body.states";
import type { ReasoningBodyState } from "../../src/ui/reasoning-body.states";
import { probe } from "../probe";

function State(props: { state: ReasoningBodyState }) {
  const { id, width, direction, props: values } = props.state;
  const expanded = signal(values.expanded);
  const onToggle = () => {
    probe(`toggle:${id}`)();
    expanded.set(!expanded());
  };
  if (props.state.render === "streaming-body") {
    return (
      <View testID={`${id}-frame`} style={{ width, direction }}>
        <StreamingReasoningBody
          testID={id}
          contentId={`${id}-content`}
          blockId={`${id}-block`}
          text={values.text}
          expanded={expanded()}
          streaming={values.streaming}
          onToggle={onToggle}
        />
      </View>
    );
  }
  return (
    <View testID={`${id}-frame`} style={{ width, direction }}>
      <ReasoningBody
        testID={id}
        contentId={`${id}-content`}
        blockId={`${id}-block`}
        text={values.text}
        expanded={expanded()}
        streaming={values.streaming}
        onToggle={onToggle}
        variant={props.state.variant}
        maxHeightClassName={props.state.maxHeightClassName}
        actions={values.withActions ? <Text testID={`${id}-copy`} class="text-[16px] leading-6">Copy</Text> : undefined}
      />
    </View>
  );
}

export function ReasoningBodyFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {reasoningBodyStates.map((state) => (
        <State state={state} />
      ))}
    </View>
  );
}
