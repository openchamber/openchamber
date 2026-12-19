import { computed, mount, signal, Text, untracked, View } from "nsh";

import { Button } from "../../src/ui/button";
import { liveProps, whileShown } from "../../src/ui/live-props";

// A panel whose owner replaces its whole state object, as a hook's render does. It counts how often it was made.
type State = { label: string; onPress: () => void };
let made = 0;

function Panel(props: State) {
  made += 1;
  const own = signal(0);
  return (
    <View>
      <Text>{`made ${made}, own ${own()}, ${props.label}`}</Text>
      <Button testID="own" label="Own" onPress={() => own.update((count) => count + 1)} />
      <Button testID="act" label="Act" onPress={() => props.onPress()} />
    </View>
  );
}

function Owner() {
  const acted = signal("nothing");
  const make = (label: string): State => ({ label, onPress: () => acted.set(label) });
  const state = signal<State | null>(make("first"));
  const shown = computed(() => state() !== null);
  return (
    <View class="flex-1">
      <Button testID="second" label="Second" onPress={() => state.set(make("second"))} />
      <Button testID="hide" label="Hide" onPress={() => state.set(null)} />
      <Text>{`acted on ${acted()}`}</Text>
      {() => {
        const initial = shown() ? untracked(state) : null;
        return initial ? <Panel {...liveProps(whileShown(initial, state))} /> : <Text>hidden</Text>;
      }}
    </View>
  );
}

mount(Owner);
