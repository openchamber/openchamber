import { keymap, mount, signal, Text, View } from "nsh";

import { TYPING_KEYS } from "../../src/lib/typing-keys";

const typed = signal("");

function App() {
  // `keymap.bind` refuses the whole table when it refuses one key, and that throws here.
  keymap.bind(Object.fromEntries(TYPING_KEYS.map(({ combo, character }) => [combo, () => typed.set(typed() + character)])), { when: "notEditing", passThrough: true });
  return <View class="h-full w-full"><Text>{`typed:${typed()}`}</Text></View>;
}

mount(App);
