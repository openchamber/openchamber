import { Text, View, mount, signal } from "nsh";

import {
  type PlaceholderMeasure,
  usePlaceholderFitsOneLine,
} from "../../../../../../src/ported/components/chat/composer/ui/usePlaceholderFitsOneLine";
import { useHook } from "../../../../../../src/state/hooks/use-hook";

// Every character is CHAR_WIDTH wide, as packages/ui's test makes its canvas measure.
const CHAR_WIDTH = 7;
const hint = "x".repeat(60);

const text = signal(hint);
const measure = signal<PlaceholderMeasure | null>(null);

const measured = (value: string, availableWidth: number): PlaceholderMeasure => ({
  text: value,
  textWidth: value.length * CHAR_WIDTH,
  availableWidth,
});

function show(value: string, availableWidth: number) {
  text.set(value);
  measure.set(measured(value, availableWidth));
}

function Host() {
  const fits = useHook(() => usePlaceholderFitsOneLine(measure(), text()));
  return <Text testID="fits">{fits() ? "fits" : "wraps"}</Text>;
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
    <Button id="wide" onPress={() => show(hint, 60 * CHAR_WIDTH)} />
    <Button id="narrow" onPress={() => show(hint, 60 * CHAR_WIDTH - 1)} />
    <Button id="at-400" onPress={() => show(hint, 400)} />
    <Button id="short-at-400" onPress={() => show("x".repeat(40), 400)} />
    <Button id="no-width" onPress={() => show(hint, 0)} />
    <Button id="text-only" onPress={() => text.set("x".repeat(40))} />
  </View>
));
