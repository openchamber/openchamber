import { signal, Text, View } from "nsh";
import type { ScrollRef } from "nsh";

import { useUIStore } from "@/stores/useUIStore";
import { OverlayScroll } from "../../src/ui/overlay-scrollbar/overlay-scrollbar";
import { COLUMN_WIDTH, overlayScrollStates, ROW_HEIGHT } from "../../src/ui/overlay-scrollbar/overlay-scrollbar.states";
import type { OverlayScrollState } from "../../src/ui/overlay-scrollbar/overlay-scrollbar.states";
import { probe } from "../probe";

function Rows(props: { state: OverlayScrollState; prefix?: string }) {
  const vertical = props.state.axis === "vertical";
  return (
    <>
      {Array.from({ length: props.state.rows }, (_, index) => (
        <View class="shrink-0 px-2" style={vertical ? { height: ROW_HEIGHT } : { width: COLUMN_WIDTH, height: props.state.height }}>
          <Text class="text-[12.5px] leading-[18px] text-muted-foreground">{`${props.prefix ?? "Row"} ${index + 1}`}</Text>
        </View>
      ))}
    </>
  );
}

export function OverlayScrollbarFixture() {
  useUIStore.setState({ alwaysShowScrollbars: true });
  return (
    <View testID="fixture" class="self-start w-[940px] flex-row flex-wrap items-start gap-4 p-4 bg-background antialiased">
      {overlayScrollStates.map((state) => (
        <OverlayScroll
          testID={state.id}
          thumbTestID={`${state.id}-bar`}
          axis={state.axis}
          verticalTrackStart={state.trackStart}
          class="flex-1 bg-surface-elevated"
          scrollClass="w-full"
          contentClass={state.axis === "vertical" ? "" : "flex-row"}
        >
          <Rows state={state} />
        </OverlayScroll>
      )).map((element, index) => (
        <View style={{ width: overlayScrollStates[index].width, height: overlayScrollStates[index].height }}>{element}</View>
      ))}
    </View>
  );
}

export function OverlayScrollbarLiveFixture() {
  useUIStore.setState({ alwaysShowScrollbars: false });
  const state = overlayScrollStates[0];
  const suppressed = signal(false);
  let scroll: ScrollRef | undefined;
  return (
    <View testID="fixture" class="self-start gap-4 p-4 bg-background">
      <View testID="outside" class="h-8 w-40" />
      <View style={{ width: state.width, height: state.height }}>
        <OverlayScroll
          testID="live"
          barTestID="live-bar"
          thumbTestID="live-thumb"
          hideDelayMs={500}
          class="flex-1 bg-surface-elevated"
          scrollClass="w-full"
          ref={(node) => {
            scroll = node;
          }}
          onThumbDragStart={probe("thumb-drag")}
        >
          <Rows state={state} />
        </OverlayScroll>
      </View>
      <View style={{ width: state.width, height: state.height }}>
        <OverlayScroll testID="intent" barTestID="intent-bar" userIntentOnly suppressVisibility={suppressed()} class="flex-1 bg-surface-elevated" scrollClass="w-full">
          <Rows state={state} prefix="Item" />
        </OverlayScroll>
      </View>
      <View testID="program-scroll" role="button" accessibilityLabel="Scroll by program" onPress={() => scroll?.scrollTo({ y: 200 })} class="h-8 w-40" />
      <View testID="toggle-always" role="button" accessibilityLabel="Always" onPress={() => useUIStore.setState((state) => ({ alwaysShowScrollbars: !state.alwaysShowScrollbars }))} class="h-8 w-40" />
    </View>
  );
}
