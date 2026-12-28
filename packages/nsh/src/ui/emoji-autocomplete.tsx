import { effect, signal, Text, View } from "nsh";
import type { ScrollRef, ViewRef, ViewStyle } from "nsh";

import type { InlinePickerHandle } from "@/components/inline-picker/useInlinePicker";
import type { EmojiEntry } from "@/lib/emoji/shortcodes";
import { cx } from "./class-names";
import { FLOATING_SHADOW } from "./elevation";
import { ScrollableOverlay } from "./scrollable-overlay";
import { animateHeightOn } from "./size-morph";
import { scaled, textLine } from "./root-size";

export type EmojiAutocompleteHandle = InlinePickerHandle;

export type EmojiTableLoad = { loaded: boolean; failed: boolean };

export type EmojiAutocompleteProps = {
  searchQuery: string;
  onEmojiSelect: (emoji: string) => void;
  onClose: () => void;
  style?: ViewStyle;
  maxHeight?: number;
  ref?: (handle: EmojiAutocompleteHandle) => void;
  results?: readonly EmojiEntry[];
  emojiTable?: EmojiTableLoad;
  mobileMaxHeight?: number;
  testID?: string;
};

const rowHeight = () => scaled(12) + textLine(20);
const listPadding = () => scaled(4);
const NOT_LOADED: EmojiTableLoad = { loaded: false, failed: false };

const part = (testID: string | undefined, name: string) => (testID ? `${testID}-${name}` : undefined);

export function EmojiAutocomplete(props: EmojiAutocompleteProps) {
  const selectedIndex = signal(0);
  let scroller: ScrollRef | undefined;
  let scrollY = 0;
  let viewport = 0;
  const results = () => props.results ?? [];
  const table = () => props.emojiTable ?? NOT_LOADED;

  effect(() => {
    results();
    selectedIndex.set(0);
  });

  effect(() => {
    if ((table().loaded && results().length === 0) || table().failed) props.onClose();
  });

  effect(() => {
    const top = listPadding() + selectedIndex() * rowHeight();
    const bottom = top + rowHeight();
    if (!scroller || viewport === 0) return;
    if (top < scrollY) scroller.scrollTo({ y: top, animated: false });
    else if (bottom > scrollY + viewport) scroller.scrollTo({ y: bottom - viewport, animated: false });
  });

  props.ref?.({
    hasResults: () => results().length > 0,
    handleKeyDown: (key: string) => {
      const count = results().length;
      if (key === "Escape" || count === 0) {
        props.onClose();
        return;
      }
      if (key === "ArrowDown") selectedIndex.set((selectedIndex() + 1) % count);
      else if (key === "ArrowUp") selectedIndex.set((selectedIndex() - 1 + count) % count);
      else if (key === "Enter" || key === "Tab") {
        const entry = results()[selectedIndex()];
        if (entry) props.onEmojiSelect(entry.emoji);
      }
    },
  });

  let popup: ViewRef | undefined;
  animateHeightOn(() => String(results().length), () => popup);
  const maxHeight = () => props.style?.maxHeight === undefined ? props.mobileMaxHeight ?? props.maxHeight : undefined;

  return (
    <If when={results().length > 0}>
      <View
        ref={(ref) => { popup = ref; }}
        testID={props.testID}
        role="list"
        class={cx(
          props.style?.left === undefined && "start-0",
          "absolute bottom-full z-[100] mb-2 w-full min-w-0 max-w-[280px] max-h-64 flex-col rounded-xl bg-oc-glass-popover backdrop-blur-[22px] dark:backdrop-blur-[26px]",
          FLOATING_SHADOW,
        )}
        style={maxHeight() === undefined ? props.style : { ...props.style, maxHeight: maxHeight() }}
      >
        <View class="min-h-0 shrink" onLayout={(event) => { viewport = event.bounds.size.height; }}>
        <ScrollableOverlay
          preventOverscroll
          ref={(ref) => {
            scroller = ref;
          }}
          onScroll={(event) => {
            scrollY = event.offset.y;
            viewport = event.size.height;
          }}
          outerClass="shrink"
          contentClass="p-1"
        >
          {results().map((entry, index) => (
            <View
              testID={part(props.testID, `row-${index}`)}
              role="button"
              focusable={false}
              accessibilityState={{ selected: index === selectedIndex() }}
              onPress={() => props.onEmojiSelect(entry.emoji)}
              onMouseEnter={() => selectedIndex.set(index)}
              class={cx("flex-row items-center gap-2 rounded-lg px-2 py-1.5", index === selectedIndex() ? "bg-interactive-selection" : null)}
            >
              <Text class="w-5 shrink-0 whitespace-nowrap text-center text-[16px] leading-[16px]">{entry.emoji}</Text>
              <Text class="min-w-0 truncate text-[13.5px] leading-[20px] text-foreground">{`:${entry.names[0]}:`}</Text>
            </View>
          ))}
        </ScrollableOverlay>
        </View>
      </View>
    </If>
  );
}
