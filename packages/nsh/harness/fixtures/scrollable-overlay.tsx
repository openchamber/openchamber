import { host, Text, View } from "nsh";

import { ScrollableOverlay } from "../../src/ui/scrollable-overlay";
import { ROW_HEIGHT, SCROLL_BOX, scrollStates } from "../../src/ui/scrollable-overlay.states";
import { probe } from "../probe";

export function ScrollableOverlayFixture() {
  return (
    <View testID="fixture" class="self-start flex-row gap-4 p-4 bg-background text-foreground">
      {scrollStates.map((state) => (
        <View style={SCROLL_BOX} class={state.bands ? "bg-card" : undefined}>
          <ScrollableOverlay
            testID={state.id}
            frameTestID={`${state.id}-frame`}
            outerClass="h-full"
            useScrollShadow={state.shadow}
            scrollShadowSurfaceClass={state.bands ? "from-card" : undefined}
            contentOffset={state.scrollTop}
            memoryKey={state.id === "scroll-plain" ? String(host.params.memory ?? "") || null : null}
            onScroll={() => probe(`scroll:${state.id}`)()}
            onScrollShadowChange={(shadow) => probe(`shadow:${state.id}:${shadow}`)()}
          >
            {Array.from({ length: state.rows }, (_, row) => (
              <View testID={`${state.id}-row-${row}`} class="justify-center px-2" style={{ height: ROW_HEIGHT }}>
                <Text class="self-start text-[13.5px] leading-[20px] antialiased">{`Row ${row + 1}`}</Text>
              </View>
            ))}
          </ScrollableOverlay>
        </View>
      ))}
    </View>
  );
}
