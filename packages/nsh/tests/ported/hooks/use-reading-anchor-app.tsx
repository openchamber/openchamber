import { mount, signal, Text, View } from "nsh";

import { useReadingAnchor } from "../../../src/ported/hooks/useReadingAnchor";
import { useHook } from "../../../src/state/hooks/use-hook";

function Fixture() {
  const offset = signal(0);
  const growth = signal(0);
  const included = signal(true);
  const enabled = signal(true);
  const scrollEvents = new Set<() => void>();
  const layoutEvents = new Set<() => void>();
  const entries = () => [
    { key: "first", top: 0, height: 120 + growth() },
    ...(included() ? [{ key: "second", top: 120 + growth(), height: 140 }] : []),
    { key: "third", top: (included() ? 260 : 120) + growth(), height: 150 },
  ];
  const scroller = {
    entries,
    entry: (key: string) => entries().find((entry) => entry.key === key) ?? null,
    scrollTop: offset,
    scrollTo: (top: number) => { offset.set(top); return top; },
    onScroll: (read: () => void) => {
      scrollEvents.add(read);
      return () => { scrollEvents.delete(read); };
    },
    onContentLayout: (read: () => void) => {
      layoutEvents.add(read);
      return () => { layoutEvents.delete(read); };
    },
  };
  useHook(() => useReadingAnchor(enabled() ? scroller : null));
  const layout = () => { for (const read of layoutEvents) read(); };
  const scroll = (top: number) => {
    offset.set(top);
    for (const read of scrollEvents) read();
  };
  const grow = () => { growth.update((value) => value + 80); layout(); };
  const action = (id: string, run: () => void) => <View testID={id} role="button" onPress={run}><Text>{id}</Text></View>;
  return (
    <View>
      <Text>{`Offset: ${offset()}`}</Text>
      {action("read-second", () => scroll(160))}
      {action("boundary", () => scroll(120))}
      {action("top", () => scroll(0))}
      {action("grow", grow)}
      {action("race", () => { offset.set(190); grow(); })}
      {action("remove-second", () => { included.set(false); layout(); })}
      {action("disable", () => enabled.set(false))}
    </View>
  );
}

mount(() => <Fixture />);
