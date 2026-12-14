import { cleanup, mount, Scroll, signal, Text, View } from "nsh";
import type { ViewRef } from "nsh";

import { useScrollToSection } from "../../../../../src/ported/components/views/git/useScrollToSection";
import { useHook } from "../../../../../src/state/hooks/use-hook";

const first = "working:src/cart.ts";
const second = "working:src/taxes.ts";

function Fixture() {
  const before = signal(600);
  const offset = signal(0);
  const showSecond = signal(false);
  const api = useHook(useScrollToSection);
  const action = (id: string, run: () => void) => <View testID={id} role="button" onPress={run}><Text>{id}</Text></View>;
  return (
    <View>
      <Text>{`Offset: ${Math.round(offset())}`}</Text>
      <View class="flex-row gap-2">
        {action("first", () => api().scrollTo(first))}
        {action("second", () => api().scrollTo(second))}
        {action("mount", () => showSecond.set(true))}
        {action("remove", () => showSecond.set(false))}
        {action("cancel", () => api().cancel())}
        {action("reader-input", () => api().onReaderInput())}
        {action("grow", () => before.update((value) => value + 100))}
      </View>
      <Scroll style={{ width: 300, height: 200 }} onScroll={(event) => offset.set(event.offset.y)}>
        <View onLayout={api().onLayoutChange}>
          <View style={{ height: 200 }} />
          <View ref={(view) => api().registerSectionRef(first, view)} style={{ height: 100 }}><Text>Cart</Text></View>
          <View style={{ height: before() - 100 }} />
          {showSecond() ? <Second onRegister={(node) => api().registerSectionRef(second, node)} /> : <View style={{ height: 100 }} />}
          <View style={{ height: 700 }} />
        </View>
      </Scroll>
    </View>
  );
}

function Second(props: { onRegister: (node: ViewRef | null) => void }) {
  cleanup(() => props.onRegister(null));
  return <View ref={props.onRegister} style={{ height: 100 }}><Text>Taxes</Text></View>;
}

mount(() => <Fixture />);
