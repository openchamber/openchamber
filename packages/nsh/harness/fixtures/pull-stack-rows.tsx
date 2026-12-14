import { host, platform, signal, Text, View } from "nsh";

import type { PullRequestStackLayer } from "@/lib/api/types";

import { PullStackRows } from "../../src/ui/pull-stack-rows";
import { pullStackRowsStates } from "../../src/ui/pull-stack-rows.states";
import { probe } from "../probe";

export function PullStackRowsFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const dynamic = host.params.state === "pull-stack-rows-current-changes";
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {(dynamic ? pullStackRowsStates.slice(0, 1) : pullStackRowsStates).map((state) => <StackFrame state={state} dynamic={dynamic} />)}
    </View>
  );
}

function StackFrame({ state, dynamic }: { state: (typeof pullStackRowsStates)[number]; dynamic: boolean }) {
  const { id, width, direction, interactive, props } = state;
  const opened = signal<PullRequestStackLayer | null>(null);
  const current = signal(props.current);
  const onOpen = (layer: PullRequestStackLayer) => {
    probe(`${id}:open:${layer.number}`)();
    if (props.stack.layers.find((entry) => entry.number === layer.number) === layer) probe(`${id}:exact-layer:${layer.number}`)();
    opened.set(layer);
  };
  return (
    <View testID={`${id}-frame`} style={{ width, direction }}>
      <PullStackRows testID={id} {...props} current={current()} onOpen={interactive ? onOpen : undefined} />
      {dynamic ? (
        <View testID={`${id}-switch-current`} role="button" onPress={() => current.set(105)}><Text>Change current layer</Text></View>
      ) : null}
      {opened() ? (
        <Text testID={`${id}-opened-${opened()?.number}`} accessibilityLabel={opened()?.title} class="text-[12.5px] leading-[18px] antialiased">
          {opened()?.title}
        </Text>
      ) : null}
    </View>
  );
}
