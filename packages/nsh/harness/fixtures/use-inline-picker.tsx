import { cleanup, effect, host, keymap, platform, signal, Text, View } from "nsh";
import type { InputRef } from "nsh";
import { Input } from "nsh/base";

import { useInlinePicker } from "../../src/ui/use-inline-picker";
import type { CaretCoords, InlinePicker, InlinePickerHandle, InlinePickerRenderProps } from "../../src/ui/use-inline-picker";
import { INLINE_PICKER_FRUITS, INLINE_PICKER_TRIGGER, useInlinePickerStates } from "../../src/ui/use-inline-picker.states";
import { probe } from "../probe";

function FruitList(props: InlinePickerRenderProps & { id: string }) {
  const items = () => INLINE_PICKER_FRUITS.filter((fruit) => fruit.startsWith(props.query.toLowerCase()));
  const highlighted = signal(0);
  const handle: InlinePickerHandle = {
    hasResults: () => items().length > 0,
    handleKeyDown: (key) => {
      const count = items().length;
      if (key === "ArrowDown") highlighted.set((highlighted() + 1) % count);
      else if (key === "ArrowUp") highlighted.set((highlighted() - 1 + count) % count);
      else if (key === "Escape") props.close();
      else props.write(`${items()[highlighted()]} `);
    },
  };
  props.ref(handle);
  cleanup(() => props.ref(null));
  return () => (
    <View testID={`${props.id}-list`} role="listbox" class="flex-col gap-0.5 rounded-[10px] border border-border bg-popover p-1" style={{ maxHeight: props.style.maxHeight }}>
      {items().length === 0 ? (
        <Text testID={`${props.id}-empty`} class="px-2 py-1.5 text-[12.5px] leading-[18px] text-muted-foreground">No fruit</Text>
      ) : (
        items().map((fruit, index) => (
          <View
            testID={`${props.id}-option-${fruit}`}
            role="option"
            accessibilityState={{ selected: index === highlighted() }}
            onPress={() => props.write(`${fruit} `)}
            class={`rounded-md px-2 py-1.5 ${index === highlighted() ? "bg-interactive-selection" : ""}`}
          >
            <Text class="text-[12.5px] leading-[18px]">{fruit}</Text>
          </View>
        ))
      )}
    </View>
  );
}

function Field(props: { id: string; width: number; direction: "ltr" | "rtl"; value: string }) {
  let input: InputRef | undefined;
  const value = signal(props.value);
  let caret = props.value.length;
  const carets = new Map<number, CaretCoords>();
  const fruits: InlinePicker = {
    id: "fruit",
    width: 220,
    match: (text, at) => {
      const found = INLINE_PICKER_TRIGGER.exec(text.slice(0, at));
      return found ? { from: at - found[0].length, query: found[1] } : null;
    },
    render: (render) => <FruitList ref={render.ref} query={render.query} style={render.style} close={render.close} write={render.write} id={props.id} />,
  };
  const inline = useInlinePicker({
    pickers: [fruits],
    getText: () => value(),
    getCaret: () => caret,
    replaceRange: (from, to, text) => {
      input?.setSelection(from, to);
      input?.insertText(text);
      probe(`${props.id}:write:${text}`)();
    },
    caretCoords: (position) => carets.get(position) ?? carets.get(caret) ?? null,
    rightToLeft: props.direction === "rtl",
    testID: `${props.id}-picker`,
  });
  effect(() => {
    if (!inline.isOpen()) return;
    const key = (name: string) => () => {
      inline.handleKeyDown({ key: name, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, preventDefault: () => {}, stopPropagation: () => {} });
    };
    return keymap.bind({ down: key("ArrowDown"), up: key("ArrowUp"), enter: key("Enter"), tab: key("Tab"), escape: key("Escape") }, { when: "always", forFocus: true, overFocused: true });
  });
  return (
    <View testID={`${props.id}-frame`} class="flex-col" style={{ width: props.width, direction: props.direction }}>
      <Input
        ref={(ref) => (input = ref)}
        testID={props.id}
        multiline
        value={value()}
        accessibilityLabel="Message"
        class="h-[63px] w-full rounded-lg bg-field-bg px-2.5 py-2 text-[14px] leading-[21px] text-foreground"
        onChange={({ value: next }) => {
          caret = Math.min(caret + Math.max(0, next.length - value().length), next.length);
          value.set(next);
          inline.sync(next, caret, true);
        }}
        onSelectionChange={({ start, end }) => {
          caret = end;
          if (start === end) inline.sync(value(), end, false);
          else inline.close();
        }}
        onCaretMove={({ pageBounds }) => {
          carets.set(caret, { top: pageBounds.origin.y, bottom: pageBounds.origin.y + pageBounds.size.height, left: pageBounds.origin.x });
        }}
      />
      {inline.picker()}
    </View>
  );
}

export function UseInlinePickerFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background px-4 pb-4 pt-[300px] text-foreground antialiased">
      {useInlinePickerStates.map((state) => (
        <Field {...state} />
      ))}
    </View>
  );
}
