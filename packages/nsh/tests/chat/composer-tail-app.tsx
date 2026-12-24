import { mount, signal, Text, View } from "nsh";

import "../../src/host/install";
import { createComposerTailInset } from "../../src/chat/composer-presentation";

const rows = signal(0);
const lines = signal(0);

function App() {
  const tail = createComposerTailInset({ expanded: () => false });
  return (
    <View class="h-[700px] w-[900px]">
      <Text testID="tail">{`tail ${tail.tailInset()}`}</Text>
      <View testID="rows" onPress={() => rows.set(nextHeight(rows()))}><Text>Rows</Text></View>
      <View testID="typed" onPress={() => lines.set(lines() ? 0 : 52)}><Text>Typed</Text></View>
      <View class="absolute inset-x-0 bottom-0" onLayout={tail.onLayout}>
        <View onLayout={({ bounds }) => tail.onPersistentRowsHeight(bounds.size.height)}>
          <View style={{ height: rows() }} />
        </View>
        <View style={{ height: 128 + lines() }} />
      </View>
    </View>
  );
}

const nextHeight = (height: number) => (height === 0 ? 33 : height === 33 ? 129 : 0);

mount(App);
