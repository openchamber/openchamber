import "../../src/host/install";

import { cleanup, host, mount, signal, Text, View, type InputRef } from "nsh";
import { Input } from "nsh/base";

import { Composer, type ComposerApi } from "../../src/ui/composer/Composer";
import { ContextPanel } from "../../src/ui/context-panel";
import { contextPanelStates } from "../../src/ui/context-panel.states";
import { cancelPanelFocus } from "../../src/ui/panel-focus";
import { typedKey } from "../../src/lib/typing-keys";

const [state] = contextPanelStates;

function App() {
  const open = signal(false);
  const caretMoves = signal(0);
  let composer: ComposerApi | undefined;
  let inside: InputRef | null = null;
  cleanup(host.on("open", () => open.set(true)));
  cleanup(host.on("open-with-focus", () => {
    open.set(true);
    queueMicrotask(() => {
      cancelPanelFocus();
      inside?.focus();
    });
  }));
  cleanup(host.on("burst", (keys) => {
    if (!inside) return;
    const inputs: InputRef = Object.getPrototypeOf(inside);
    const place = inputs.setSelection;
    inputs.setSelection = function (this: InputRef, start, end) {
      caretMoves.update((count) => count + 1);
      place.call(this, start, end);
    };
    for (const key of String(keys)) composer?.redirectKey(typedKey(key, false));
    inputs.setSelection = place;
  }));
  return (
    <View class="h-full flex-row">
      <Text>{`caret moves ${caretMoves()}`}</Text>
      <View style={{ width: 400 }}><Composer testID="message" onReady={(api) => { composer = api; }} /></View>
      <ContextPanel testID="panel" open={open()} size={400} activeTab={{ ...state.tabs[0], mode: "git" }} retainedContent={<Input testID="inside" ref={(ref: InputRef | null) => { inside = ref; }} />} />
    </View>
  );
}

mount(App);
