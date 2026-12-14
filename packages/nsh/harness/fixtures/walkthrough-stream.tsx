import { host, signal, Text, View } from "nsh";

import { WalkthroughStream } from "../../src/ui/walkthrough-stream";
import { FIRST_RUN_REVEAL, FRAME_HEIGHT, TAIL_REVEAL, streamView, walkthroughStreamStates } from "../../src/ui/walkthrough-stream.states";
import { probe } from "../probe";

function StreamState(props: { state: typeof walkthroughStreamStates[number] }) {
  const state = props.state;
  const view = streamView(state.sample);
  const reviewed = signal(new Set(state.reviewed));
  const filter = signal(state.filter ?? false);
  const reveal = signal(state.reveal === "__uncovered__" ? TAIL_REVEAL : null);
  return (
    <View testID={`${state.id}-frame`} class="flex-col" style={{ width: state.width, height: FRAME_HEIGHT, direction: state.direction ?? "ltr" }}>
      {state.id === "walkthrough-stream-base" ? (
        <View class="flex-row">
          <View testID={`${state.id}-find`} role="button" class="h-6 justify-center" onPress={() => reveal.set({ ...FIRST_RUN_REVEAL, nonce: (reveal()?.nonce ?? 0) + 1 })}><Text>Reveal match</Text></View>
          <View testID={`${state.id}-filter`} role="button" class="h-6 justify-center" onPress={() => filter.update((value) => !value)}><Text>Toggle filter</Text></View>
        </View>
      ) : null}
      <WalkthroughStream
        testID={state.id}
        view={view}
        activeStopId={state.sample === "empty" ? null : "first"}
        scrollToStopId={null}
        onActiveStopChange={(id) => probe(`${state.id}:active:${id}`)()}
        onScrollHandled={probe(`${state.id}:scroll-handled`)}
        renderSideBySide={false}
        wrapLines={state.width < 300}
        reviewedPaths={reviewed()}
        unreviewedOnly={filter()}
        allFilesReviewed={view.stops.flatMap((stop) => stop.hunks).concat(view.uncoveredHunks).every((hunk) => reviewed().has(hunk.path))}
        collapsedStopIds={state.collapsed ? new Set(["first"]) : undefined}
        revealRequest={reveal()}
        summary={state.withSummary ? view.walkthrough.focus : undefined}
        onToggleFileReviewed={(path) => {
          probe(`${state.id}:review:${path}`)();
          const next = new Set(reviewed());
          if (next.has(path)) next.delete(path);
          else next.add(path);
          reviewed.set(next);
        }}
      />
    </View>
  );
}

export function WalkthroughStreamFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {walkthroughStreamStates.filter(({ id }) => !host.params.only || host.params.only === id).map((state) => <StreamState state={state} />)}
    </View>
  );
}
