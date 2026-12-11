import { List, mount, signal, Text, View } from "nsh";
import type { ListRef } from "nsh";

import { Button } from "../../src/ui/button";

// The transcript's case in a list of its own: rows estimated at the transcript's 96 points that lay out at 40,
// opened at the end. At rest the list has laid out a block of rows ending at the last one, its viewport and the
// overscan the engine binds while idle; the first of them is `first`, every row above it is still at its
// estimate, so it starts at first x 96. "Up" jumps to GAP points above that row: the viewport then shows `first`
// and the row after it, laid out and placed before, under four rows never laid out (and one cut by the top),
// which are measured only now, inside the viewport, at 40 instead of 96. That is a frame of a fast wheel scroll
// whose rows bind late. The jump is a plain offset, not scrollToIndex, whose pin would put its row back itself.
const ROWS = Array.from({ length: 300 }, (_, index) => index);
const ESTIMATE = 96;
const GAP = 432;

function ScrollAnchorFixture() {
  let list: ListRef | undefined;
  const first = signal(ROWS.length);
  return (
    <View class="flex-1">
      <View class="h-10 flex-row gap-2">
        <Button testID="up" label="Up" onPress={() => list?.scrollToOffset({ offset: first() * ESTIMATE - GAP, animated: false })} />
        <Text testID="first">{`first ${first()}`}</Text>
      </View>
      <List
        ref={(node: ListRef) => {
          list = node;
        }}
        each={ROWS}
        estimatedItemSize={ESTIMATE}
        initialScrollAtEnd
        testID="list"
        class="flex-1"
      >
        {(row: () => number) => (
          <View
            testID={`row-${row()}`}
            style={{ height: 40 }}
            onLayout={() => {
              if (row() < first()) first.set(row());
            }}
          >
            <Text>{`Row ${row()}`}</Text>
          </View>
        )}
      </List>
    </View>
  );
}

mount(ScrollAnchorFixture);
