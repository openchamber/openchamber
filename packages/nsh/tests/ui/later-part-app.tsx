import { mount, signal, Text, View } from "nsh";

import { storageReady } from "../../src/state/storage";
import { finishLaterParts, LaterPart, LaterParts } from "../../src/ui/later-part";

const shown = signal(true);
const tick = signal(0);
const atOnce = signal("");
let made: string[] = [];
let needed = false;

const Part = (props: { name: string; height: number }) => {
  made.push(props.name);
  return () => <View testID={`part-${props.name}`} style={{ height: props.height }}><Text>{`${props.name} tick ${tick()}`}</Text></View>;
};
const reopen = (then?: () => void) => {
  shown.set(false);
  queueMicrotask(() => {
    made = [];
    shown.set(true);
    queueMicrotask(() => {
      then?.();
      queueMicrotask(() => atOnce.set(`at once: ${made.join(" ")}`));
    });
  });
};

await storageReady;
queueMicrotask(() => queueMicrotask(() => atOnce.set(`first opening: ${made.join(" ")}`)));

mount(() => (
  <View>
    <View testID="reopen" role="button" onPress={() => reopen()}><Text>reopen</Text></View>
    <View testID="hurried" role="button" onPress={() => reopen(finishLaterParts)}><Text>hurried</Text></View>
    <View testID="needed" role="button" onPress={() => { needed = true; reopen(); }}><Text>needed</Text></View>
    <View testID="tick" role="button" onPress={() => { made = []; tick.set(tick() + 1); queueMicrotask(() => atOnce.set(`built again: ${made.join(" ")}`)); }}><Text>tick</Text></View>
    <Text>{atOnce()}</Text>
    <View testID="page">
      {shown() ? (
        <LaterParts page="test">
          <LaterPart id="top"><Part name="top" height={3000} /></LaterPart>
          <LaterPart id="absent" when={false}><Part name="absent" height={70} /></LaterPart>
          <LaterPart id="none">{null}</LaterPart>
          <LaterPart id="middle"><Part name="middle" height={120} /></LaterPart>
          <LaterPart id="needed" atOnce={needed}><Part name="needed" height={0} /></LaterPart>
          <LaterPart id="end"><Part name="end" height={80} /></LaterPart>
        </LaterParts>
      ) : null}
    </View>
  </View>
));
