import { host, mount, signal, Text, View } from "nsh";
import { DiffView } from "nsh/base";
import type { DiffPosition, DiffViewRef } from "nsh/base";

import { ScrollableOverlay } from "../../src/ui/scrollable-overlay";

const LINES = 3000;
const FAR_LINE = `line 2400 ${"x".repeat(400)} needle`;

const lines = Array.from({ length: LINES }, (_, index) => (index === 2399 ? FAR_LINE : `line ${index + 1}`));
const text = (edge: string) => [`${edge} first`, ...lines.slice(1, -1), `${edge} last`].join("\n");

const match: DiffPosition = {
  side: "new",
  line: 2399,
  column: FAR_LINE.length - "needle".length,
  endColumn: FAR_LINE.length,
};

function InlineDiff() {
  const height = signal(400);
  const found = signal("not asked");
  const inline = signal(host.params.jumpOnMount !== true);
  let view: DiffViewRef | null = null;
  const find = () => {
    void view?.scrollToPosition(match, { align: "center" }).then((top) => {
      found.set(top === null ? "opening" : `top ${top}`);
    });
  };
  const pressRuler = () => {
    const diff = view;
    if (!diff) return;
    void diff.hunkBounds().then((hunks) => {
      const last = hunks.at(-1);
      if (last) diff.goToHunk(last.index);
    });
  };
  const readCurrent = () => {
    void view?.currentHunk().then((hunk) => found.set(`current ${hunk ?? "none"}`));
  };
  return (
    <View class="w-full flex-1 flex-col bg-background">
      <View class="h-8 w-full flex-row">
        <View testID="find" class="flex-1" onPress={find} />
        <View testID="first" class="flex-1" onPress={() => view?.goToHunk(0)} />
        <View testID="next" class="flex-1" onPress={() => { void view?.nextHunk(); }} />
        <View testID="previous" class="flex-1" onPress={() => { void view?.previousHunk(); }} />
        <View testID="ruler" class="flex-1" onPress={pressRuler} />
        <View testID="current" class="flex-1" onPress={readCurrent} />
        <View testID="inline" class="flex-1" onPress={() => inline.set(true)} />
      </View>
      <Text>{found()}</Text>
      <ScrollableOverlay testID="page" outerClass="flex-1">
        <View class="w-full">
          <View class="h-[300px] w-full" />
          <DiffView
            testID="diff"
            ref={(ref: DiffViewRef) => {
              if (!view && host.params.jumpOnMount === true) ref.goToHunk(1);
              view = ref;
            }}
            class="w-full shrink-0"
            style={{ height: inline() ? height() : 400 }}
            oldValue={text("old")}
            newValue={text("new")}
            language="text"
            layout="unified"
            lineHeight={20}
            expandAll={host.params.collapsed !== true}
            marks={[{ side: match.side, line: match.line, start: match.column ?? 0, end: FAR_LINE.length, color: "#ff000080" }]}
            onScroll={(event) => {
              height.set(event.contentSize.height);
              if (!inline() && event.offset.y > 0) found.set("early hunk scrolled");
            }}
          />
          <View class="h-[600px] w-full" />
        </View>
      </ScrollableOverlay>
    </View>
  );
}

mount(InlineDiff);
