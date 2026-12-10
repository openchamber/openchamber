import { host, signal, Text, View } from "nsh";

import { PlainDiffFallback } from "../../src/ui/plain-diff-fallback";
import {
  PLAIN_DIFF_FALLBACK_WIDTH,
  plainDiffFallbackStates,
} from "../../src/ui/plain-diff-fallback.states";
import { ScrollableOverlay } from "../../src/ui/scrollable-overlay";
import { probe } from "../probe";

const measuredLines = new Map([
  ["plain-diff-short", [1, 6]],
  ["plain-diff-wrapped", [1, 5]],
  ["plain-diff-scrollable", [7, 34]],
  ["plain-diff-capped", [1975, 2001]],
] satisfies [string, [number, number]][]);

const SCROLLER_HEIGHT = 480;
const CAPPED_SCROLL_OFFSET = 35_554;

function InteractivePreview() {
  const [short, , scrollable, capped] = plainDiffFallbackStates;
  const diff = signal(scrollable.diff);
  return (
    <View testID="fixture" class="self-start gap-4 bg-background p-4 text-foreground" style={{ width: PLAIN_DIFF_FALLBACK_WIDTH }}>
      <View class="flex-row gap-4">
        <View testID="show-short-patch" role="button" onPress={() => diff.set(short.diff)}>
          <Text>Short patch</Text>
        </View>
        <View testID="show-capped-patch" role="button" onPress={() => diff.set(capped.diff)}>
          <Text>Capped patch</Text>
        </View>
      </View>
      <ScrollableOverlay
        testID="editable-patch-scroller"
        outerClass="h-[480px]"
        useScrollShadow
        scrollShadowSize={24}
        onScroll={(event) => probe(`patch-scroll:${event.offset.y}`)()}
      >
        <PlainDiffFallback testID="editable-patch" diff={diff()} />
      </ScrollableOverlay>
    </View>
  );
}

export function PlainDiffFallbackFixture() {
  const selected = host.params.case;
  if (selected === "interactive") return <InteractivePreview />;
  const states = plainDiffFallbackStates.filter(({ id }) => selected === undefined || selected === id);
  return (
    <View testID="fixture" class="self-start flex-row items-start gap-4 bg-background p-4 text-foreground">
      {states.map(({ id, diff, scroll }) => {
        const preview = <PlainDiffFallback testID={id} diff={diff} measuredLines={measuredLines.get(id)} />;
        return (
          <View style={{ width: PLAIN_DIFF_FALLBACK_WIDTH, height: scroll === undefined ? undefined : SCROLLER_HEIGHT }}>
            {scroll === undefined ? preview : (
              <ScrollableOverlay
                testID={`${id}-scroller`}
                outerClass="h-full"
                useScrollShadow
                scrollShadowSize={24}
                contentOffset={scroll === "end" ? CAPPED_SCROLL_OFFSET : scroll}
              >
                {preview}
              </ScrollableOverlay>
            )}
          </View>
        );
      })}
    </View>
  );
}
