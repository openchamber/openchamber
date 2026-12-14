import { Text, View, mount, signal } from "nsh";

import { useAutocompleteSelectionScroll } from "../../../../../../src/ported/components/chat/composer/ui/useAutocompleteSelectionScroll";
import { useHook } from "../../../../../../src/state/hooks/use-hook";

const selected = signal(0);
const revealed = signal<number[]>([]);
const row = (index: number) => ({
  reveal: () => revealed.update((list) => [...list, index]),
});
const items = { current: [row(0), row(1), null, row(3)] };
let navigate = () => {};

function Host() {
  const state = useHook(() => {
    const index = selected();
    const { onKeyboardNavigate } = useAutocompleteSelectionScroll(index, items);
    navigate = onKeyboardNavigate;
    return String(index);
  });
  return <Text testID="selected">{state()}</Text>;
}

function Button(props: { id: string; onPress: () => void }) {
  return (
    <View testID={props.id} role="button" accessibilityLabel={props.id} onPress={props.onPress}>
      <Text>{props.id}</Text>
    </View>
  );
}

mount(() => (
  <View>
    <Host />
    <Text testID="revealed">{revealed().join(",") || "none"}</Text>
    <Button id="select-1" onPress={() => selected.set(1)} />
    <Button id="select-2" onPress={() => selected.set(2)} />
    <Button id="select-3" onPress={() => selected.set(3)} />
    <Button id="navigate" onPress={() => navigate()} />
  </View>
));
