import "../../src/host/install";

import { cleanup, effect, host, mount, signal, Text, View, type InputRef, type ViewRef } from "nsh";
import { Input, Menu, MenuItem } from "nsh/base";

import { Composer, type ComposerApi } from "../../src/ui/composer/Composer";
import { ContextPanel } from "../../src/ui/context-panel";
import { contextPanelStates } from "../../src/ui/context-panel.states";
import { typedKey } from "../../src/lib/typing-keys";

const [state] = contextPanelStates;

function Inside(props: { ref: (ref: InputRef | null) => void; takesFocus: boolean }) {
  let field: InputRef | null = null;
  effect(() => { if (props.takesFocus) field?.focus(); });
  return <Input testID="inside" ref={(ref: InputRef | null) => { field = ref; props.ref(ref); }} />;
}

function App() {
  const open = signal(false);
  const ownFocus = signal(false);
  const opened = signal(0);
  const caretMoves = signal(0);
  let composer: ComposerApi | undefined;
  let outside: ViewRef | null = null;
  let inside: InputRef | null = null;
  cleanup(host.on("open", () => open.set(true)));
  cleanup(host.on("open-with-focus", () => {
    open.set(true);
    queueMicrotask(() => {
      inside?.focus();
    });
  }));
  // A desktop screen takes the requests in their order but reports the focus back frames later.
  cleanup(host.on("late-screen", () => {
    let views: ViewRef = Object.getPrototypeOf(outside);
    while (!Object.hasOwn(views, "focus")) views = Object.getPrototypeOf(views);
    const place = views.focus;
    views.focus = function (this: ViewRef) { requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => place.call(this)))); };
  }));
  cleanup(host.on("open-with-own-focus", () => { ownFocus.set(true); open.set(true); }));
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
    <View class="h-full flex-row" ref={(ref) => { outside = ref; }}>
      <Text>{`caret moves ${caretMoves()}`}</Text>
      <View style={{ width: 400 }}><Composer testID="message" onReady={(api) => { composer = api; }} /></View>
      <Text>{`opened ${opened()}`}</Text>
      <Menu testID="menu" class="size-6" presentation="popover" trigger={<Text>Menu</Text>}><MenuItem onSelect={() => { opened.update((count) => count + 1); open.set(true); }}><Text>Open panel</Text></MenuItem></Menu>
      <ContextPanel testID="panel" open={open()} size={400} activeTab={{ ...state.tabs[0], mode: "git" }} retainedContent={<Inside ref={(ref) => { inside = ref; }} takesFocus={ownFocus()} />} />
    </View>
  );
}

mount(App);
