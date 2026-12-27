import { keymap, mount, signal, Text, View } from "nsh";
import type { InputRef } from "nsh";
import { Input } from "nsh/base";

import { useEmojiPicker } from "../../../../src/ported/components/emoji/useEmojiPicker";

function EmojiFixture() {
  const value = signal("");
  const submissions = signal(0);
  const escapes = signal(0);
  const enabled = signal(true);
  const listMounted = signal(true);
  let input: InputRef | null = null;
  const picker = useEmojiPicker({ get current() { return input; } }, enabled, {
    value,
    replaceRange: (from, to, ending) => value.set(`${value().slice(0, from)}${ending}${value().slice(to)}`),
    testID: "picker",
  });
  const caret = { origin: { x: 12, y: 180 }, size: { width: 1, height: 16 } };
  keymap.bind("ctrl+d", () => {
    value.update((text) => `${text} hello`);
    const end = value().length;
    picker.input.onSelectionChange?.({ start: end, end });
  }, { when: "always" });
  keymap.bind("escape", () => escapes.update((count) => count + 1), { when: "always" });

  return (
    <View class="p-3">
      <View role="button" testID="toggle" onPress={() => enabled.set(!enabled())}><Text>Toggle picker</Text></View>
      <View role="button" testID="hold-list" onPress={() => listMounted.set(false)}><Text>Hold list</Text></View>
      <Input
        {...picker.input}
        ref={(next) => { input = next; }}
        testID="field"
        class="w-80"
        multiline
        submitBehavior="submit"
        value={value()}
        onFocus={() => {
          picker.input.onFocus();
          picker.input.onCaretMove?.({ pageBounds: caret, bounds: caret });
        }}
        onChange={(event) => {
          value.set(event.value);
          picker.input.onChange?.(event);
        }}
        onSubmit={() => submissions.update((count) => count + 1)}
      />
      {() => (listMounted() ? picker.picker() : null)}
      <Text>{`submitted:${submissions()} escaped:${escapes()}`}</Text>
    </View>
  );
}

mount(EmojiFixture);
