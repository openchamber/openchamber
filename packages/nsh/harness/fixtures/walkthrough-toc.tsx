import { host, platform, signal, View } from "nsh";

import { Button } from "../../src/ui/button";
import { WalkthroughToc } from "../../src/ui/walkthrough-toc";
import { walkthroughTocStates } from "../../src/ui/walkthrough-toc.states";
import type { WalkthroughTocState } from "../../src/ui/walkthrough-toc.states";
import { probe } from "../probe";

function State(props: { state: WalkthroughTocState }) {
  const { id, frameWidth, height, direction, view, visitedStopIds, reviewedPaths, totalFileCount, width } = props.state;
  const active = signal(props.state.activeStopId);
  return (
    <View testID={`${id}-frame`} class="flex-row" style={{ width: frameWidth, height, direction }}>
      <WalkthroughToc
        testID={id}
        view={view}
        activeStopId={active()}
        visitedStopIds={new Set(visitedStopIds)}
        reviewedPaths={reviewedPaths ? new Set(reviewedPaths) : undefined}
        totalFileCount={totalFileCount}
        width={width}
        onSelectStop={(stopId) => {
          probe(`select:${id}:${stopId}`)();
          active.set(stopId);
        }}
      />
      {host.params.case === "walkthrough-toc-scroll" ? (
        <Button testID="walkthrough-toc-jump" size="xs" label="Jump to last stop" onPress={() => active.set("s5")} class="absolute end-0 top-0" />
      ) : null}
    </View>
  );
}

export function WalkthroughTocFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const states = host.params.case === "walkthrough-toc-scroll" ? walkthroughTocStates.filter(({ id }) => id === host.params.case) : walkthroughTocStates;
  return (
    <View testID="fixture" class="self-start flex-row flex-wrap items-start gap-3 bg-background p-4 text-foreground antialiased">
      {states.map((state) => (
        <State state={state} />
      ))}
    </View>
  );
}
