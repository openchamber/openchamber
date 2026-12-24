import { effect, keymap, mount, signal, Text, View } from "nsh";
import type { InputRef } from "nsh";
import { Input } from "nsh/base";
import { useRef } from "react";

import { useSessionSearchEffects } from "../../../../../../src/ported/components/session/sidebar/shell/useSessionSearchEffects";
import { useHook } from "../../../../../../src/state/hooks/use-hook";

const requested = signal("");
const listeners = new Set<() => void>();
const listenerCount = signal(0);
const subscribeSearchRequest = (listener: () => void) => {
  listeners.add(listener);
  listenerCount.set(listeners.size);
  return () => {
    listeners.delete(listener);
    listenerCount.set(listeners.size);
  };
};

function Sidebar(props: { enabled: boolean }) {
  const input = signal("token");
  const ref = useHook(() => {
    const sessionSearchInputRef = useRef<InputRef | null>(null);
    useSessionSearchEffects({
      enabled: props.enabled,
      sessionSearchInputRef,
      getSessionSearchValue: input,
      subscribeSearchRequest,
    });
    return sessionSearchInputRef;
  });

  return (
    <Input
      testID="search"
      ref={(control) => {
        if (control) {
          const setSelection = control.setSelection.bind(control);
          control.setSelection = (start, end) => {
            requested.set(`${start}:${end}`);
            setSelection(start, end);
          };
        }
        ref().current = control;
      }}
      value={input()}
      onChange={({ value }) => input.set(value)}
    />
  );
}

function App() {
  const enabled = signal(true);
  const mounted = signal(true);
  effect(() => keymap.bind("f6", () => {
    for (const listener of listeners) listener();
  }, { when: "always", overFocused: true }));

  return (
    <View>
      <Input testID="elsewhere" />
      <If when={mounted()}><Sidebar enabled={enabled()} /></If>
      <View testID="hide" role="button" onPress={() => enabled.set(false)}><Text>Hide</Text></View>
      <View testID="show" role="button" onPress={() => enabled.set(true)}><Text>Show</Text></View>
      <View testID="unmount" role="button" onPress={() => mounted.set(false)}><Text>Unmount</Text></View>
      <Text testID="selected">{requested()}</Text>
      <Text testID="subscriptions">{String(listenerCount())}</Text>
    </View>
  );
}

mount(App);
